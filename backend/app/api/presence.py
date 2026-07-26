"""参与者在线心跳。"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.services.presence import clear_presence, touch_presence

router = APIRouter(prefix="/api/v1/presence", tags=["presence"])


@router.post("/heartbeat")
def heartbeat(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    counted = touch_presence(db, user)
    return {"ok": True, "counted": counted}


@router.post("/leave")
def leave(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    clear_presence(db, user.id)
    return {"ok": True}
