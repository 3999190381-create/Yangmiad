import threading
import time

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_participant
from app.core.database import get_db
from app.models.user import User
from app.schemas.admin import LeaderboardEntry, LeaderboardOut
from app.services.stats import build_leaderboard_rows
from app.services.experiment_progress import personality_feedback_unlocked

router = APIRouter(prefix="/api/v1", tags=["leaderboard"])

_CACHE_TTL_SECONDS = 15
_cache_lock = threading.Lock()
_rows_cache: dict[tuple[str, str], tuple[float, list[dict]]] = {}


def _leaderboard_rows(db: Session, period: str) -> list[dict]:
    bind = db.get_bind()
    cache_key = (str(bind.url), period)
    now = time.monotonic()
    with _cache_lock:
        cached = _rows_cache.get(cache_key)
        if cached and now - cached[0] < _CACHE_TTL_SECONDS:
            return cached[1]
    rows = build_leaderboard_rows(db, period=period)
    with _cache_lock:
        _rows_cache[cache_key] = (now, rows)
    return rows


@router.get("/leaderboard", response_model=LeaderboardOut)
def leaderboard(
    period: str = Query(default="weekly", pattern="^(all|weekly)$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_participant),
):
    """排行榜：weekly=本周已完成对局；all=历史累计。"""
    rows = _leaderboard_rows(db, period)
    unlocked = personality_feedback_unlocked(db, current_user.id)
    if not unlocked:
        return LeaderboardOut(period=period, unlocked=False, items=[])
    items = [
        LeaderboardEntry(
            rank=r["rank"],
            nickname=r["public_id"],
            public_id=r["public_id"],
            sessions_count=r["sessions_count"],
            personality_summary=r["personality_summary"],
            total_score=r["total_score"],
        )
        for r in rows
    ]
    return LeaderboardOut(period=period, unlocked=True, items=items)
