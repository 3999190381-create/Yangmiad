"""轻量心跳：正式参与者上报，运营总览按窗口计真在线。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.roles import ROLE_PARTICIPANT
from app.models.presence import UserPresence
from app.models.user import User

# 客户端约 25s 一次；窗口覆盖约 2～3 次漏跳
ONLINE_TTL = timedelta(seconds=75)


def _now() -> datetime:
    return datetime.now(UTC)


def touch_presence(db: Session, user: User) -> bool:
    """写入/刷新心跳。仅正式参与者计入；返回是否计入在线。"""
    if user.role != ROLE_PARTICIPANT or user.is_debug or user.status != "active":
        return False
    row = db.get(UserPresence, user.id)
    now = _now()
    if row is None:
        db.add(UserPresence(user_id=user.id, last_seen_at=now))
    else:
        row.last_seen_at = now
    db.commit()
    return True


def clear_presence(db: Session, user_id: int) -> None:
    row = db.get(UserPresence, user_id)
    if row is not None:
        db.delete(row)
        db.commit()


def online_user_ids(db: Session, scope_ids: set[int] | None = None) -> set[int]:
    cutoff = _now() - ONLINE_TTL
    # SQLite 可能存 naive；比较时统一
    rows = (
        db.query(UserPresence.user_id, UserPresence.last_seen_at)
        .join(User, User.id == UserPresence.user_id)
        .filter(
            User.role == ROLE_PARTICIPANT,
            User.is_debug.is_(False),
            User.status == "active",
        )
        .all()
    )
    online: set[int] = set()
    for uid, seen in rows:
        if seen is None:
            continue
        if seen.tzinfo is None:
            seen = seen.replace(tzinfo=UTC)
        if seen >= cutoff:
            online.add(uid)
    if scope_ids is not None:
        online &= scope_ids
    return online


def count_online(db: Session, scope_ids: set[int] | None = None) -> int:
    return len(online_user_ids(db, scope_ids))
