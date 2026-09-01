"""运营后台：持续采样趋势 + 运维告警事件（进程内滚动窗口）。"""

from __future__ import annotations

import logging
import threading
import time
from collections import deque
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.roles import ROLE_PARTICIPANT
from app.data.stag_hunt_seed import STAG_HUNT_CODE
from app.models.game import Experiment, ExperimentScene
from app.models.match import PvpMatch, PvpRound
from app.models.survey import SurveyQualityTelemetry
from app.models.user import User
from app.services.presence import count_online, online_user_ids

logger = logging.getLogger(__name__)

SAMPLE_INTERVAL_SEC = 15
TREND_RETENTION = timedelta(minutes=60)
WAIT_ALERT_MINUTES = 3
TIMEOUT_ALERT_RATE = 8.0
TIMEOUT_CRITICAL_RATE = 15.0
ONLINE_DROP_WARN = 5

_lock = threading.Lock()
_trend: deque[dict[str, Any]] = deque(maxlen=480)
# key -> alert event（活跃告警；消失后移入 recently_cleared 摘要）
_active_alerts: dict[str, dict[str, Any]] = {}
_started = False


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def _live_snapshot(db: Session) -> dict[str, Any]:
    online_ids = sorted(online_user_ids(db, None))
    waiting_rows = [
        [user_a, user_b]
        for user_a, user_b in db.query(PvpMatch.user_a_id, PvpMatch.user_b_id)
        .filter(PvpMatch.status == "waiting")
        .all()
    ]
    playing_rows = [
        [user_a, user_b]
        for user_a, user_b in db.query(PvpMatch.user_a_id, PvpMatch.user_b_id)
        .filter(PvpMatch.status == "playing")
        .all()
    ]

    return {
        "ts": _now().isoformat(),
        "online": len(online_ids),
        "playing": len(playing_rows),
        "queue": len(waiting_rows),
        "online_ids": online_ids,
        "waiting_rows": waiting_rows,
        "playing_rows": playing_rows,
    }


def _row_in_scope(row: list, scope_ids: set[int]) -> bool:
    a = row[0] if row else None
    b = row[1] if row and len(row) > 1 else None
    if a in scope_ids:
        return True
    if b is not None and b in scope_ids:
        return True
    return False


def _filter_point(point: dict[str, Any], scope_ids: set[int] | None) -> dict[str, Any]:
    if scope_ids is None:
        return {
            "ts": point["ts"],
            "online": int(point["online"]),
            "playing": int(point["playing"]),
            "queue": int(point["queue"]),
        }
    oids = set(point.get("online_ids") or [])
    waiting_rows = point.get("waiting_rows") or []
    playing_rows = point.get("playing_rows") or []
    # 兼容旧采样点
    if not waiting_rows and point.get("queue_user_ids"):
        waiting_rows = [[uid, None] for uid in point["queue_user_ids"]]
    if not playing_rows and point.get("playing_user_ids"):
        playing_rows = [[uid, None] for uid in point["playing_user_ids"]]
    return {
        "ts": point["ts"],
        "online": len(oids & scope_ids),
        "queue": sum(1 for row in waiting_rows if _row_in_scope(row, scope_ids)),
        "playing": sum(1 for row in playing_rows if _row_in_scope(row, scope_ids)),
    }


