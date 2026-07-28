import asyncio
import csv
import io

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.core.database import Base
from app.models.user import User
from app.services.admin_export import export_dataset


async def _read_csv(response):
    chunks = []
    async for chunk in response.body_iterator:
        chunks.append(chunk if isinstance(chunk, bytes) else chunk.encode("utf-8"))
    text = b"".join(chunks).decode("utf-8-sig")
    return list(csv.reader(io.StringIO(text)))


def test_users_export_batches_queries_and_escapes_spreadsheet_formulas():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        admin = User(
            public_id="A-EXPORT",
            email="admin-export@example.com",
            password_hash="x",
            nickname="admin",
            role="super_admin",
        )
        participants = [
            User(
                public_id=f"U-EXPORT-{index}",
                email=f"export-{index}@example.com",
                password_hash="x",
                nickname="=2+2" if index == 0 else f"participant-{index}",
                role="participant",
            )
            for index in range(20)
        ]
        db.add_all([admin, *participants])
        db.commit()
        db.refresh(admin)

        query_count = 0

        def count_query(*_args):
            nonlocal query_count
            query_count += 1

        event.listen(engine, "before_cursor_execute", count_query)
        response = export_dataset(
            db,
            admin,
            kind="users",
            fmt="csv",
            filename=None,
        )
        event.remove(engine, "before_cursor_execute", count_query)

        rows = asyncio.run(_read_csv(response))
        assert query_count <= 4
        assert len(rows) == 21
        assert rows[1][2] == "'=2+2"
        assert response.headers["cache-control"] == "no-store"
