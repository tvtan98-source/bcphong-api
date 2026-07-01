import json
import logging
import os
import threading

from dotenv import load_dotenv
from passlib.context import CryptContext

logger = logging.getLogger(__name__)

load_dotenv()

DATA_DIR = os.path.join(os.path.dirname(__file__), '../database')

# Password hashing context
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Global lock để tránh race condition khi nhiều request đồng thời write
_write_lock = threading.Lock()


def get_file_path(model_name: str) -> str:
    return os.path.join(DATA_DIR, f"{model_name}.json")


def read_data(model_name: str) -> list:
    try:
        file_path = get_file_path(model_name)
        if not os.path.exists(file_path):
            return []
        with open(file_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        logger.error("[DB] Error reading data for '%s': %s", model_name, e, exc_info=True)
        return []


def write_data(model_name: str, data: list) -> None:
    try:
        file_path = get_file_path(model_name)
        with _write_lock:
            with open(file_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception as e:
        logger.error("[DB] Error writing data for '%s': %s", model_name, e, exc_info=True)


def append_data(model_name: str, item: dict) -> None:
    with _write_lock:
        data = read_data(model_name)
        data.append(item)
        file_path = get_file_path(model_name)
        try:
            with open(file_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.error("[DB] Error appending data for '%s': %s", model_name, e, exc_info=True)


def init_db() -> None:
    models = [
        'users', 'departments', 'reports', 'audit_logs', 'cycles',
        'tasks', 'custom_fields', 'settings', 'directors', 'documents',
        'report_custom_fields', 'task_categories',
    ]

    if not os.path.exists(DATA_DIR):
        os.makedirs(DATA_DIR)

    for model in models:
        file_path = get_file_path(model)
        if not os.path.exists(file_path):
            if model == 'settings':
                with open(file_path, 'w', encoding='utf-8') as f:
                    json.dump({"reportLabels": {}}, f, ensure_ascii=False, indent=2)
            else:
                with open(file_path, 'w', encoding='utf-8') as f:
                    json.dump([], f, ensure_ascii=False, indent=2)

    # Seed Admin user nếu chưa có – mật khẩu đọc từ env để tránh hardcode
    users = read_data('users')
    if len(users) == 0:
        raw_password = os.environ.get('ADMIN_DEFAULT_PASSWORD', 'ChangeMe@2024!')
        default_password = pwd_context.hash(raw_password)
        users.append({
            'id': 'admin-uuid',
            'username': 'admin',
            'password': default_password,
            'fullName': 'Quản trị viên hệ thống',
            'role': 'ADMIN',
            'departmentId': None,
        })
        write_data('users', users)
        logger.warning("[DB] Admin user seeded. Vui lòng đổi mật khẩu ngay sau khi đăng nhập lần đầu.")
