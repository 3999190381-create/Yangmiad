# 数据库：SQLite → PostgreSQL

目标：本地与线上都用 Postgres；把现有 `backend/yangmind.db` 迁过去。

## 准备 PostgreSQL

准备一个可访问的 PostgreSQL 数据库，并创建独立数据库和低权限应用账号。不要使用默认密码，也不要将数据库端口直接暴露到公网。

### 1. 安装驱动并迁移

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:DATABASE_URL="postgresql+psycopg://应用账号:密码@数据库地址:5432/yangmind"
python scripts/migrate_sqlite_to_postgres.py --postgres $env:DATABASE_URL
```

脚本会：

1. 在 Postgres 建表  
2. 清空目标表（默认 `--wipe`）  
3. 按外键顺序拷贝 SQLite 数据（保留原 id）  
4. 重置自增序列  

### 2. 切后端到 Postgres

`backend/.env` 已示例为 Postgres URL。确认包含：

```env
DATABASE_URL=postgresql+psycopg://应用账号:密码@数据库地址:5432/yangmind
```

重启 uvicorn：

```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 8003
```

用原账号登录验证。已有管理员密码不会在启动时被覆盖。

旧文件 `yangmind.db` 可保留作备份，不再作为运行库。

---

## 上线（Render 等）

推荐用仓库根目录的 [`render.yaml`](../render.yaml) Blueprint 一键创建 **Web + Postgres**。  
逐步说明见 [`DEPLOY_PUBLIC_API.md`](./DEPLOY_PUBLIC_API.md)。

手动时，Web Service 环境变量至少包含：

| Key | Value |
|-----|--------|
| `DATABASE_URL` | 平台给的连接串（`postgres://` 也可，后端会自动改成 `postgresql+psycopg://`） |
| `SECRET_KEY` | 随机长串 |
| `APP_ENV` | `production` |
| `CORS_ORIGINS` | 你的 Pages 域名 |
| `SEED_ADMIN_PASSWORD` | 管理员密码 |

若线上要带本地数据：在能访问该库的机器上跑：

```powershell
$env:DATABASE_URL="平台给你的URL"
python scripts/migrate_sqlite_to_postgres.py --sqlite ./yangmind.db --postgres $env:DATABASE_URL
```

免费实例休眠或磁盘策略因平台而异；正式环境务必用托管 Postgres，不要再用 SQLite 文件。

---

## 回退到 SQLite（仅调试）

```env
DATABASE_URL=sqlite:///./yangmind.db
```

重启后端即可。生产不要这样用。
