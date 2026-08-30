from datetime import UTC, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.requests import Request

from app.api.analytics import collect_behavior_events
from app.core.database import Base
from app.models.analytics import BehaviorEvent
from app.models.user import User
from app.schemas.analytics import BehaviorEventBatchIn
from app.services.admin_export import build_behavior_events_export


def _db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine)()


def _user(role="participant"):
    return User(
        public_id="P-TRACK-1",
        email=f"{role}@example.com",
        password_hash="hash",
        nickname="追踪测试",
        role=role,
        status="active",
        is_debug=False,
    )


def _body():
    return BehaviorEventBatchIn.model_validate(
        {
            "events": [
                {
                    "event_id": "event-00000001",
                    "session_id": "session-0001",
                    "device_id": "device-00001",
                    "surface": "bfi",
                    "event_type": "field_change",
                    "stage": "questions_page_1",
                    "element_key": "input:radio",
                    "occurred_at": datetime.now(UTC).isoformat(),
                    "properties": {"question_no": 1, "value_length": 1},
                }
            ]
        }
    )


def _request():
    return Request({"type": "http", "headers": [(b"user-agent", b"test-browser")]})


def test_behavior_events_are_bound_to_user_and_deduplicated():
    db = _db()
    user = _user()
    db.add(user)
    db.commit()
    db.refresh(user)

    first = collect_behavior_events(_body(), _request(), db, user)
    second = collect_behavior_events(_body(), _request(), db, user)

    assert first.accepted == 1
    assert second.duplicates == 1
    row = db.query(BehaviorEvent).one()
    assert row.user_id == user.id
    assert row.properties == {"question_no": 1, "value_length": 1}


def test_staff_preview_does_not_create_formal_tracking_data():
    db = _db()
    user = _user("super_admin")
    db.add(user)
    db.commit()
    db.refresh(user)

    result = collect_behavior_events(_body(), _request(), db, user)

    assert result.accepted == 0
    assert db.query(BehaviorEvent).count() == 0


def test_viewport_resize_event_is_accepted():
    body = _body()
    event = body.events[0]
    payload = event.model_dump()
    payload.update(
        event_id="event-resize-001",
        event_type="viewport_resize",
        properties={"viewport_width": 430, "viewport_height": 760, "layout": "compact"},
    )

    parsed = BehaviorEventBatchIn.model_validate({"events": [payload]})

    assert parsed.events[0].event_type == "viewport_resize"


def test_sudo_csv_export_contains_behavior_event_and_debug_participant():
    db = _db()
    user = _user()
    user.is_debug = True
    db.add(user)
    db.commit()
    db.refresh(user)
    collect_behavior_events(_body(), _request(), db, user)

    csv_data = build_behavior_events_export(db, include_debug=True, fmt="csv")
    payload = b"".join(csv_data.chunks()).decode("utf-8-sig")

    assert "事件ID,参与者编号,昵称,会话ID" in payload
    assert "event-00000001" in payload
    assert "P-TRACK-1" in payload
