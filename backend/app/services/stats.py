from datetime import UTC, datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.roles import ROLE_PARTICIPANT, STAFF_ROLES
from app.models.game import GameRound, GameSession
from app.models.survey import PersonalityScore, SurveyResponse
from app.models.user import User


def current_week_start_utc() -> datetime:
    """本周周一 00:00 UTC（ISO 周）。"""
    now = datetime.now(UTC)
    start = now - timedelta(days=now.weekday())
    return start.replace(hour=0, minute=0, second=0, microsecond=0)


def user_game_stats(
    db: Session,
    user_id: int,
    *,
    since: datetime | None = None,
) -> tuple[int, int]:
    """返回 (总得分, 已完成场次)。since 不为空时只统计该时间之后结束的对局。"""
    filters = [
        GameSession.user_id == user_id,
        GameSession.status == "finished",
    ]
    if since is not None:
        end_time = func.coalesce(GameSession.finished_at, GameSession.started_at)
        filters.append(end_time >= since)

    total = (
        db.query(func.coalesce(func.sum(GameSession.my_score), 0))
        .filter(*filters)
        .scalar()
    )
    count = db.query(func.count(GameSession.id)).filter(*filters).scalar()
    return int(total or 0), int(count or 0)


def latest_personality(db: Session, user_id: int) -> PersonalityScore | None:
    return (
        db.query(PersonalityScore)
        .filter(PersonalityScore.user_id == user_id)
        .order_by(PersonalityScore.id.desc())
        .first()
    )


def survey_status_for_user(db: Session, user_id: int) -> str:
    submitted = (
        db.query(SurveyResponse)
        .filter(SurveyResponse.user_id == user_id, SurveyResponse.status == "submitted")
        .order_by(SurveyResponse.id.desc())
        .first()
    )
    if submitted is None:
        in_progress = (
            db.query(SurveyResponse)
            .filter(SurveyResponse.user_id == user_id, SurveyResponse.status == "in_progress")
            .first()
        )
        return "作答中" if in_progress else "未完成"
    if submitted.quality_passed is False:
        return "质量未过"
    return "已完成"


def survey_quality_passed_for_user(db: Session, user_id: int) -> bool | None:
    """已提交问卷的质量结果；未提交返回 None。"""
    submitted = (
        db.query(SurveyResponse)
        .filter(SurveyResponse.user_id == user_id, SurveyResponse.status == "submitted")
        .order_by(SurveyResponse.id.desc())
        .first()
    )
    if submitted is None:
        return None
    return submitted.quality_passed


def _leaderboard_eligible_users(db: Session) -> list[User]:
    """排行榜仅统计普通参与者：排除管理侧、调试账号、系统总管邮箱。"""
    seed_email = settings.seed_admin_email.lower().strip()
    sudo_email = settings.sudo_email.lower().strip()
    return (
        db.query(User)
        .filter(
            User.status == "active",
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
            User.role.notin_(tuple(STAFF_ROLES)),
            func.lower(User.email) != seed_email,
            func.lower(User.email) != sudo_email,
        )
        .all()
    )


def build_leaderboard_rows(db: Session, period: str = "all") -> list[dict]:
    since = current_week_start_utc() if period == "weekly" else None
    users = _leaderboard_eligible_users(db)
    user_ids = [u.id for u in users]
    if not user_ids:
        return []

    session_filters = [
        GameSession.user_id.in_(user_ids),
        GameSession.status == "finished",
    ]
    if since is not None:
        session_filters.append(
            func.coalesce(GameSession.finished_at, GameSession.started_at) >= since
        )
    game_stats = {
        user_id: (int(total or 0), int(count or 0))
        for user_id, total, count in (
            db.query(
                GameSession.user_id,
                func.coalesce(func.sum(GameSession.my_score), 0),
                func.count(GameSession.id),
            )
            .filter(*session_filters)
            .group_by(GameSession.user_id)
            .all()
        )
    }

    personalities: dict[int, PersonalityScore] = {}
    for personality in (
        db.query(PersonalityScore)
        .filter(PersonalityScore.user_id.in_(user_ids))
        .order_by(PersonalityScore.id.desc())
        .all()
    ):
        personalities.setdefault(personality.user_id, personality)

    responses: dict[int, SurveyResponse] = {}
    for response in (
        db.query(SurveyResponse)
        .filter(SurveyResponse.user_id.in_(user_ids))
        .order_by(SurveyResponse.id.desc())
        .all()
    ):
        current = responses.get(response.user_id)
        if current is None or (current.status != "submitted" and response.status == "submitted"):
            responses[response.user_id] = response

    rows = []
    for u in users:
        # 双保险：角色若被误标成管理侧，绝不进榜
        if u.role != ROLE_PARTICIPANT or u.role in STAFF_ROLES:
            continue
        if getattr(u, "is_debug", False):
            continue
        total, sessions = game_stats.get(u.id, (0, 0))
        if period == "weekly" and sessions == 0:
            continue
        personality = personalities.get(u.id)
        response = responses.get(u.id)
        if response is None:
            survey_status = "未完成"
        elif response.status == "in_progress":
            survey_status = "作答中"
        elif response.quality_passed is False:
            survey_status = "质量未过"
        else:
            survey_status = "已完成"
        rows.append(
            {
                "user_id": u.id,
                "nickname": u.nickname,
                "public_id": u.public_id,
                "total_score": total,
                "sessions_count": sessions,
                "personality_summary": personality.summary_label if personality else "待生成",
                "survey_status": survey_status,
            }
        )
    rows.sort(key=lambda x: (-x["total_score"], -x["sessions_count"], x["public_id"]))
    for i, row in enumerate(rows, start=1):
        row["rank"] = i
    return rows


def admin_overview_stats(db: Session) -> dict:
    total_users = (
        db.query(func.count(User.id))
        .filter(User.role == "participant", User.is_debug.is_(False))
        .scalar()
        or 0
    )
    submitted = (
        db.query(func.count(func.distinct(SurveyResponse.user_id)))
        .join(User, User.id == SurveyResponse.user_id)
        .filter(
            SurveyResponse.status == "submitted",
            User.role == "participant",
            User.is_debug.is_(False),
        )
        .scalar()
        or 0
    )
    completion_rate = round(submitted / total_users * 100, 1) if total_users else 0.0

    valid_rounds = (
        db.query(func.count(GameRound.id))
        .join(GameSession, GameRound.session_id == GameSession.id)
        .join(User, User.id == GameSession.user_id)
        .filter(
            GameSession.status == "finished",
            GameRound.my_choice.in_(("A", "B")),
            User.is_debug.is_(False),
        )
        .scalar()
        or 0
    )
    coop_rounds = (
        db.query(func.count(GameRound.id))
        .join(GameSession, GameRound.session_id == GameSession.id)
        .join(User, User.id == GameSession.user_id)
        .filter(
            GameSession.status == "finished",
            GameRound.my_choice == "A",
            User.is_debug.is_(False),
        )
        .scalar()
        or 0
    )
    coop_rate = round(coop_rounds / valid_rounds * 100, 1) if valid_rounds else 0.0

    return {
        "total_users": int(total_users),
        "survey_completion_rate": completion_rate,
        "valid_rounds": int(valid_rounds),
        "avg_coop_rate": coop_rate,
    }
