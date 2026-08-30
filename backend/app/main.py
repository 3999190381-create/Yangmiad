from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.admin import router as admin_router
from app.api.analytics import router as analytics_router
from app.api.auth import router as auth_router
from app.api.demo import router as demo_router
from app.api.games import router as games_router
from app.api.leaderboard import router as leaderboard_router
from app.api.presence import router as presence_router
from app.api.survey import router as survey_router
from app.core.database import Base, SessionLocal, engine
from app.models import User  # noqa: F401
from app.models import admin_extra as _admin_extra_models  # noqa: F401
from app.models import analytics as _analytics_models  # noqa: F401
from app.models import cms as _cms_models  # noqa: F401
from app.models import game as _game_models  # noqa: F401
from app.models import match as _match_models  # noqa: F401
from app.models import presence as _presence_models  # noqa: F401
from app.models import survey as _survey_models  # noqa: F401
from app.api.pvp import router as pvp_router
from app.api.site import router as site_router
from app.core.config import settings
from app.middleware.protection import ApiProtectionMiddleware
from app.services.seed import seed_all

app = FastAPI(
    title="YangMind Lab API",
    description="人格与合作博弈实验平台 · 后端",
    version="0.4.1",
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None if settings.is_production else "/redoc",
    openapi_url=None if settings.is_production else "/openapi.json",
)

app.add_middleware(
    ApiProtectionMiddleware,
    max_body_bytes=settings.max_request_body_bytes,
    general_limit=settings.api_rate_limit_per_minute,
    auth_limits={
        "/api/v1/auth/login": settings.login_rate_limit_per_minute,
        "/api/v1/auth/register": settings.register_rate_limit_per_minute,
    },
)

# 允许前端跨域访问 API（本地 + 公网域名，见 CORS_ORIGINS）
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    """启动时校验密钥、建表、修补旧库，并写入题库 / 实验种子数据。"""
    settings.validate_security()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        from app.services.db_fixes import (
            cleanup_duplicate_survey_responses,
            ensure_nickname_unique_index,
            ensure_rbac_schema,
            ensure_research_workflow_schema,
            normalize_user_public_ids_and_managers,
            ensure_runtime_query_indexes,
            ensure_survey_response_unique_index,
            repair_pvp_timeout_choices,
        )

        ensure_rbac_schema(engine)
        ensure_research_workflow_schema(engine)
        ensure_nickname_unique_index(engine)
        cleanup_duplicate_survey_responses(db)
        ensure_survey_response_unique_index(engine)
        ensure_runtime_query_indexes(engine)
        repair_pvp_timeout_choices(db)
        seed_all(db)
        normalize_user_public_ids_and_managers(db)
    finally:
        db.close()

    from app.services.ops_sampler import start_ops_sampler

    start_ops_sampler()


app.include_router(auth_router)
app.include_router(analytics_router)
app.include_router(survey_router)
app.include_router(games_router)
app.include_router(pvp_router)
app.include_router(leaderboard_router)
app.include_router(site_router)
app.include_router(admin_router)
app.include_router(demo_router)
app.include_router(presence_router)


@app.get("/health")
def health():
    return {"ok": True, "service": "yangmind-api", "version": "v0.4.1"}


@app.get("/")
def root():
    return {
        "message": "YangMind Lab API is running",
        "health": "/health",
    }
