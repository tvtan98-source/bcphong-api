import logging
import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, validator
from slowapi import Limiter
from slowapi.util import get_remote_address

from data.db import read_data, write_data, pwd_context
from middlewares.auth import SECRET_KEY, verify_token
from utils.audit import log_system_change

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_TOKEN_EXPIRE_HOURS = int(os.environ.get("TOKEN_EXPIRE_HOURS", 24))
# Đọc cấu hình cookie secure từ env — bật khi deploy HTTPS
_COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"

# Rate limiter riêng cho auth (10 lần/2 phút/IP)
_limiter = Limiter(key_func=get_remote_address)


def _validate_password_strength(v: str) -> str:
    """Mật khẩu phải có ít nhất 8 ký tự và chứa ít nhất 1 chữ số hoặc 1 chữ hoa."""
    if len(v) < 8:
        raise ValueError('Mật khẩu phải có ít nhất 8 ký tự.')
    if not any(c.isdigit() or c.isupper() for c in v):
        raise ValueError('Mật khẩu phải chứa ít nhất 1 chữ số hoặc 1 chữ hoa.')
    return v


class LoginRequest(BaseModel):
    username: str
    password: str

    @validator('username', 'password')
    def not_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError('Trường này không được để trống.')
        return v.strip()


class ChangePasswordRequest(BaseModel):
    oldPassword: str
    newPassword: str

    @validator('newPassword')
    def password_strength(cls, v: str) -> str:
        return _validate_password_strength(v)


@router.post("/login")
@_limiter.limit("10/2minute")
def login(request: Request, req: LoginRequest, response: Response):
    """
    Đăng nhập. Giới hạn 10 lần thất bại mỗi 2 phút/IP để ngăn brute-force.
    Cookie JWT được set HttpOnly + SameSite=Strict (+ Secure khi HTTPS).
    """
    users = read_data('users')
    user = next((u for u in users if u['username'] == req.username), None)

    # Trả cùng một thông báo lỗi cho cả sai username lẫn sai password (tránh user enumeration)
    invalid_credentials_error = HTTPException(
        status_code=401,
        detail='Tên đăng nhập hoặc mật khẩu không đúng.',
    )

    if not user:
        raise invalid_credentials_error

    if not pwd_context.verify(req.password, user['password']):
        logger.warning("[AUTH] Login failed for username: %s from IP: %s", req.username, get_remote_address(request))
        raise invalid_credentials_error

    settings = read_data('settings')
    if settings and settings.get('maintenanceMode', False) and user['role'] != 'ADMIN':
        raise HTTPException(status_code=503, detail="MAINTENANCE_MODE")


    payload = {
        'id': user['id'],
        'role': user['role'],
        'departmentId': user['departmentId'],
        'fullName': user['fullName'],
        'exp': datetime.now(timezone.utc) + timedelta(hours=_TOKEN_EXPIRE_HOURS),
    }
    token = jwt.encode(payload, SECRET_KEY, algorithm="HS256")

    response.set_cookie(
        key="token",
        value=token,
        httponly=True,
        secure=_COOKIE_SECURE,
        samesite='Strict',
        max_age=_TOKEN_EXPIRE_HOURS * 3600,
    )

    log_system_change(user['id'], 'LOGIN', f"Người dùng '{user['username']}' đăng nhập vào hệ thống")
    logger.info("[AUTH] Login success for username: %s", req.username)

    # Không trả token trong response body để ngăn XSS đánh cắp qua localStorage.
    # Token được gửi qua httponly cookie ở trên.
    return {
        "message": "Đăng nhập thành công",
        "user": {
            "id": user['id'],
            "username": user['username'],
            "role": user['role'],
            "fullName": user['fullName'],
            "departmentId": user['departmentId'],
        },
    }


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key="token")
    return {"message": "Đăng xuất thành công"}


@router.get("/me")
def get_me(user: dict = Depends(verify_token)):
    return {"user": user}


@router.post("/change-password")
def change_password(req: ChangePasswordRequest, user: dict = Depends(verify_token)):
    users = read_data('users')
    index = next((i for i, u in enumerate(users) if u['id'] == user['id']), -1)

    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy người dùng.')

    if not pwd_context.verify(req.oldPassword, users[index]['password']):
        raise HTTPException(status_code=400, detail='Mật khẩu hiện tại không chính xác.')

    users[index]['password'] = pwd_context.hash(req.newPassword)
    write_data('users', users)

    log_system_change(user['id'], 'CHANGE_PASSWORD', f"Người dùng '{user.get('username', user['id'])}' đổi mật khẩu")
    return {"message": "Đổi mật khẩu thành công."}
