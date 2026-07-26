"""子管「我的团队概览」：仅统计名下邀请码招募的参与者。"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.roles import (
    INVITE_KIND_PARTICIPANT,
    ROLE_PARTICIPANT,
    ROLE_SUB,
    is_sudo,
)
from app.data.stag_hunt_seed import STAG_HUNT_CODE
from app.models.admin_extra import InviteCode
from app.models.game import Experiment, ExperimentScene, GameComprehension, GameSession
from app.models.match import PvpDecisionTelemetry, PvpMatch
from app.models.presence import UserPresence
from app.models.survey import SurveyResponse
from app.models.user import User
from app.services.experiment_progress import personality_feedback_unlocked
from app.services.presence import online_user_ids
from app.services.rbac_scope import owned_invite_ids, participant_query_for_staff

STAGE_ORDER = [
    ("registered", "已注册"),
    ("survey", "问卷作答中"),
    ("survey_done", "已完成问卷"),
    ("comprehension", "理解检查"),
    ("waiting", "等待匹配"),
    ("playing", "对局中"),
    ("done", "已完成实验"),
]


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def _naive(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.replace(tzinfo=None)
    return dt


def _local_day_start(now: datetime, days_ago: int = 0) -> datetime:
    local = now.astimezone()
    start = local.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    return start.astimezone(UTC)


def _format_activity(ts: datetime | None, now: datetime) -> str:
    if ts is None:
        return "暂无活动"
    ts = _aware(ts)
    assert ts is not None
    delta = (now - ts).total_seconds()
    if delta < 60:
        return "刚刚"
    if delta < 3600:
        return f"{int(delta // 60)}分钟前"
    local_now = now.astimezone()
    local_ts = ts.astimezone()
    if local_ts.date() == local_now.date():
        return f"今天 {local_ts.strftime('%H:%M')}"
    if local_ts.date() == (local_now.date() - timedelta(days=1)):
        return f"昨天 {local_ts.strftime('%H:%M')}"
    if (local_now.date() - local_ts.date()).days < 7:
        return local_ts.strftime("%m-%d %H:%M")
    return local_ts.strftime("%Y-%m-%d %H:%M")


def _required_scene_ids(db: Session) -> set[int]:
    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    if experiment is None:
        return set()
    return {
        sid
        for (sid,) in db.query(ExperimentScene.id)
        .filter(
            ExperimentScene.experiment_id == experiment.id,
            ExperimentScene.enabled.is_(True),
            ExperimentScene.required.is_(True),
        )
        .all()
    }


def _progress_for_user(
    *,
    user_id: int,
    survey_map: dict[int, str],
    comprehension_passed: set[int],
    waiting_ids: set[int],
    playing_ids: set[int],
    done_ids: set[int],
) -> tuple[str, str]:
    """返回 (stage_key, label)。"""
    if user_id in done_ids:
        return "done", "已完成实验"
    if user_id in playing_ids:
        return "playing", "对局中"
    if user_id in waiting_ids:
        return "waiting", "等待匹配"
    survey = survey_map.get(user_id, "未完成")
    if survey in ("已完成", "质量未过"):
        if user_id in comprehension_passed:
            return "comprehension", "待开始匹配"
        return "survey_done", "已完成问卷"
    if survey == "作答中":
        return "survey", "问卷作答中"
    return "registered", "已注册"


def build_team_overview(db: Session, staff: User) -> dict[str, Any]:
    # 真实子管；sudo 切到子管界面时可预览（按本人名下邀请码，通常为空）
    if staff.role != ROLE_SUB and not is_sudo(staff):
        raise PermissionError("仅子管理员可查看团队概览")

    now = _now()
    if staff.role == ROLE_SUB:
        users = (
            participant_query_for_staff(db, staff)
            .filter(User.role == ROLE_PARTICIPANT)
            .order_by(User.id.desc())
            .all()
        )
    else:
        # sudo：禁止走总管「全量参与者」查询，只看自己名下码（一般为空）
        invite_ids = owned_invite_ids(db, staff.id)
        if not invite_ids:
            users = []
        else:
            users = (
                db.query(User)
                .filter(
                    User.role == ROLE_PARTICIPANT,
                    User.invited_by_code_id.in_(invite_ids),
                )
                .order_by(User.id.desc())
                .all()
            )
    user_ids = [u.id for u in users]
    id_set = set(user_ids)

    online_ids = online_user_ids(db, id_set) if id_set else set()

    # 问卷状态
    survey_map: dict[int, str] = {}
    if user_ids:
        responses = (
            db.query(SurveyResponse)
            .filter(SurveyResponse.user_id.in_(user_ids))
            .order_by(SurveyResponse.id.desc())
            .all()
        )
        seen: set[int] = set()
        for r in responses:
            if r.user_id in seen:
                continue
            seen.add(r.user_id)
            if r.status == "submitted":
                survey_map[r.user_id] = "质量未过" if r.quality_passed is False else "已完成"
            elif r.status == "in_progress":
                survey_map[r.user_id] = "作答中"

    survey_done_ids = {uid for uid, st in survey_map.items() if st in ("已完成", "质量未过")}

    experiment = db.query(Experiment).filter(Experiment.code == STAG_HUNT_CODE).first()
    comprehension_passed: set[int] = set()
    if experiment and user_ids:
        comprehension_passed = {
            uid
            for (uid,) in db.query(GameComprehension.user_id)
            .filter(
                GameComprehension.experiment_id == experiment.id,
                GameComprehension.passed.is_(True),
                GameComprehension.user_id.in_(user_ids),
            )
            .all()
        }

    waiting_ids: set[int] = set()
    playing_ids: set[int] = set()
    if user_ids:
        for m in db.query(PvpMatch).filter(PvpMatch.status == "waiting").all():
            if m.user_a_id in id_set:
                waiting_ids.add(m.user_a_id)
        for m in db.query(PvpMatch).filter(PvpMatch.status == "playing").all():
            if m.user_a_id in id_set:
                playing_ids.add(m.user_a_id)
            if m.user_b_id and m.user_b_id in id_set:
                playing_ids.add(m.user_b_id)
        playing_sessions = (
            db.query(GameSession.user_id)
            .filter(GameSession.user_id.in_(user_ids), GameSession.status == "playing")
            .all()
        )
        playing_ids.update(uid for (uid,) in playing_sessions)

    done_ids = {u.id for u in users if personality_feedback_unlocked(db, u.id)}

    # KPI
    kpi = {
        "participants": len(users),
        "online": len(online_ids),
        "survey_done": len(survey_done_ids),
        "experiment_done": len(done_ids),
    }

    # 阶段分布
    stage_counts = {key: 0 for key, _ in STAGE_ORDER}
    progress_by_user: dict[int, tuple[str, str]] = {}
    for u in users:
        key, label = _progress_for_user(
            user_id=u.id,
            survey_map=survey_map,
            comprehension_passed=comprehension_passed,
            waiting_ids=waiting_ids,
            playing_ids=playing_ids,
            done_ids=done_ids,
        )
        progress_by_user[u.id] = (key, label)
        stage_counts[key] = stage_counts.get(key, 0) + 1

    stages = [
        {"key": key, "label": label, "count": stage_counts.get(key, 0)}
        for key, label in STAGE_ORDER
    ]

    # 最近活动时间
    last_active: dict[int, datetime] = {}
    for u in users:
        if u.created_at:
            last_active[u.id] = _aware(u.created_at) or now

    def _bump(uid: int, ts: datetime | None) -> None:
        ts = _aware(ts)
        if ts is None:
            return
        prev = last_active.get(uid)
        if prev is None or ts > prev:
            last_active[uid] = ts

    if user_ids:
        for uid, seen in (
            db.query(UserPresence.user_id, UserPresence.last_seen_at)
            .filter(UserPresence.user_id.in_(user_ids))
            .all()
        ):
            _bump(uid, seen)
        for r in (
            db.query(SurveyResponse)
            .filter(SurveyResponse.user_id.in_(user_ids))
            .all()
        ):
            _bump(r.user_id, getattr(r, "submitted_at", None) or r.started_at)
        for uid, submitted_at in (
            db.query(PvpDecisionTelemetry.user_id, PvpDecisionTelemetry.submitted_at)
            .filter(PvpDecisionTelemetry.user_id.in_(user_ids))
            .all()
        ):
            _bump(uid, submitted_at)
        for m in (
            db.query(PvpMatch)
            .filter(or_(PvpMatch.user_a_id.in_(user_ids), PvpMatch.user_b_id.in_(user_ids)))
            .all()
        ):
            _bump(m.user_a_id, m.created_at)
            if m.user_b_id:
                _bump(m.user_b_id, m.created_at)
            _bump(m.user_a_id, m.finished_at)
            if m.user_b_id:
                _bump(m.user_b_id, m.finished_at)
        for s in (
            db.query(GameSession)
            .filter(GameSession.user_id.in_(user_ids))
            .all()
        ):
            _bump(s.user_id, s.started_at)
            _bump(s.user_id, s.finished_at)

    # 未完成列表
    incomplete = []
    for u in users:
        if u.id in done_ids:
            continue
        key, label = progress_by_user[u.id]
        incomplete.append(
            {
                "user_id": u.id,
                "nickname": u.nickname,
                "public_id": u.public_id,
                "stage_key": key,
                "progress": label,
                "last_active_at": last_active.get(u.id).isoformat() if last_active.get(u.id) else None,
                "last_active_label": _format_activity(last_active.get(u.id), now),
                "online": u.id in online_ids,
            }
        )
    incomplete.sort(
        key=lambda row: row["last_active_at"] or "",
        reverse=True,
    )

    # 近 7 天趋势
    required = _required_scene_ids(db)
    finish_by_user: dict[int, list[datetime]] = defaultdict(list)
    if required and user_ids:
        for uid, finished_at, started_at, scene_id in (
            db.query(
                GameSession.user_id,
                GameSession.finished_at,
                GameSession.started_at,
                GameSession.scene_id,
            )
            .filter(
                GameSession.user_id.in_(user_ids),
                GameSession.mode == "matched",
                GameSession.status == "finished",
                GameSession.scene_id.in_(required),
            )
            .all()
        ):
            ts = _aware(finished_at or started_at)
            if ts:
                finish_by_user[uid].append(ts)

    # 完成日：该用户全部必做场景都完成时，取最晚一场 finished 的日期
    completed_on: dict[int, datetime] = {}
    for uid in done_ids:
        times = finish_by_user.get(uid) or []
        if times:
            completed_on[uid] = max(times)

    trend = []
    for i in range(6, -1, -1):
        day_start = _local_day_start(now, i)
        day_end = day_start + timedelta(days=1)
        day_label = day_start.astimezone().strftime("%m-%d")
        recruited = sum(
            1
            for u in users
            if u.created_at and day_start <= (_aware(u.created_at) or now) < day_end
        )
        completed = sum(
            1
            for uid, ts in completed_on.items()
            if day_start <= ts < day_end
        )
        trend.append(
            {
                "date": day_start.date().isoformat(),
                "label": day_label,
                "recruited": recruited,
                "completed": completed,
            }
        )

    # 邀请码进度
    invite_ids = owned_invite_ids(db, staff.id)
    invites = []
    if invite_ids:
        rows = (
            db.query(InviteCode)
            .filter(
                InviteCode.id.in_(invite_ids),
                InviteCode.kind == INVITE_KIND_PARTICIPANT,
            )
            .order_by(InviteCode.id.desc())
            .all()
        )
        for row in rows:
            max_uses = int(row.max_uses or 0)
            used = int(row.used_count or 0)
            invites.append(
                {
                    "id": row.id,
                    "code": row.code,
                    "note": row.note or "",
                    "enabled": bool(row.enabled),
                    "used_count": used,
                    "max_uses": max_uses,
                    "unlimited": max_uses <= 0,
                    "remaining": None if max_uses <= 0 else max(0, max_uses - used),
                    "progress_pct": None
                    if max_uses <= 0
                    else min(100, round(used / max_uses * 100, 1)),
                }
            )

    return {
        "scope": "team",
        "updated_at": now.isoformat(),
        "kpi": kpi,
        "trend_7d": trend,
        "invites": invites,
        "stages": stages,
        "incomplete": incomplete[:50],
        "incomplete_total": len(incomplete),
    }
