"""
utils/validators.py
Các hàm validation dùng chung trong toàn bộ ứng dụng.
"""


def validate_password_strength(v: str) -> str:
    """
    Kiểm tra độ mạnh mật khẩu:
    - Ít nhất 8 ký tự
    - Chứa ít nhất 1 chữ số HOẶC 1 chữ hoa

    Sử dụng như Pydantic validator:
        @validator('password')
        def password_strength(cls, v):
            return validate_password_strength(v)
    """
    if len(v) < 8:
        raise ValueError('Mật khẩu phải có ít nhất 8 ký tự.')
    if not any(c.isdigit() or c.isupper() for c in v):
        raise ValueError('Mật khẩu phải chứa ít nhất 1 chữ số hoặc 1 chữ hoa.')
    return v
