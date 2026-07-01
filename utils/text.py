"""
utils/text.py
~~~~~~~~~~~~~
Các hàm tiện ích xử lý chuỗi văn bản.
"""
import unicodedata


def remove_accents(input_str: str) -> str:
    """Loại bỏ dấu tiếng Việt, chuẩn hoá về ASCII."""
    nfkd_form = unicodedata.normalize('NFKD', input_str)
    return (
        "".join(c for c in nfkd_form if not unicodedata.combining(c))
        .replace('đ', 'd')
        .replace('Đ', 'D')
    )
