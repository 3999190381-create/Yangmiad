"""启动时对已有库做轻量修补（去重 + 补唯一索引 + 补 RBAC 列）。"""

from __future__ import annotations

from sqlalchemy import func, inspect, text
from sqlalchemy.orm import Session

from app.models.game import GameRound
from app.models.match import PvpMatch, PvpRound
from app.models.survey import PersonalityScore, SurveyAnswer, SurveyResponse
from app.models.user import User
from app.models.admin_extra import InviteCode
from app.services.public_ids import prefix_for_role


def _existing_columns(engine, table: str) -> set[str]:
    insp = inspect(engine)
    if table not in insp.get_table_names():
        return set()
    return {c["name"] for c in insp.get_columns(table)}


def ensure_nickname_unique_index(engine) -> None:
    """为已有库补上昵称唯一索引（大小写不敏感）；冲突昵称自动加后缀。"""
    tables = inspect(engine).get_table_names()
    if "users" not in tables:
        return
    with engine.begin() as conn:
        dialect = engine.dialect.name
        # 先处理重复昵称（保留 id 最小的一条）
        if dialect == "sqlite":
            dup_rows = conn.execute(
                text(
                    "SELECT lower(nickname) AS nk FROM users "
                    "GROUP BY lower(nickname) HAVING COUNT(*) > 1"
                )
            ).fetchall()
        else:
            dup_rows = conn.execute(
                text(
                    "SELECT lower(nickname) AS nk FROM users "
                    "GROUP BY lower(nickname) HAVING COUNT(*) > 1"
                )
            ).fetchall()
        for (nk,) in dup_rows:
            users = conn.execute(
                text(
                    "SELECT id, nickname FROM users WHERE lower(nickname) = :nk ORDER BY id ASC"
                ),
                {"nk": nk},
            ).fetchall()
            for uid, nick in users[1:]:
                new_nick = f"{nick}#{uid}"
                # 极端情况下仍冲突则再拼随机后缀
                exists = conn.execute(
                    text("SELECT 1 FROM users WHERE lower(nickname) = lower(:n) LIMIT 1"),
                    {"n": new_nick},
                ).first()
                if exists:
                    new_nick = f"{nick}#{uid}x"
                conn.execute(
                    text("UPDATE users SET nickname = :n WHERE id = :id"),
                    {"n": new_nick, "id": uid},
                )
        conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_users_nickname_lower "
                "ON users (lower(nickname))"
            )
        )


def ensure_rbac_schema(engine) -> None:
    """为已有库补上多层权限相关列（create_all 不会改旧表）。"""
    user_cols = _existing_columns(engine, "users")
    invite_cols = _existing_columns(engine, "invite_codes")
    stmts: list[str] = []
    if "users" in inspect(engine).get_table_names() and "invited_by_code_id" not in user_cols:
        stmts.append("ALTER TABLE users ADD COLUMN invited_by_code_id INTEGER")
    if "users" in inspect(engine).get_table_names() and "is_debug" not in user_cols:
        stmts.append("ALTER TABLE users ADD COLUMN is_debug BOOLEAN DEFAULT FALSE")
    if "invite_codes" in inspect(engine).get_table_names():
        if "kind" not in invite_cols:
            stmts.append(
                "ALTER TABLE invite_codes ADD COLUMN kind VARCHAR(32) DEFAULT 'participant'"
            )
        if "owner_id" not in invite_cols:
            stmts.append("ALTER TABLE invite_codes ADD COLUMN owner_id INTEGER")
        if "is_debug" not in invite_cols:
            stmts.append("ALTER TABLE invite_codes ADD COLUMN is_debug BOOLEAN DEFAULT FALSE")
    if not stmts:
        return
    with engine.begin() as conn:
        for sql in stmts:
            conn.execute(text(sql))
        # 旧邀请码统一标成员工码
        if "kind" not in invite_cols:
            conn.execute(
                text(
                    "UPDATE invite_codes SET kind = 'participant' "
                    "WHERE kind IS NULL OR kind = ''"
                )
            )
        if "is_debug" not in user_cols:
            conn.execute(text("UPDATE users SET is_debug = FALSE WHERE is_debug IS NULL"))
        if "is_debug" not in invite_cols:
            conn.execute(
                text("UPDATE invite_codes SET is_debug = FALSE WHERE is_debug IS NULL")
            )


def ensure_research_workflow_schema(engine) -> None:
    """为旧库补齐资料审核、问卷审计和场景草稿字段。"""
    tables = set(inspect(engine).get_table_names())
    additions: dict[str, list[tuple[str, str]]] = {
        "users": [
            ("full_name", "VARCHAR(64)"),
            ("birth_date", "DATE"),
            ("gender", "VARCHAR(24)"),
            ("major", "VARCHAR(128)"),
            ("class_name", "VARCHAR(128)"),
            ("student_id", "VARCHAR(10)"),
            ("profile_review_status", "VARCHAR(32) DEFAULT 'incomplete'"),
            ("profile_review_note", "TEXT"),
            ("profile_reviewed_by", "INTEGER"),
            ("profile_reviewed_at", "TIMESTAMP"),
            ("current_manager_id", "INTEGER"),
            ("manager_history", "JSON"),
            ("survey_consent_phrase", "VARCHAR(160)"),
            ("survey_consent_confirmed_at", "TIMESTAMP"),
        ],
        "survey_quality_telemetry": [
            ("click_count", "INTEGER DEFAULT 0"),
            ("audit_events", "JSON"),
        ],
        "experiment_scenes": [
            ("image_url", "VARCHAR(500)"),
            ("draft_content", "JSON"),
        ],
    }
    with engine.begin() as conn:
        for table, columns in additions.items():
            if table not in tables:
                continue
            existing = _existing_columns(engine, table)
            for name, sql_type in columns:
                if name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}"))
        if "users" in tables:
            conn.execute(
                text(
                    "UPDATE users SET profile_review_status = 'incomplete' "
                    "WHERE profile_review_status IS NULL OR profile_review_status = ''"
                )
            )


