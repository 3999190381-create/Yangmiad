from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import and_, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.roles import (
    INVITE_KIND_PARTICIPANT,
    INVITE_KIND_SUB,
    INVITE_KINDS,
    ROLE_PARTICIPANT,
    ROLE_SUB,
    is_sudo,
)
from app.core.security import create_access_token, hash_password, verify_password
from app.models.admin_extra import AccountEvent, InviteCode
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)
from app.services.sudo_reset import reset_sudo_progress
from app.services.public_ids import assign_public_id
from app.models.survey import SurveyResponse

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _normalize_login(raw: str) -> str:
    """管理员可用别名 admin 登录；含 @ 按邮箱，否则保留原串供昵称匹配。"""
    value = raw.strip()
    lowered = value.lower()
    alias = settings.seed_admin_login.lower().strip()
    if lowered == alias or lowered == "admin":
        return settings.seed_admin_email.lower().strip()
    return value


def _is_reserved_admin_identity(raw: str) -> bool:
    value = raw.lower().strip()
    return value in {
        settings.seed_admin_login.lower().strip(),
        "admin",
        settings.seed_admin_email.lower().strip(),
    }


def _normalize_nickname(raw: str) -> str:
    return raw.strip()


def _find_user_for_login(db: Session, raw: str) -> User | None:
    """邮箱（含 @ 或管理员别名）或昵称（大小写不敏感）登录。"""
    value = _normalize_login(raw)
    lowered = value.lower()
    if "@" in value or lowered == settings.seed_admin_email.lower().strip():
        return db.query(User).filter(User.email == lowered).first()
    return (
        db.query(User)
        .filter(func.lower(User.nickname) == lowered)
        .first()
    )


def _load_valid_invite(db: Session, raw: str) -> InviteCode:
    """校验邀请码可用性（不扣次数）。"""
    code = raw.strip().upper()
    if not code:
        raise HTTPException(status_code=400, detail="请填写邀请码")

    invite = db.query(InviteCode).filter(InviteCode.code == code).first()
    if invite is None or not invite.enabled:
        raise HTTPException(status_code=400, detail="邀请码无效或已停用")

    kind = (invite.kind or INVITE_KIND_PARTICIPANT).strip()
    if kind not in INVITE_KINDS:
        raise HTTPException(status_code=400, detail="邀请码类型无效")
    if kind == INVITE_KIND_PARTICIPANT and invite.owner_id is None:
        raise HTTPException(
            status_code=400,
            detail="该参与者邀请码尚未分配给子管理员，暂时无法使用",
        )
    if invite.max_uses > 0 and invite.used_count >= invite.max_uses:
        raise HTTPException(status_code=400, detail="邀请码已用完")
    return invite


