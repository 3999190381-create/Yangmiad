from datetime import date, datetime

from pydantic import BaseModel, EmailStr, Field, model_validator


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    nickname: str = Field(min_length=1, max_length=64)
    invite_code: str = Field(min_length=1, max_length=64)


class LoginRequest(BaseModel):
    # 支持邮箱、昵称，或管理员别名 admin
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: int
    public_id: str
    email: EmailStr
    nickname: str
    role: str
    status: str
    is_debug: bool = False
    is_sudo: bool = False
    full_name: str | None = None
    birth_date: date | None = None
    age: int | None = None
    gender: str | None = None
    major: str | None = None
    class_name: str | None = None
    student_id: str | None = None
    profile_review_status: str = "incomplete"
    profile_review_note: str | None = None
    survey_consent_confirmed: bool = False
    survey_consent_confirmed_at: datetime | None = None

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=64)
    birth_date: date
    gender: str = Field(pattern="^(female|male|non_binary|prefer_not_to_say)$")
    major: str = Field(min_length=2, max_length=128)
    class_name: str = Field(min_length=1, max_length=128)
    student_id: str = Field(pattern=r"^\d{10}$")

    @model_validator(mode="after")
    def validate_birth_date(self):
        today = date.today()
        age = today.year - self.birth_date.year - (
            (today.month, today.day) < (self.birth_date.month, self.birth_date.day)
        )
        if age < 16 or age > 100:
            raise ValueError("年龄需在 16–100 岁之间")
        return self
