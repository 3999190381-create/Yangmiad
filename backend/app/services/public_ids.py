from __future__ import annotations

from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.core.roles import ROLE_PARTICIPANT, ROLE_SUB, ROLE_SUDO, ROLE_SUPER
from app.models.user import User


ROLE_PREFIX = {
    ROLE_PARTICIPANT: "ID",
    ROLE_SUB: "SUB",
    ROLE_SUPER: "ADM",
    "admin": "ADM",
    ROLE_SUDO: "SUDO",
}


def prefix_for_role(role: str) -> str:
    return ROLE_PREFIX.get(role, "ID")


def assign_public_id(db: Session, user: User) -> str:
    """Assign the next stable number inside the user's role namespace."""
    prefix = prefix_for_role(user.role)
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"public-id:{prefix}"})
    count = (
        db.query(func.count(User.id))
        .filter(User.role == user.role, User.id <= user.id)
        .scalar()
        or 1
    )
    user.public_id = f"{prefix}-{int(count):04d}"
    return user.public_id