def _consume_invite(db: Session, invite: InviteCode) -> InviteCode:
    """原子扣减邀请码次数；与用户创建同事务，失败由调用方 rollback。"""
    filters = [
        InviteCode.id == invite.id,
        InviteCode.enabled.is_(True),
    ]
    if invite.max_uses > 0:
        filters.append(InviteCode.used_count < InviteCode.max_uses)

    updated = (
        db.query(InviteCode)
        .filter(and_(*filters))
        .update(
            {InviteCode.used_count: InviteCode.used_count + 1},
            synchronize_session=False,
        )
    )
    if updated != 1:
        raise HTTPException(status_code=400, detail="邀请码已用完")

    db.refresh(invite)
    return invite


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    nickname = _normalize_nickname(body.nickname)
    if not nickname:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="请输入昵称")
    if _is_reserved_admin_identity(email) or _is_reserved_admin_identity(nickname):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该账号为系统保留，请更换邮箱或昵称")

    exists = db.query(User).filter(User.email == email).first()
    if exists:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该邮箱已注册")

    nick_taken = (
        db.query(User)
        .filter(func.lower(User.nickname) == nickname.lower())
        .first()
    )
    if nick_taken:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该昵称已被使用，请换一个")

    invite = _load_valid_invite(db, body.invite_code)
    kind = (invite.kind or INVITE_KIND_PARTICIPANT).strip()
    role = ROLE_SUB if kind == INVITE_KIND_SUB else ROLE_PARTICIPANT

    try:
        invite = _consume_invite(db, invite)
        user = User(
            # The final public id is derived from the database-generated primary key.
            # A unique placeholder lets concurrent inserts safely reach the first flush.
            # 占位须 ≤ public_id 列宽（32）；正式值在 flush 后写成 U-{1000+id}
            public_id=f"P-{uuid4().hex[:28]}",
            email=email,
            password_hash=hash_password(body.password),
            nickname=nickname,
            role=role,
            status="active",
            is_debug=bool(getattr(invite, "is_debug", False)),
            invited_by_code_id=invite.id,
            current_manager_id=invite.owner_id if role == ROLE_PARTICIPANT else None,
            manager_history=[],
        )
        db.add(user)
        db.flush()
        assign_public_id(db, user)
        db.add(
            AccountEvent(
                user_id=user.id,
                event_type="register",
                detail=f"使用邀请码 {invite.code} 注册成功，角色为{'子管理员' if role == ROLE_SUB else '参与者'}",
            )
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="注册请求发生冲突，请重试；若邮箱或昵称已占用请直接登录或更换",
        ) from None
    except Exception:
        db.rollback()
        raise
    db.refresh(user)

    token = create_access_token(user.id, user.password_hash)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
    user = _find_user_for_login(db, body.email)
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="账号或密码错误")
    if user.status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="账号已被禁用")

    token = create_access_token(user.id, user.password_hash)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.put("/profile", response_model=UserOut)
def update_profile(
    body: ProfileUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """参与者完善实名研究资料；每次修改后重新进入审核队列。"""
    if current_user.role != ROLE_PARTICIPANT:
        raise HTTPException(status_code=403, detail="只有参与者需要填写研究资料")
    submitted = (
        db.query(SurveyResponse.id)
        .filter(SurveyResponse.user_id == current_user.id, SurveyResponse.status == "submitted")
        .first()
    )
    if submitted:
        raise HTTPException(status_code=409, detail="正式问卷已提交，个人资料已锁定；如需修改请联系管理员")
    current_user.full_name = body.full_name.strip()
    current_user.birth_date = body.birth_date
    current_user.gender = body.gender
    current_user.major = body.major.strip()
    current_user.class_name = body.class_name.strip()
    current_user.student_id = body.student_id
    current_user.profile_review_status = "pending"
    current_user.profile_review_note = None
    current_user.profile_reviewed_by = None
    current_user.profile_reviewed_at = None
    db.add(
        AccountEvent(
            user_id=current_user.id,
            actor_id=current_user.id,
            event_type="profile_submitted",
            detail="用户提交个人资料，等待管理员审核",
        )
    )
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """参与者 / 管理员自助修改密码（需验证当前密码）。"""
    if not verify_password(body.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="当前密码不正确")
    if body.current_password == body.new_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="新密码不能与当前密码相同")

    current_user.password_hash = hash_password(body.new_password)
    db.add(
        AccountEvent(
            user_id=current_user.id,
            actor_id=current_user.id,
            event_type="change_password",
            detail="用户自助修改密码",
        )
    )
    db.commit()
    return {"ok": True}


@router.post("/sudo-reset-progress")
def sudo_reset_progress(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """仅 sudo：清空本人问卷、理解检查与对局进度，便于反复走参与者流程。"""
    if not is_sudo(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅调试账号 sudo 可用")
    deleted = reset_sudo_progress(db, current_user)
    db.add(
        AccountEvent(
            user_id=current_user.id,
            actor_id=current_user.id,
            event_type="sudo_reset_progress",
            detail="sudo 重置本人实验进度（问卷/理解检查/对局）",
        )
    )
    db.commit()
    return {"ok": True, "deleted": deleted}
