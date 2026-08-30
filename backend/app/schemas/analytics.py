from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


PropertyValue = str | int | float | bool | None


class BehaviorEventIn(BaseModel):
    event_id: str = Field(min_length=8, max_length=64)
    session_id: str = Field(min_length=8, max_length=64)
    device_id: str = Field(min_length=8, max_length=64)
    surface: Literal["bfi", "games"]
    event_type: Literal[
        "page_view",
        "page_exit",
        "stage_view",
        "visibility",
        "click",
        "field_change",
        "scroll_depth",
        "viewport_resize",
    ]
    stage: str | None = Field(default=None, max_length=64)
    element_key: str | None = Field(default=None, max_length=96)
    occurred_at: datetime
    properties: dict[str, PropertyValue] = Field(default_factory=dict)

    @field_validator("properties")
    @classmethod
    def limit_properties(cls, value: dict[str, PropertyValue]):
        if len(value) > 24:
            raise ValueError("事件属性过多")
        if any(len(str(key)) > 48 or len(str(item)) > 256 for key, item in value.items()):
            raise ValueError("事件属性过长")
        return value


class BehaviorEventBatchIn(BaseModel):
    events: list[BehaviorEventIn] = Field(min_length=1, max_length=50)


class BehaviorEventBatchOut(BaseModel):
    accepted: int
    duplicates: int
