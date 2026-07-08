import logging
import os

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
import jwt

from data.db import init_db, read_data
from services.backup_service import init_backup_cron
from middlewares.auth import SECRET_KEY, VALID_ALGORITHMS
from routers import (
    auth, users, departments, reports, cycles, dashboard,
    tasks, customFields, task_categories, report_custom_fields,
    settings, directors, ai, documents, audit_logs,
)

load_dotenv()

# ─── Logging ──────────────────────────────────────────────────────────────────
_ENV = os.environ.get("ENVIRONMENT", "development")
_LOG_LEVEL = logging.WARNING if _ENV == "production" else logging.INFO

logging.basicConfig(
    level=_LOG_LEVEL,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ─── Rate Limiter (dùng cho login brute-force protection) ─────────────────────
limiter = Limiter(key_func=get_remote_address, default_limits=[])

# ─── FastAPI App ──────────────────────────────────────────────────────────────
_docs_url = None if _ENV == "production" else "/docs"
_redoc_url = None if _ENV == "production" else "/redoc"

app = FastAPI(
    title="BCPHONG API",
    version="1.0.0",
    docs_url=_docs_url,
    redoc_url=_redoc_url,
)

# Gắn limiter vào app state để routers có thể dùng
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ─── Khởi tạo ─────────────────────────────────────────────────────────────────
init_db()
init_backup_cron()


# ─── Security Headers Middleware ───────────────────────────────────────────────
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://npmcdn.com; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; "
        "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; "
        "img-src 'self' data: blob: https://f1.hcm.edu.vn https://via.placeholder.com; "
        "connect-src 'self'; "
        "frame-src * 'self' blob: data: https: http:; "
        "object-src 'self' blob: data:; "
        "frame-ancestors 'self';"
    )
    # HSTS chỉ bật trong production (HTTPS) để tránh vỡ local HTTP dev
    if _ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response

@app.middleware("http")
async def maintenance_middleware(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        settings = read_data('settings')
        if settings and settings.get('maintenanceMode', False):
            allowed_paths = ["/api/auth/login", "/api/settings", "/api/status"]
            if request.url.path not in allowed_paths:
                token = request.cookies.get('token')
                if not token:
                    auth_header = request.headers.get('Authorization')
                    if auth_header and auth_header.startswith('Bearer '):
                        token = auth_header.split(' ', 1)[1]
                is_admin = False
                if token:
                    try:
                        decoded = jwt.decode(token, SECRET_KEY, algorithms=VALID_ALGORITHMS)
                        if decoded.get('role') == 'ADMIN':
                            is_admin = True
                    except:
                        pass
                if not is_admin:
                    return JSONResponse(status_code=503, content={"detail": "MAINTENANCE_MODE"})
    return await call_next(request)

# ─── CORS ─────────────────────────────────────────────────────────────────────
_raw_origins = os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000")
allowed_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)


# ─── Routes ───────────────────────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(departments.router)
app.include_router(reports.router)
app.include_router(cycles.router)
app.include_router(dashboard.router)
app.include_router(tasks.router)
app.include_router(customFields.router)
app.include_router(task_categories.router)
app.include_router(report_custom_fields.router)
app.include_router(settings.router)
app.include_router(directors.router)
app.include_router(ai.router)
app.include_router(documents.router)
app.include_router(audit_logs.router)


@app.get("/api/status")
def get_system_status():
    settings = read_data('settings')
    is_maintenance = settings.get('maintenanceMode', False) if settings else False
    return {"maintenanceMode": is_maintenance}

# ─── SPA Fallback (404 handler) ───────────────────────────────────────────────
@app.exception_handler(404)
async def custom_404_handler(request: Request, exc: Exception):
    if request.url.path.startswith("/api/"):
        return JSONResponse(status_code=404, content={"detail": "Not Found"})

    public_dir = os.path.join(os.path.dirname(__file__), 'public')
    file_path = os.path.join(public_dir, request.url.path.strip("/"))

    # Ngăn path traversal: đảm bảo file_path nằm trong public_dir
    if os.path.isfile(file_path) and os.path.abspath(file_path).startswith(os.path.abspath(public_dir)):
        return FileResponse(file_path)

    return FileResponse(os.path.join(public_dir, 'index.html'))


# ─── Entry point ──────────────────────────────────────────────────────────────
if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=3000, reload=(_ENV != "production"))
