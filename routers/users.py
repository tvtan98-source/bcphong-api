import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, validator

from data.db import read_data, write_data, pwd_context
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/users", tags=["users"])

VALID_ROLES = {'ADMIN', 'LEADER', 'USER'}
_SAFE_USER_FIELDS = ('id', 'username', 'fullName', 'role', 'departmentId')


def _safe_user(user: dict) -> dict:
    """Trả về thông tin user không kèm password."""
    return {k: user.get(k) for k in _SAFE_USER_FIELDS}


class UserCreate(BaseModel):
    username: str
    password: str
    fullName: str
    role: str
    departmentId: Optional[str] = None

    @validator('username')
    def username_not_empty(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError('Tên đăng nhập không được để trống.')
        return v

    @validator('password')
    def password_min_length(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError('Mật khẩu phải có ít nhất 8 ký tự.')
        if not any(c.isdigit() or c.isupper() for c in v):
            raise ValueError('Mật khẩu phải chứa ít nhất 1 chữ số hoặc 1 chữ hoa.')
        return v

    @validator('role')
    def role_valid(cls, v: str) -> str:
        if v not in VALID_ROLES:
            raise ValueError(f'Role không hợp lệ. Cho phép: {", ".join(VALID_ROLES)}.')
        return v


class UserUpdate(BaseModel):
    fullName: str
    role: str
    departmentId: Optional[str] = None
    password: Optional[str] = None

    @validator('role')
    def role_valid(cls, v: str) -> str:
        if v not in VALID_ROLES:
            raise ValueError(f'Role không hợp lệ. Cho phép: {", ".join(VALID_ROLES)}.')
        return v

    @validator('password')
    def password_min_length(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            if len(v) < 8:
                raise ValueError('Mật khẩu phải có ít nhất 8 ký tự.')
            if not any(c.isdigit() or c.isupper() for c in v):
                raise ValueError('Mật khẩu phải chứa ít nhất 1 chữ số hoặc 1 chữ hoa.')
        return v


class UserPasswordUpdate(BaseModel):
    newPassword: str

    @validator('newPassword')
    def password_min_length(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError('Mật khẩu phải có ít nhất 8 ký tự.')
        if not any(c.isdigit() or c.isupper() for c in v):
            raise ValueError('Mật khẩu phải chứa ít nhất 1 chữ số hoặc 1 chữ hoa.')
        return v


@router.get("/")
def get_users(user: dict = Depends(RequireRole(['ADMIN']))):
    users = read_data('users')
    return [_safe_user(u) for u in users]


@router.post("/")
def create_user(req: UserCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    users = read_data('users')

    if any(u['username'].lower() == req.username.lower() for u in users):
        raise HTTPException(status_code=400, detail='Tên đăng nhập đã tồn tại.')

    new_user = {
        'id': str(uuid.uuid4()),
        'username': req.username,
        'password': pwd_context.hash(req.password),
        'fullName': req.fullName,
        'role': req.role,
        'departmentId': req.departmentId,
    }
    users.append(new_user)
    write_data('users', users)

    return _safe_user(new_user)


@router.put("/{id}")
def update_user(id: str, req: UserUpdate, current_user: dict = Depends(RequireRole(['ADMIN']))):
    users = read_data('users')
    index = next((i for i, u in enumerate(users) if u['id'] == id), -1)

    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy người dùng.')

    target = users[index]

    # Không cho phép ADMIN tự hạ quyền chính mình
    if target['id'] == current_user['id'] and req.role != 'ADMIN':
        raise HTTPException(status_code=400, detail='Không thể tự hạ quyền Quản trị viên của chính mình.')

    # Bảo vệ admin duy nhất
    admin_count = sum(1 for u in users if u['role'] == 'ADMIN')
    if target['role'] == 'ADMIN' and req.role != 'ADMIN' and admin_count == 1:
        raise HTTPException(status_code=400, detail='Không thể hạ quyền Quản trị viên duy nhất của hệ thống.')

    users[index]['fullName'] = req.fullName
    users[index]['role'] = req.role
    users[index]['departmentId'] = None if req.role == 'ADMIN' else req.departmentId

    if req.password:
        users[index]['password'] = pwd_context.hash(req.password)

    write_data('users', users)
    return _safe_user(users[index])


@router.put("/{id}/password")
def update_user_password(id: str, req: UserPasswordUpdate, user: dict = Depends(RequireRole(['ADMIN']))):
    users = read_data('users')
    index = next((i for i, u in enumerate(users) if u['id'] == id), -1)

    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy người dùng.')

    users[index]['password'] = pwd_context.hash(req.newPassword)
    write_data('users', users)

    return {"message": "Đã cập nhật mật khẩu."}


@router.delete("/{id}")
def delete_user(id: str, current_user: dict = Depends(RequireRole(['ADMIN']))):
    users = read_data('users')
    target = next((u for u in users if u['id'] == id), None)

    if not target:
        raise HTTPException(status_code=404, detail='Không tìm thấy người dùng.')

    # Không tự xóa chính mình
    if target['id'] == current_user['id']:
        raise HTTPException(status_code=400, detail='Không thể xóa tài khoản đang đăng nhập.')

    if target['role'] == 'ADMIN' and sum(1 for u in users if u['role'] == 'ADMIN') == 1:
        raise HTTPException(status_code=400, detail='Không thể xóa Quản trị viên duy nhất của hệ thống.')

    write_data('users', [u for u in users if u['id'] != id])
    return {"message": "Đã xóa người dùng"}
