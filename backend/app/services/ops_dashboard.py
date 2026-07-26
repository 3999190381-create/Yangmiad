"""运营总览：实时状态、活跃趋势采样、漏斗与场景运行情况。"""

from __future__ import annotations

from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.roles import ROLE_PARTICIPANT, ROLE_SUB
from app.data.stag_hunt_seed import STAG_HUNT_CODE
from app.models.game import Experiment, ExperimentScene, GameComprehension, GameSession
from app.models.match import PvpDecisionTelemetry, PvpMatch, PvpRound
from app.models.survey import SurveyQualityTelemetry, SurveyResponse
from app.models.user import User
from app.services.experiment_progress import personality_feedback_unlocked
from app.services.rbac_scope import participant_query_for_staff

ONLINE_WINDOW = timedelta(minutes=5)
WAIT_ALERT_MINUTES = 3
TIMEOUT_ALERT_RATE = 8.0  # percent
TREND_RETENTION = timedelta(minutes=60)
SAMPLE_MIN_GAP = timedelta(seconds=10)

_lock = Lock()
_trend: deque[dict[str, Any]] = deque(maxlen=400)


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
    """None = 不限制（总管）；否则为子管可见参与者。"""
    if staff.role == ROLE_SUB:
        return {u.id for u in _participant_base(db, staff).all()}
    return None


def _filter_ids(q, column, ids: set[int] | None):
    if ids is not None:
        if not ids:
            return q.filter(False)
        return q.filter(column.in_(ids))
    return q


def _online_user_ids(db: Session, ids: set[int] | None, now: datetime) -> set[int]:
    cutoff = _naive(now - ONLINE_WINDOW)
    online: set[int] = set()

    matches = db.query(PvpMatch).filter(PvpMatch.status.in_(("waiting", "playing"))).all()
    for m in matches:
        online.add(m.user_a_id)
        if m.user_b_id:
            online.add(m.user_b_id)

    sessions = db.query(GameSession.user_id).filter(GameSession.status == "playing").all()
    online.update(uid for (uid,) in sessions)

    surveys = (
        db.query(SurveyResponse.user_id)
        .filter(
            SurveyResponse.status == "in_progress",
            SurveyResponse.started_at.isnot(None),
            SurveyResponse.started_at >= cutoff,
        )
        .all()
    )
    online.update(uid for (uid,) in surveys)

    decisions = (
        db.query(PvpDecisionTelemetry.user_id)
        .filter(PvpDecisionTelemetry.submitted_at >= cutoff)
        .all()
    )
    online.update(uid for (uid,) in decisions)

    if online:
        q = db.query(User.id).filter(
            User.id.in_(online),
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
        online = {uid for (uid,) in q.all()}
    if ids is not None:
        online &= ids
    return online


def _record_trend(online: int, playing: int, queue: int) -> None:
    now = _now()
    with _lock:
        if _trend:
            last = _trend[-1]
            last_ts = datetime.fromisoformat(last["ts"])
            if last_ts.tzinfo is None:
                last_ts = last_ts.replace(tzinfo=UTC)
            if now - last_ts < SAMPLE_MIN_GAP:
                last["online"] = online
                last["playing"] = playing
                last["queue"] = queue
                last["ts"] = now.isoformat()
                return
        _trend.append(
            {
                "ts": now.isoformat(),
                "online": online,
                "playing": playing,
                "queue": queue,
            }
        )
        cutoff = now - TREND_RETENTION
        while _trend:
            ts = datetime.fromisoformat(_trend[0]["ts"])
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=UTC)
            if ts < cutoff:
                _trend.popleft()
            else:
                break


def _trend_points() -> list[dict[str, Any]]:
    with _lock:
        return list(_trend)