def normalize_user_public_ids_and_managers(db: Session) -> None:
    """Backfill explicit manager ownership and role-specific stable public IDs."""
    users = db.query(User).order_by(User.id.asc()).all()
    expected: dict[int, str] = {}
    counters: dict[str, int] = {}
    for user in users:
        prefix = prefix_for_role(user.role)
        counters[prefix] = counters.get(prefix, 0) + 1
        expected[user.id] = f"{prefix}-{counters[prefix]:04d}"

    if any(user.public_id != expected[user.id] for user in users):
        for user in users:
            user.public_id = f"MIGRATING-{user.id}"
        db.flush()
        for user in users:
            user.public_id = expected[user.id]

    invites = {row.id: row for row in db.query(InviteCode).all()}
    for user in users:
        if user.role != "participant" or user.current_manager_id is not None:
            continue
        invite = invites.get(user.invited_by_code_id)
        if invite and invite.owner_id:
            user.current_manager_id = invite.owner_id
    db.commit()



def cleanup_duplicate_survey_responses(db: Session) -> int:
    """同一用户+量表只保留一条：优先 submitted，否则 id 最大的草稿。"""
    rows = (
        db.query(SurveyResponse.user_id, SurveyResponse.instrument_id)
        .group_by(SurveyResponse.user_id, SurveyResponse.instrument_id)
        .having(func.count(SurveyResponse.id) > 1)
        .all()
    )
    removed = 0
    for user_id, instrument_id in rows:
        responses = (
            db.query(SurveyResponse)
            .filter(
                SurveyResponse.user_id == user_id,
                SurveyResponse.instrument_id == instrument_id,
            )
            .order_by(SurveyResponse.id.asc())
            .all()
        )
        keep = next((r for r in responses if r.status == "submitted"), None)
        if keep is None:
            keep = responses[-1]
        for r in responses:
            if r.id == keep.id:
                continue
            db.query(PersonalityScore).filter(PersonalityScore.response_id == r.id).delete()
            db.query(SurveyAnswer).filter(SurveyAnswer.response_id == r.id).delete()
            db.delete(r)
            removed += 1
    if removed:
        db.commit()
    return removed


def ensure_survey_response_unique_index(engine) -> None:
    """为已有库补上唯一索引（create_all 不会改旧表结构）。"""
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_instrument_response "
                "ON survey_responses (user_id, instrument_id)"
            )
        )


def ensure_runtime_query_indexes(engine) -> None:
    """Add indexes used by polling and operational queries to existing databases."""
    statements = (
        "CREATE INDEX IF NOT EXISTS ix_pvp_status_scene_id ON pvp_matches (status, scene_id, id)",
        "CREATE INDEX IF NOT EXISTS ix_pvp_status_deadline ON pvp_matches (status, round_deadline)",
        "CREATE INDEX IF NOT EXISTS ix_game_user_exp_status ON game_sessions (user_id, experiment_id, status)",
        "CREATE INDEX IF NOT EXISTS ix_survey_user_status ON survey_responses (user_id, status)",
        "CREATE INDEX IF NOT EXISTS ix_presence_last_seen_at ON user_presence (last_seen_at)",
    )
    tables = set(inspect(engine).get_table_names())
    required_tables = (
        "pvp_matches",
        "pvp_matches",
        "game_sessions",
        "survey_responses",
        "user_presence",
    )
    with engine.begin() as conn:
        for table, statement in zip(required_tables, statements, strict=True):
            if table in tables:
                conn.execute(text(statement))


def repair_pvp_timeout_choices(db: Session) -> int:
    """Repair historical mirrored rounds that represented a PvP timeout as choice B."""
    timed_out_rounds = (
        db.query(PvpMatch, PvpRound)
        .join(PvpRound, PvpRound.match_id == PvpMatch.id)
        .filter((PvpRound.a_timed_out.is_(True)) | (PvpRound.b_timed_out.is_(True)))
        .all()
    )
    changed = 0
    for match, rnd in timed_out_rounds:
        for session_id, my_timed_out, opponent_timed_out in (
            (match.session_a_id, rnd.a_timed_out, rnd.b_timed_out),
            (match.session_b_id, rnd.b_timed_out, rnd.a_timed_out),
        ):
            if session_id is None:
                continue
            mirrored = (
                db.query(GameRound)
                .filter(
                    GameRound.session_id == session_id,
                    GameRound.round_no == rnd.round_no,
                )
                .one_or_none()
            )
            if mirrored is None:
                continue
            if my_timed_out and mirrored.my_choice != "T":
                mirrored.my_choice = "T"
                changed += 1
            if opponent_timed_out and mirrored.opponent_choice != "T":
                mirrored.opponent_choice = "T"
                changed += 1
    if changed:
        db.commit()
    return changed
