import os
import secrets
from typing import List

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPBearer

# Đọc SECRET_KEY từ biến môi trường. Nếu không có, sinh ngẫu nhiên (tokens sẽ mất hiệu lực khi restart).
SECRET_KEY = os.environ.get('JWT_SECRET')
if not SECRET_KEY:
    SECRET_KEY = secrets.token_hex(32)
    print(
        "[AUTH] WARNING: JWT_SECRET không được cấu hình. "
        "Đã sinh khóa ngẫu nhiên – token sẽ bị vô hiệu khi server restart."
    )

security = HTTPBearer(auto_error=False)

VALID_ALGORITHMS = ["HS256"]


def verify_token(request: Request) -> dict:
    """
    Xác thực JWT token từ cookie httponly hoặc Authorization header.
    Không hỗ trợ token qua query string (để tránh lộ token vào logs).
    """
    token: str | None = None

    # Ưu tiên 1: Cookie httponly (an toàn nhất)
    token = request.cookies.get('token')

    # Ưu tiên 2: Authorization header (Bearer token)
    if not token:
        auth_header = request.headers.get('Authorization')
        if auth_header and auth_header.startswith('Bearer '):
            token = auth_header.split(' ', 1)[1]

    if not token:
        raise HTTPException(status_code=401, detail='Không tìm thấy token xác thực.')

    try:
        decoded: dict = jwt.decode(token, SECRET_KEY, algorithms=VALID_ALGORITHMS)
        return decoded
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail='Token đã hết hạn. Vui lòng đăng nhập lại.')
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail='Token không hợp lệ.')


class RequireRole:
    """Dependency kiểm tra role của người dùng đã xác thực."""

    def __init__(self, roles: List[str]) -> None:
        self.roles = roles

    def __call__(self, user: dict = Depends(verify_token)) -> dict:
        if not user or user.get('role') not in self.roles:
            raise HTTPException(
                status_code=403,
                detail='Bạn không có quyền thực hiện hành động này.',
            )
        return user
