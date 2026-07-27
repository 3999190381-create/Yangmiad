"""运营总览：真在线、后端采样趋势、运维告警与场景健康。"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.roles import ROLE_PARTICIPANT, ROLE_SUB
from app.data.stag_hunt_seed import STAG_HUNT_CODE
from app.models.game import Experiment, ExperimentScene, GameComprehension, GameSession
from app.models.match import PvpMatch, PvpRound
from app.models.survey import SurveyResponse
from app.models.user import User
from app.services.ops_sampler import (
    TIMEOUT_ALERT_RATE,
    TIMEOUT_CRITICAL_RATE,
    WAIT_ALERT_MINUTES,
    delta_vs_hour_ago,
    evaluate_alerts,
    get_trend_points,
    sync_alert_store,
)
from app.services.presence import count_online
from app.services.rbac_scope import participant_query_for_staff

WAIT_WARN_SECONDS = WAIT_ALERT_MINUTES * 60


def _now() -> datetime:
    return datetime.now(UTC)


def _naive(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.replace(tzinfo=None)
    return dt


def _day_start(now: datetime) -> datetime:
    local = now.astimezone()
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(UTC)


def _participant_base(db: Session, staff: User):
    return participant_query_for_staff(db, staff).filter(User.role == ROLE_PARTICIPANT)


def _scope_user_ids(db: Session, staff: User) -> set[int] | None:
    if staff.role == ROLE_SUB:
        return {u.id for u in _participant_base(db, staff).all()}
    return None


def _filter_ids(q, column, ids: set[int] | None):
    if ids is not None:
        if not ids:
            return q.filter(False)
        return q.filter(column.in_(ids))
    return q


def _today_new_users(db: Session, ids: set[int] | None, day_start: datetime) -> int:
    q = db.query(func.count(User.id)).filter(
        User.role == ROLE_PARTICIPANT,
        User.is_debug.is_(False),
        User.created_at >= _naive(day_start),
    )
    q = _filter_ids(q, User.id, ids)
    return int(q.scalar() or 0)


def _today_completed(db: Session, ids: set[int] | None, day_start: datetime) -> int:
    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    if experiment is None:
        return 0
    required = [
        sid
        for (sid,) in db.query(ExperimentScene.id)
        .filter(
            ExperimentScene.experiment_id == experiment.id,
            ExperimentScene.enabled.is_(True),
            ExperimentScene.required.is_(True),
        )
        .all()
    ]
    if not required:
        return 0
    required_set = set(required)
    by_user: dict[int, set[int]] = defaultdict(set)
    for uid, scene_id in (
        db.query(GameSession.user_id, GameSession.scene_id)
        .join(User, User.id == GameSession.user_id)
        .filter(
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
            GameSession.experiment_id == experiment.id,
            GameSession.mode == "matched",
            GameSession.status == "finished",
            GameSession.scene_id.in_(required),
        )
        .all()
    ):
        if ids is not None and uid not in ids:
            continue
        by_user[uid].add(scene_id)

    today_active = {
        uid
        for (uid,) in (
            db.query(GameSession.user_id)
            .join(User, User.id == GameSession.user_id)
            .filter(
                User.role == ROLE_PARTICIPANT,
                User.is_debug.is_(False),
                GameSession.experiment_id == experiment.id,
                GameSession.mode == "matched",
                GameSession.status == "finished",
                func.coalesce(GameSession.finished_at, GameSession.started_at)
                >= _naive(day_start),
            )
            .distinct()
            .all()
        )
        if ids is None or uid in ids
    }
    return sum(1 for uid in today_active if required_set.issubset(by_user.get(uid, set())))


def _funnel(db: Session, ids: set[int] | None) -> list[dict[str, Any]]:
    q_users = db.query(func.count(User.id)).filter(
        User.role == ROLE_PARTICIPANT,
        User.is_debug.is_(False),
    )
    q_users = _filter_ids(q_users, User.id, ids)
    registered = int(q_users.scalar() or 0)

    q_survey = (
        db.query(func.count(func.distinct(SurveyResponse.user_id)))
        .join(User, User.id == SurveyResponse.user_id)
        .filter(
            SurveyResponse.status == "submitted",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
    )
    if ids is not None:
        q_survey = q_survey.filter(SurveyResponse.user_id.in_(ids)) if ids else q_survey.filter(False)
    survey_done = int(q_survey.scalar() or 0)

    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    comprehension = 0
    matched = 0
    all_done = 0
    if experiment:
        q_comp = (
            db.query(func.count(func.distinct(GameComprehension.user_id)))
            .join(User, User.id == GameComprehension.user_id)
            .filter(
                GameComprehension.experiment_id == experiment.id,
                GameComprehension.passed.is_(True),
                User.role == ROLE_PARTICIPANT,
                User.is_debug.is_(False),
            )
        )
        if ids is not None:
            q_comp = (
                q_comp.filter(GameComprehension.user_id.in_(ids)) if ids else q_comp.filter(False)
            )
        comprehension = int(q_comp.scalar() or 0)

        q_match = (
            db.query(func.count(func.distinct(GameSession.user_id)))
            .join(User, User.id == GameSession.user_id)
            .filter(
                GameSession.experiment_id == experiment.id,
                GameSession.mode == "matched",
                GameSession.status.in_(("playing", "finished")),
                User.role == ROLE_PARTICIPANT,
                User.is_debug.is_(False),
            )
        )
        if ids is not None:
            q_match = (
                q_match.filter(GameSession.user_id.in_(ids)) if ids else q_match.filter(False)
            )
        matched = int(q_match.scalar() or 0)

        # 批量统计「完成全部必做场景」，避免对每位用户单独查库
        required_set = {
            sid
            for (sid,) in db.query(ExperimentScene.id)
            .filter(
                ExperimentScene.experiment_id == experiment.id,
                ExperimentScene.enabled.is_(True),
                ExperimentScene.required.is_(True),
            )
            .all()
        }
        if required_set:
            by_user: dict[int, set[int]] = defaultdict(set)
            q_fin = (
                db.query(GameSession.user_id, GameSession.scene_id)
                .join(User, User.id == GameSession.user_id)
                .filter(
                    User.role == ROLE_PARTICIPANT,
                    User.is_debug.is_(False),
                    GameSession.experiment_id == experiment.id,
                    GameSession.mode == "matched",
                    GameSession.status == "finished",
                    GameSession.scene_id.in_(required_set),
                )
            )
            if ids is not None:
                q_fin = (
                    q_fin.filter(GameSession.user_id.in_(ids)) if ids else q_fin.filter(False)
                )
            for uid, scene_id in q_fin.all():
                by_user[uid].add(scene_id)
            all_done = sum(1 for scenes in by_user.values() if required_set.issubset(scenes))

    steps = [
        ("注册", registered),
        ("完成问卷", survey_done),
        ("通过理解检查", comprehension),
        ("完成匹配", matched),
        ("完成全部场景", all_done),
    ]
    result = [
        {
            "key": key,
            "label": key,
            "count": count,
            "rate": round(count / registered * 100, 1) if registered else 0.0,
            "drop_from_prev": None,
            "highlight_drop": False,
        }
        for key, count in steps
    ]
    max_drop = -1
    max_drop_i = -1
    for i in range(1, len(result)):
        drop = result[i - 1]["count"] - result[i]["count"]
        result[i]["drop_from_prev"] = drop
        if drop > max_drop:
            max_drop = drop
            max_drop_i = i
    if max_drop_i > 0 and max_drop > 0:
        result[max_drop_i]["highlight_drop"] = True
    return result


def _scene_health(row: dict[str, Any]) -> tuple[str, str]:
    if row.get("required") and not row.get("open"):
        return "bad", "必做场景未开放"
    tr = row.get("timeout_rate")
    if tr is not None and tr >= TIMEOUT_CRITICAL_RATE:
        return "bad", f"超时率过高（{tr}%）"
    if tr is not None and tr >= TIMEOUT_ALERT_RATE:
        return "warn", f"超时率偏高（{tr}%）"
    wait = row.get("avg_wait_seconds")
    if wait is not None and wait >= WAIT_WARN_SECONDS:
        return "warn", f"当前排队偏久（约 {int(wait)} 秒）"
    if not row.get("open"):
        return "warn", "场景未开放"
    return "good", "运行正常"


def _scene_stats(db: Session, ids: set[int] | None) -> list[dict[str, Any]]:
    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    if experiment is None:
        return []
    scenes = (
        db.query(ExperimentScene)
        .filter(ExperimentScene.experiment_id == experiment.id)
        .order_by(ExperimentScene.sort_order, ExperimentScene.id)
        .all()
    )
    if not scenes:
        return []

    scene_ids = [s.id for s in scenes]
    now = _now()

    part_q = (
        db.query(GameSession.scene_id, func.count(func.distinct(GameSession.user_id)))
        .join(User, User.id == GameSession.user_id)
        .filter(
            GameSession.scene_id.in_(scene_ids),
            GameSession.mode == "matched",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
    )
    if ids is not None:
        part_q = part_q.filter(GameSession.user_id.in_(ids)) if ids else part_q.filter(False)
    participants_map = {
        sid: int(n) for sid, n in part_q.group_by(GameSession.scene_id).all()
    }

    fin_q = (
        db.query(GameSession.scene_id, func.count(func.distinct(GameSession.user_id)))
        .join(User, User.id == GameSession.user_id)
        .filter(
            GameSession.scene_id.in_(scene_ids),
            GameSession.mode == "matched",
            GameSession.status == "finished",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
    )
    if ids is not None:
        fin_q = fin_q.filter(GameSession.user_id.in_(ids)) if ids else fin_q.filter(False)
    finished_map = {sid: int(n) for sid, n in fin_q.group_by(GameSession.scene_id).all()}

    total_by_scene = {
        sid: int(n)
        for sid, n in (
            db.query(PvpMatch.scene_id, func.count(PvpRound.id))
            .join(PvpRound, PvpRound.match_id == PvpMatch.id)
            .filter(
                PvpMatch.scene_id.in_(scene_ids),
                PvpMatch.status.in_(("playing", "finished")),
                PvpRound.status == "resolved",
            )
            .group_by(PvpMatch.scene_id)
            .all()
        )
    }
    timed_by_scene = {
        sid: int(n)
        for sid, n in (
            db.query(PvpMatch.scene_id, func.count(PvpRound.id))
            .join(PvpRound, PvpRound.match_id == PvpMatch.id)
            .filter(
                PvpMatch.scene_id.in_(scene_ids),
                PvpMatch.status.in_(("playing", "finished")),
                PvpRound.status == "resolved",
                or_(PvpRound.a_timed_out.is_(True), PvpRound.b_timed_out.is_(True)),
            )
            .group_by(PvpMatch.scene_id)
            .all()
        )
    }

    wait_ages: dict[int, list[float]] = defaultdict(list)
    for m in db.query(PvpMatch).filter(
        PvpMatch.scene_id.in_(scene_ids),
        PvpMatch.status == "waiting",
    ).all():
        if ids is not None and m.user_a_id not in ids:
            continue
        if m.created_at:
            created = m.created_at
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
            wait_ages[m.scene_id].append((now - created).total_seconds())

    rows = []
    for scene in scenes:
        participants = participants_map.get(scene.id, 0)
        finished = finished_map.get(scene.id, 0)
        completion = round(finished / participants * 100, 1) if participants else 0.0
        total_rounds = total_by_scene.get(scene.id, 0)
        timeout_rate = (
            round(timed_by_scene.get(scene.id, 0) / total_rounds * 100, 1) if total_rounds else None
        )
        ages = wait_ages.get(scene.id) or []
        avg_wait_sec = round(sum(ages) / len(ages), 1) if ages else None
        row = {
            "scene_id": scene.id,
            "scene_key": scene.scene_key,
            "title": scene.title,
            "no": scene.no,
            "open": bool(scene.enabled),
            "required": bool(scene.required),
            "participants": participants,
            "completion_rate": completion,
            "avg_wait_seconds": avg_wait_sec,
            "timeout_rate": timeout_rate,
        }
        health, reason = _scene_health(row)
        row["health"] = health
        row["health_reason"] = reason
        rows.append(row)
    return rows


def _status_block(alerts: list[dict[str, Any]], kpi: dict[str, Any]) -> dict[str, Any]:
    if any(a.get("severity") == "critical" for a in alerts):
        level = "critical"
        label = "异常"
        headline = next(a["title"] for a in alerts if a.get("severity") == "critical")
    elif alerts:
        level = "attention"
        label = "需关注"
        headline = alerts[0]["title"]
    else:
        level = "ok"
        label = "运行正常"
        headline = "当前无运维告警"
    return {
        "level": level,
        "label": label,
        "headline": headline,
        "summary": "运行正常" if level == "ok" else f"{len(alerts)} 条告警待处理",
        "online": kpi["online"],
        "queue": kpi["queue"],
        "playing_people": kpi["playing_people"],
    }


def build_ops_dashboard(db: Session, staff: User) -> dict[str, Any]:
    now = _now()
    ids = _scope_user_ids(db, staff)
    day_start = _day_start(now)

    online = count_online(db, ids)

    if ids is not None:
        if not ids:
            queue = 0
            playing = 0
            playing_people = 0
        else:
            queue = int(
                db.query(func.count(PvpMatch.id))
                .filter(
                    PvpMatch.status == "waiting",
                    or_(PvpMatch.user_a_id.in_(ids), PvpMatch.user_b_id.in_(ids)),
                )
                .scalar()
                or 0
            )
            playing_matches = (
                db.query(PvpMatch)
                .filter(
                    PvpMatch.status == "playing",
                    or_(PvpMatch.user_a_id.in_(ids), PvpMatch.user_b_id.in_(ids)),
                )
                .all()
            )
            playing = len(playing_matches)
            people: set[int] = set()
            for m in playing_matches:
                people.add(m.user_a_id)
                if m.user_b_id:
                    people.add(m.user_b_id)
            playing_people = len(people & ids)
    else:
        queue = int(
            db.query(func.count(PvpMatch.id)).filter(PvpMatch.status == "waiting").scalar() or 0
        )
        playing_matches = db.query(PvpMatch).filter(PvpMatch.status == "playing").all()
        playing = len(playing_matches)
        people = set()
        for m in playing_matches:
            people.add(m.user_a_id)
            if m.user_b_id:
                people.add(m.user_b_id)
        playing_people = len(people)

    today_new = _today_new_users(db, ids, day_start)
    today_done = _today_completed(db, ids, day_start)

    trend = get_trend_points(ids)
    online_delta = delta_vs_hour_ago("online", online, ids)
    playing_delta = delta_vs_hour_ago("playing", playing, ids)
    queue_delta = delta_vs_hour_ago("queue", queue, ids)

    raw_alerts = evaluate_alerts(db, ids)
    if ids is None:
        events = sync_alert_store(raw_alerts)
    else:
        stamp = now.isoformat()
        events = [
            {
                **a,
                "id": f"{a['key']}-{stamp}",
                "first_seen_at": stamp,
                "last_seen_at": stamp,
            }
            for a in raw_alerts
        ]
        # 子管无实验配置权限：跳转到参与者页
        for e in events:
            if e.get("action_view") == "experiments":
                e["action_view"] = "users"
                e["action_label"] = "查看我的参与者"

    kpi = {
        "online": online,
        "online_delta": online_delta,
        "queue": queue,
        "queue_delta": queue_delta,
        "playing_matches": playing,
        "playing_people": playing_people,
        "playing_delta": playing_delta,
        "today_new": today_new,
        "today_completed": today_done,
    }

    funnel = _funnel(db, ids)
    scenes = _scene_stats(db, ids)
    status = _status_block(events, kpi)

    sampled_at = trend[-1]["ts"] if trend else now.isoformat()

    return {
        "scope": "team" if ids is not None else "platform",
        "updated_at": now.isoformat(),
        "sampled_at": sampled_at,
        "status": status,
        "kpi": kpi,
        "trend": trend,
        "funnel": funnel,
        "scenes": scenes,
        "events": events,
        # 兼容旧字段：仅异常标题；平稳时一句概括
        "alerts": [e["title"] for e in events] if events else ["运行正常"],
    }