def _scene_timeout_rates(db: Session) -> list[dict[str, Any]]:
    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    if experiment is None:
        return []
    scenes = (
        db.query(ExperimentScene)
        .filter(ExperimentScene.experiment_id == experiment.id)
        .order_by(ExperimentScene.sort_order, ExperimentScene.id)
        .all()
    )
    metrics = {
        scene_id: (int(total or 0), int(timed or 0))
        for scene_id, total, timed in (
            db.query(
                PvpMatch.scene_id,
                func.count(PvpRound.id),
                func.sum(
                    case(
                        (
                            or_(
                                PvpRound.a_timed_out.is_(True),
                                PvpRound.b_timed_out.is_(True),
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ),
            )
            .join(PvpRound, PvpRound.match_id == PvpMatch.id)
            .filter(
                PvpMatch.experiment_id == experiment.id,
                PvpMatch.status.in_(("playing", "finished")),
                PvpRound.status == "resolved",
            )
            .group_by(PvpMatch.scene_id)
            .all()
        )
    }
    out = []
    for scene in scenes:
        total, timed = metrics.get(scene.id, (0, 0))
        timeout_rate = round(timed / total * 100, 1) if total else None
        out.append(
            {
                "scene_id": scene.id,
                "title": scene.title,
                "required": bool(scene.required),
                "open": bool(scene.enabled),
                "timeout_rate": timeout_rate,
            }
        )
    return out


def evaluate_alerts(db: Session, scope_ids: set[int] | None = None) -> list[dict[str, Any]]:
    """生成当前运维告警（结构化，含处置跳转）。"""
    now = _now()
    alerts: list[dict[str, Any]] = []

    stuck_query = db.query(func.count(PvpMatch.id)).filter(
        PvpMatch.status == "waiting",
        PvpMatch.created_at <= now - timedelta(minutes=WAIT_ALERT_MINUTES),
    )
    if scope_ids is not None:
        stuck_query = (
            stuck_query.filter(PvpMatch.user_a_id.in_(scope_ids))
            if scope_ids
            else stuck_query.filter(False)
        )
    stuck = int(stuck_query.scalar() or 0)
    if stuck:
        waiting_users = (
            db.query(User.nickname, User.public_id)
            .join(PvpMatch, PvpMatch.user_a_id == User.id)
            .filter(PvpMatch.status == "waiting", PvpMatch.created_at <= now - timedelta(minutes=WAIT_ALERT_MINUTES))
            .limit(5).all()
        )
        names = "、".join((n or pid) for n, pid in waiting_users)
        alerts.append(
            {
                "key": "wait_stuck",
                "severity": "critical" if stuck >= 3 else "warning",
                "title": f"{stuck} 名参与者等待匹配超过 {WAIT_ALERT_MINUTES} 分钟",
                "detail": f"涉及参与者：{names or '暂无明细'}。可能无人可匹配，或某必做场景未开放导致排队堆积。",
                "action_label": "去看参与者",
                "action_view": "users",
            }
        )

    for sc in _scene_timeout_rates(db):
        tr = sc.get("timeout_rate")
        if tr is None:
            continue
        if tr >= TIMEOUT_CRITICAL_RATE:
            sev = "critical"
        elif tr >= TIMEOUT_ALERT_RATE:
            sev = "warning"
        else:
            continue
        alerts.append(
            {
                "key": f"timeout_{sc['scene_id']}",
                "severity": sev,
                "title": f"「{sc['title']}」超时率偏高（{tr}%）",
                "detail": "参与者决策超时偏多，可检查网络或场景说明是否过难。",
                "action_label": "去看博弈实验",
                "action_view": "experiments",
            }
        )

    q_review = (
        db.query(func.count(SurveyQualityTelemetry.id))
        .join(User, User.id == SurveyQualityTelemetry.user_id)
        .filter(
            SurveyQualityTelemetry.admin_review_status == "pending",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
    )
    if scope_ids is not None:
        q_review = (
            q_review.filter(SurveyQualityTelemetry.user_id.in_(scope_ids))
            if scope_ids
            else q_review.filter(False)
        )
    pending = int(q_review.scalar() or 0)
    if pending:
        review_users = (
            db.query(User.nickname, User.public_id)
            .join(SurveyQualityTelemetry, SurveyQualityTelemetry.user_id == User.id)
            .filter(SurveyQualityTelemetry.admin_review_status == "pending", User.role == ROLE_PARTICIPANT, User.is_debug.is_(False))
            .limit(5).all()
        )
        names = "、".join((n or pid) for n, pid in review_users)
        alerts.append(
            {
                "key": "review_pending",
                "severity": "warning",
                "title": f"{pending} 份问卷等待人工复核",
                "detail": f"涉及参与者：{names or '暂无明细'}。质量标记需人工确认，避免影响后续分析口径。",
                "action_label": "去复核问卷",
                "action_view": "users",
            }
        )

    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    if experiment:
        closed = (
            db.query(ExperimentScene)
            .filter(
                ExperimentScene.experiment_id == experiment.id,
                ExperimentScene.required.is_(True),
                ExperimentScene.enabled.is_(False),
            )
            .all()
        )
        for sc in closed:
            alerts.append(
                {
                    "key": f"scene_closed_{sc.id}",
                    "severity": "critical",
                    "title": f"必做场景「{sc.title}」当前未开放",
                    "detail": "参与者无法完成全部实验，完成率与人格反馈会卡住。",
                    "action_label": "去开放场景",
                    "action_view": "experiments",
                }
            )

    # 在线骤降（全平台采样对比；团队范围用当前在线即可）
    online = count_online(db, scope_ids)
    with _lock:
        points = list(_trend)
    if points and online is not None:
        target = now - timedelta(hours=1)
        best = None
        best_diff = None
        for p in points:
            ts = _aware(datetime.fromisoformat(p["ts"]))
            diff = abs((ts - target).total_seconds())
            if best_diff is None or diff < best_diff:
                best_diff = diff
                best = p
        if best and best_diff is not None and best_diff <= 20 * 60:
            prev = _filter_point(best, scope_ids)["online"]
            drop = prev - online
            if drop >= ONLINE_DROP_WARN and prev >= ONLINE_DROP_WARN:
                alerts.append(
                    {
                        "key": "online_drop",
                        "severity": "warning",
                        "title": f"在线人数较一小时前下降 {drop} 人",
                        "detail": "若实验进行中，可能是参与者集体离线或心跳中断。",
                        "action_label": "刷新总览",
                        "action_view": "ops",
                    }
                )

    return alerts


def get_trend_points(scope_ids: set[int] | None = None) -> list[dict[str, Any]]:
    with _lock:
        raw = list(_trend)
    return [_filter_point(p, scope_ids) for p in raw]


def get_active_alert_events(scope_ids: set[int] | None = None) -> list[dict[str, Any]]:
    """返回告警事件流（仅异常；按首次发现时间倒序）。"""
    # 团队范围：按当前 scope 重新评估，不直接用全平台 _active_alerts
    # 调用方应传入刚 evaluate 的结果；此处保留全平台缓存供采样线程
    with _lock:
        items = list(_active_alerts.values())
    if scope_ids is not None:
        # 子管：不读全局缓存，由 dashboard 直接用 evaluate 结果附时间
        return []
    items.sort(key=lambda x: x.get("first_seen_at", ""), reverse=True)
    return items


def sync_alert_store(alerts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """用最新告警列表更新内存事件，返回带时间戳的事件列表。"""
    now = _now().isoformat()
    with _lock:
        incoming = {a["key"]: a for a in alerts}
        # 移除已恢复
        for key in list(_active_alerts.keys()):
            if key not in incoming:
                del _active_alerts[key]
        out = []
        for key, a in incoming.items():
            prev = _active_alerts.get(key)
            if prev:
                event = {
                    **a,
                    "id": prev["id"],
                    "first_seen_at": prev["first_seen_at"],
                    "last_seen_at": now,
                }
            else:
                event = {
                    **a,
                    "id": f"{key}-{now}",
                    "first_seen_at": now,
                    "last_seen_at": now,
                }
            _active_alerts[key] = event
            out.append(event)
        out.sort(key=lambda x: x.get("first_seen_at", ""), reverse=True)
        return out


def take_sample(db: Session) -> None:
    snap = _live_snapshot(db)
    with _lock:
        _trend.append(snap)
        cutoff = _now() - TREND_RETENTION
        while _trend:
            ts = _aware(datetime.fromisoformat(_trend[0]["ts"]))
            if ts < cutoff:
                _trend.popleft()
            else:
                break
    # 全平台告警写入事件流
    alerts = evaluate_alerts(db, None)
    sync_alert_store(alerts)


def _sampler_loop() -> None:
    while True:
        try:
            db = SessionLocal()
            try:
                take_sample(db)
            finally:
                db.close()
        except Exception:
            logger.exception("ops sampler tick failed")
        time.sleep(SAMPLE_INTERVAL_SEC)


def start_ops_sampler() -> None:
    global _started
    if _started:
        return
    _started = True
    # 启动时先采一点，避免总览空白
    try:
        db = SessionLocal()
        try:
            take_sample(db)
        finally:
            db.close()
    except Exception:
        logger.exception("ops sampler initial sample failed")
    t = threading.Thread(target=_sampler_loop, name="ops-sampler", daemon=True)
    t.start()
    logger.info("ops sampler started (every %ss)", SAMPLE_INTERVAL_SEC)


def delta_vs_hour_ago(key: str, current: int, scope_ids: set[int] | None = None) -> int | None:
    points = get_trend_points(scope_ids)
    if len(points) < 2:
        return None
    now = _now()
    target = now - timedelta(hours=1)
    best = None
    best_diff = None
    for p in points:
        ts = _aware(datetime.fromisoformat(p["ts"]))
        diff = abs((ts - target).total_seconds())
        if best_diff is None or diff < best_diff:
            best_diff = diff
            best = p
    if best is None or best_diff is None or best_diff > 20 * 60:
        best = points[0]
    return current - int(best.get(key, 0))
