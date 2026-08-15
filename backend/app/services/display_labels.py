import json
from pathlib import Path
from typing import Any


_LABELS_PATH = Path(__file__).resolve().parents[3] / "shared" / "display-labels.json"
with _LABELS_PATH.open(encoding="utf-8") as _file:
    DISPLAY_LABELS: dict[str, dict[str, str]] = json.load(_file)


def label(group: str, value: Any, fallback: str | None = None) -> str:
    """Return a user-facing label while retaining a readable unknown-value fallback."""
    key = "" if value is None else str(value)
    return DISPLAY_LABELS.get(group, {}).get(key, fallback or key or "—")
