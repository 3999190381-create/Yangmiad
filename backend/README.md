# YangMind Lab 后端

技术栈：Python + FastAPI + PostgreSQL（仍兼容 SQLite 临时调试）

## 启动

先复制 `.env.example` 为 `.env`，配置数据库地址、密钥和首次初始化管理员密码，再启动 API：

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8003
```

从旧 SQLite 迁数据：见 [`docs/DATABASE_POSTGRES.md`](../docs/DATABASE_POSTGRES.md)。

文档：http://127.0.0.1:8003/docs

### 安全配置

- 开发可用默认密钥；启动时会打印警告。
- **生产**请设置：

```powershell
$env:APP_ENV="production"
$env:SECRET_KEY="你的随机长串至少32字符"
$env:SEED_ADMIN_PASSWORD="首次初始化使用的随机强密码"
```

未设置或仍用默认密钥时，生产环境会**拒绝启动**。

## 管理端新增

| 能力 | 接口 |
|------|------|
| 用户启用/禁用 | `PATCH /api/v1/admin/users/{id}/status` |
| 重置密码 | `POST /api/v1/admin/users/{id}/reset-password` |
| 实验列表/开关/排序 | `/api/v1/admin/experiments...` |
| 场景启用 | `PATCH /api/v1/admin/scenes/{id}` |
| 邀请码 | `/api/v1/admin/invite-codes` |
| 账号事件 | `GET /api/v1/admin/account-events` |
| 导出 CSV | `/api/v1/admin/export/users\|surveys\|rounds.csv` |

管理员：唯一账号 `admin`。首次建库需要 `SEED_ADMIN_PASSWORD`，已有管理员密码不会在启动时被覆盖。
注册不再因 `admin@` 前缀自动成为管理员。
