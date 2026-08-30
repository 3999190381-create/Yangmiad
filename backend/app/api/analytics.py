from fastapi import APIRouter, Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.roles import ROLE_PARTICIPANT
from app.models.analytics import BehaviorEvent
from app.models.user import User
from app.schemas.analytics import BehaviorEventBatchIn, BehaviorEventBatchOut

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])


@router.post("/events", response_model=BehaviorEventBatchOut)
def collect_behavior_events(
    body: BehaviorEventBatchIn,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """保存正式参与者的脱敏行为事件；event_id 唯一约束保证重试幂等。"""
    if current_user.role != ROLE_PARTICIPANT:
        return BehaviorEventBatchOut(accepted=0, duplicates=0)

    user_agent = (request.headers.get("user-agent") or "")[:512] or None
    accepted = 0
    duplicates = 0
    for event in body.events:
        try:
            with db.begin_nested():
                db.add(
                    BehaviorEvent(
                        event_id=event.event_id,
                        user_id=current_user.id,
                        session_id=event.session_id,
                        device_id=event.device_id,
                        surface=event.surface,
                        event_type=event.event_type,
                        stage=event.stage,
                        element_key=event.element_key,
                        occurred_at=event.occurred_at,
                        properties=event.properties,
                        user_agent=user_agent,
                    )
                )
                db.flush()
            accepted += 1
        except IntegrityError:
            duplicates += 1
    db.commit()
    return BehaviorEventBatchOut(accepted=accepted, duplicates=duplicates)
