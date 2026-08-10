from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.core.database import Base


class Experiment(Base):
    __tablename__ = "experiments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(128))
    status: Mapped[str] = mapped_column(String(32), default="active")  # draft|active|archived
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    rounds_per_scene: Mapped[int] = mapped_column(Integer, default=10)

    scenes: Mapped[list["ExperimentScene"]] = relationship(back_populates="experiment")


class ExperimentScene(Base):
    __tablename__ = "experiment_scenes"
    __table_args__ = (UniqueConstraint("experiment_id", "scene_key", name="uq_scene_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id"), index=True)
    scene_key: Mapped[str] = mapped_column(String(64))
    no: Mapped[str] = mapped_column(String(8))
    title: Mapped[str] = mapped_column(String(128))
    short_desc: Mapped[str] = mapped_column(Text)
    option_a: Mapped[str] = mapped_column(String(128))
    option_b: Mapped[str] = mapped_column(String(128))
    option_a_text: Mapped[str] = mapped_column(Text)
    option_b_text: Mapped[str] = mapped_column(Text)
    required: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 管理员编辑先写入草稿；参与端只读取上面的已发布字段。
    draft_content: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    experiment: Mapped["Experiment"] = relationship(back_populates="scenes")


class GameSession(Base):
    __tablename__ = "game_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id"))
    scene_id: Mapped[int] = mapped_column(ForeignKey("experiment_scenes.id"), index=True)
    mode: Mapped[str] = mapped_column(String(32), default="bot")  # bot|matched|scripted
    bot_policy: Mapped[str] = mapped_column(String(64), default="coop_0.64")
    bot_seed: Mapped[int] = mapped_column(Integer, default=0)
    # intro 未使用；playing | finished | abandoned
    status: Mapped[str] = mapped_column(String(32), default="playing")
    current_round: Mapped[int] = mapped_column(Integer, default=1)
    my_score: Mapped[int] = mapped_column(Integer, default=0)
    opponent_score: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    rounds: Mapped[list["GameRound"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )
    scene: Mapped["ExperimentScene"] = relationship()


class GameRound(Base):
    __tablename__ = "game_rounds"
    __table_args__ = (UniqueConstraint("session_id", "round_no", name="uq_session_round"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("game_sessions.id"), index=True)
    round_no: Mapped[int] = mapped_column(Integer)
    my_choice: Mapped[str] = mapped_column(String(1))  # A|B|T (T=timeout)
    opponent_choice: Mapped[str] = mapped_column(String(1))
    my_points: Mapped[int] = mapped_column(Integer)
    opponent_points: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    session: Mapped["GameSession"] = relationship(back_populates="rounds")


class GameComprehension(Base):
    """参与者进入真人匹配前的规则理解检查。"""

    __tablename__ = "game_comprehension"
    __table_args__ = (
        UniqueConstraint("user_id", "experiment_id", name="uq_game_comprehension_user_exp"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id"), index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    passed: Mapped[bool] = mapped_column(Boolean, default=False)
    last_incorrect_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    passed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
