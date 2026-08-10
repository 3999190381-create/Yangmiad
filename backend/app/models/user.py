from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class User(Base):
    """用户表：谁注册了、密码哈希、角色。"""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    nickname: Mapped[str] = mapped_column(String(64), index=True)
    # participant | sub_admin | super_admin | sudo（旧数据可能仍是 admin）
    role: Mapped[str] = mapped_column(String(32), default="participant")
    status: Mapped[str] = mapped_column(String(32), default="active")
    # 调试链路：sudo 本人或经调试邀请码注册
    is_debug: Mapped[bool] = mapped_column(Boolean, default=False)
    # 注册所用邀请码 id（不建 FK，避免与 invite_codes 循环依赖）
    invited_by_code_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    full_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    gender: Mapped[str | None] = mapped_column(String(24), nullable=True)
    major: Mapped[str | None] = mapped_column(String(128), nullable=True)
    # incomplete | pending | approved | rejected
    profile_review_status: Mapped[str] = mapped_column(String(32), default="incomplete")
    profile_review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    profile_reviewed_by: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    profile_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @property
    def is_sudo(self) -> bool:
        return self.role == "sudo"

    @property
    def age(self) -> int | None:
        if self.birth_date is None:
            return None
        today = date.today()
        return today.year - self.birth_date.year - (
            (today.month, today.day) < (self.birth_date.month, self.birth_date.day)
        )