def _delta_vs_hour_ago(key: str, current: int) -> int | None:
    points = _trend_points()
    if not points:
        return None
    now = _now()
    target = now - timedelta(hours=1)
    best = None
    best_diff = None
    for p in points:
        ts = datetime.fromisoformat(p["ts"])
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=UTC)
        diff = abs((ts - target).total_seconds())
        if best_diff is None or diff < best_diff:
            best_diff = diff
            best = p
    if best is None or best_diff is None or best_diff > 20 * 60:
        if len(points) < 2:
            return None
        best = points[0]
    return current - int(best.get(key, 0))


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

        users_q = db.query(User).filter(User.role == ROLE_PARTICIPANT, User.is_debug.is_(False))
        if ids is not None:
            users_q = users_q.filter(User.id.in_(ids)) if ids else users_q.filter(False)
        for u in users_q.all():
            if personality_feedback_unlocked(db, u.id):
                all_done += 1

    steps = [
        ("注册", registered),
        ("完成问卷", survey_done),
        ("通过理解检查", comprehension),
        ("完成匹配", matched),
        ("完成全部场景", all_done),
    ]
    return [
        {
            "key": key,
            "label": key,
            "count": count,
            "rate": round(count / registered * 100, 1) if registered else 0.0,
        }
        for key, count in steps
    ]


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
    rows = []
    for scene in scenes:
        q_part = (
            db.query(func.count(func.distinct(GameSession.user_id)))
            .join(User, User.id == GameSession.user_id)
            .filter(
                GameSession.scene_id == scene.id,
                GameSession.mode == "matched",
                User.role == ROLE_PARTICIPANT,
                User.is_debug.is_(False),
            )
        )
        if ids is not None:
            q_part = (
                q_part.filter(GameSession.user_id.in_(ids)) if ids else q_part.filter(False)
            )
        participants = int(q_part.scalar() or 0)

        q_fin = (
            db.query(func.count(func.distinct(GameSession.user_id)))
            .join(User, User.id == GameSession.user_id)
            .filter(
                GameSession.scene_id == scene.id,
                GameSession.mode == "matched",
                GameSession.status == "finished",
                User.role == ROLE_PARTICIPANT,
                User.is_debug.is_(False),
            )
        )
        if ids is not None:
            q_fin = q_fin.filter(GameSession.user_id.in_(ids)) if ids else q_fin.filter(False)
        finished = int(q_fin.scalar() or 0)
        completion = round(finished / participants * 100, 1) if participants else 0.0

        match_ids = [
            mid
            for (mid,) in db.query(PvpMatch.id)
            .filter(PvpMatch.scene_id == scene.id, PvpMatch.status.in_(("playing", "finished")))
            .all()
        ]
        timeout_rate = None
        avg_wait_sec = None
        if match_ids:
            total_rounds = (
                db.query(func.count(PvpRound.id))
                .filter(PvpRound.match_id.in_(match_ids), PvpRound.status == "resolved")
                .scalar()
                or 0
            )
            timed = (
                db.query(func.count(PvpRound.id))
                .filter(
                    PvpRound.match_id.in_(match_ids),
                    PvpRound.status == "resolved",
                    or_(PvpRound.a_timed_out.is_(True), PvpRound.b_timed_out.is_(True)),
                )
                .scalar()
                or 0
            )
            if total_rounds:
                timeout_rate = round(timed / total_rounds * 100, 1)

        waiting_ages = []
        for m in (
            db.query(PvpMatch)
            .filter(PvpMatch.scene_id == scene.id, PvpMatch.status == "waiting")
            .all()
        ):
            if ids is not None and m.user_a_id not in ids:
                continue
            if m.created_at:
                created = m.created_at
                if created.tzinfo is None:
                    created = created.replace(tzinfo=UTC)
                waiting_ages.append((_now() - created).total_seconds())
        if waiting_ages:
            avg_wait_sec = round(sum(waiting_ages) / len(waiting_ages), 1)

        rows.append(
            {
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
        )
    return rows


def _alerts(
    db: Session,
    ids: set[int] | None,
    scenes: list[dict[str, Any]],
) -> list[str]:
    alerts: list[str] = []
    now = _now()
    waiting = db.query(PvpMatch).filter(PvpMatch.status == "waiting").all()
    stuck = 0
    for m in waiting:
        if ids is not None and m.user_a_id not in ids:
            continue
        if m.created_at:
            created = m.created_at
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
            if (now - created).total_seconds() >= WAIT_ALERT_MINUTES * 60:
                stuck += 1
    if stuck:
        alerts.append(f"{stuck} 名参与者等待匹配超过 {WAIT_ALERT_MINUTES} 分钟")

    for sc in scenes:
        tr = sc.get("timeout_rate")
        if tr is not None and tr >= TIMEOUT_ALERT_RATE:
            alerts.append(f"「{sc['title']}」超时率偏高（{tr}%）")

    q_review = (
        db.query(func.count(SurveyQualityTelemetry.id))
        .join(User, User.id == SurveyQualityTelemetry.user_id)
        .filter(
            SurveyQualityTelemetry.admin_review_status == "pending",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
        )
    )
    if ids is not None:
        q_review = (
            q_review.filter(SurveyQualityTelemetry.user_id.in_(ids))
            if ids
            else q_review.filter(False)
        )
    pending = int(q_review.scalar() or 0)
    if pending:
        alerts.append(f"{pending} 份问卷等待人工复核")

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
            alerts.append(f"必做场景「{sc.title}」当前未开放")

    if not alerts:
        alerts.append("当前运行平稳，暂无需要处理的提醒")
    return alerts


def build_ops_dashboard(db: Session, staff: User) -> dict[str, Any]:
    now = _now()
    ids = _scope_user_ids(db, staff)
    day_start = _day_start(now)

    online_ids = _online_user_ids(db, ids, now)
    online = len(online_ids)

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
        queue = int(db.query(func.count(PvpMatch.id)).filter(PvpMatch.status == "waiting").scalar() or 0)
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

    _record_trend(online, playing, queue)
    trend = _trend_points()

    online_delta = _delta_vs_hour_ago("online", online)
    playing_delta = _delta_vs_hour_ago("playing", playing)
    queue_delta = _delta_vs_hour_ago("queue", queue)

    funnel = _funnel(db, ids)
    scenes = _scene_stats(db, ids)
    alerts = _alerts(db, ids, scenes)

    return {
        "scope": "team" if ids is not None else "platform",
        "updated_at": now.isoformat(),
        "kpi": {
            "online": online,
            "online_delta": online_delta,
            "queue": queue,
            "queue_delta": queue_delta,
            "playing_matches": playing,
            "playing_people": playing_people,
            "playing_delta": playing_delta,
            "today_new": today_new,
            "today_completed": today_done,
        },
        "trend": trend,
        "funnel": funnel,
        "scenes": scenes,
        "alerts": alerts,
    }
