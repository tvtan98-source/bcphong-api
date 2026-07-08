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

import copy
import concurrent.futures

# In-memory cache
_cache = {}
# Single-thread executor để đảm bảo các file write vào đĩa tuần tự, không dẫm đạp lên nhau
_disk_writer = concurrent.futures.ThreadPoolExecutor(max_workers=1)


def get_file_path(model_name: str) -> str:
    return os.path.join(DATA_DIR, f"{model_name}.json")


def _read_from_disk(model_name: str):
    file_path = get_file_path(model_name)
    if not os.path.exists(file_path):
        return [] if model_name != 'settings' else {"reportLabels": {}}
    with open(file_path, 'r', encoding='utf-8') as f:
        return json.load(f)


def read_data(model_name: str) -> list:
    global _cache
    # Lấy từ cache nếu có (trả về bản sao để tránh bị chỉnh sửa ngoài ý muốn)
    if model_name in _cache:
        return copy.deepcopy(_cache[model_name])
        
    with _write_lock:
        if model_name in _cache:
            return copy.deepcopy(_cache[model_name])
            
        try:
            data = _read_from_disk(model_name)
            _cache[model_name] = data
            return copy.deepcopy(data)
        except Exception as e:
            logger.error("[DB] Error reading data for '%s': %s", model_name, e, exc_info=True)
            return [] if model_name != 'settings' else {"reportLabels": {}}


def _write_to_disk(file_path: str, data):
    try:
        with open(file_path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception as e:
        logger.error("[DB] Error writing to disk: %s", e, exc_info=True)


def write_data(model_name: str, data: list) -> None:
    global _cache
    try:
        file_path = get_file_path(model_name)
        with _write_lock:
            # Cập nhật cache ngay lập tức
            data_copy = copy.deepcopy(data)
            _cache[model_name] = data_copy
            
            # Đẩy việc ghi đĩa vào hàng đợi background (không block event loop)
            _disk_writer.submit(_write_to_disk, file_path, data_copy)
    except Exception as e:
        logger.error("[DB] Error writing data for '%s': %s", model_name, e, exc_info=True)


def append_data(model_name: str, item: dict) -> None:
    global _cache
    try:
        file_path = get_file_path(model_name)
        with _write_lock:
            if model_name not in _cache:
                _cache[model_name] = _read_from_disk(model_name)
            
            # Cập nhật cache
            _cache[model_name].append(copy.deepcopy(item))
            data_copy = copy.deepcopy(_cache[model_name])
            
            # Đẩy việc ghi đĩa vào hàng đợi background
            _disk_writer.submit(_write_to_disk, file_path, data_copy)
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
