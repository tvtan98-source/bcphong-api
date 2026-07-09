import logging
import os
import re
import datetime
import zipfile

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, validator

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/settings", tags=["settings"])

# Đường dẫn thư mục backup (tính từ vị trí file settings.py)
_BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_BACKUP_DIR = os.path.join(_BASE_DIR, 'backups')


class SettingsUpdate(BaseModel):
    reportLabels: dict = {}
    hiddenFixedFields: list = []
    renamedFixedFields: dict = {}
    maintenanceMode: bool = False

    @validator('reportLabels')
    def labels_not_empty(cls, v):
        for key, val in v.items():
            if isinstance(val, str) and not val.strip():
                raise ValueError(f"Nhãn '{key}' không được để trống.")
        return v


@router.get("")
def get_settings(user: dict = Depends(verify_token)):
    settings = read_data('settings')
    if not settings or 'reportLabels' not in settings:
        return {
            "reportLabels": {
                "mainAgencyWorks": "I. Công tác chính của cơ quan",
                "mainDepartmentWorks": "II. Công tác chính của các phòng ban",
                "focusWorksThisWeek": "III. Công tác trọng tâm tuần này",
                "digitalTransformationWorks": "IV. Công tác chuyển đổi số",
            },
            "hiddenFixedFields": [],
            "renamedFixedFields": {},
            "maintenanceMode": False,
        }
    settings.setdefault('hiddenFixedFields', [])
    settings.setdefault('renamedFixedFields', {})
    settings.setdefault('maintenanceMode', False)
    return settings


@router.put("")
def update_settings(req: SettingsUpdate, user: dict = Depends(RequireRole(['ADMIN']))):
    settings = read_data('settings')
    if not settings:
        settings = {"reportLabels": {}, "hiddenFixedFields": [], "renamedFixedFields": {}}

    settings['reportLabels'].update(req.reportLabels)
    settings['hiddenFixedFields'] = req.hiddenFixedFields
    settings['renamedFixedFields'] = req.renamedFixedFields
    settings['maintenanceMode'] = req.maintenanceMode

    write_data('settings', settings)
    return settings


@router.post("/backup")
def create_manual_backup(user: dict = Depends(RequireRole(['ADMIN']))):
    """Tạo bản sao lưu thủ công (lưu trên server)."""
    os.makedirs(_BACKUP_DIR, exist_ok=True)

    timestamp = datetime.datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    filename = f"manual_backup_{timestamp}.zip"
    backup_file = os.path.join(_BACKUP_DIR, filename)

    try:
        with zipfile.ZipFile(backup_file, 'w', zipfile.ZIP_DEFLATED) as zf:
            for folder_name in ['database', 'uploads']:
                folder_path = os.path.join(_BASE_DIR, folder_name)
                if os.path.exists(folder_path):
                    for root, dirs, files in os.walk(folder_path):
                        for file in files:
                            file_path = os.path.join(root, file)
                            arcname = os.path.relpath(file_path, _BASE_DIR)
                            zf.write(file_path, arcname)
        return {"detail": "Tạo bản sao lưu thành công", "filename": filename}
    except Exception as e:
        logger.error("[Manual Backup] Error: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Không thể tạo bản sao lưu")


@router.get("/auto-backups")
def list_auto_backups(user: dict = Depends(RequireRole(['ADMIN']))):
    if not os.path.exists(_BACKUP_DIR):
        return []

    files = []
    for f in os.listdir(_BACKUP_DIR):
        if (f.startswith('auto_backup_') or f.startswith('manual_backup_')) and f.endswith('.zip'):
            file_path = os.path.join(_BACKUP_DIR, f)
            stats = os.stat(file_path)
            files.append({
                "name": f,
                "type": "Tự động" if f.startswith('auto_backup_') else "Thủ công",
                "size": stats.st_size,
                "createdAt": datetime.datetime.fromtimestamp(stats.st_mtime).isoformat(),
            })

    files.sort(key=lambda x: x['createdAt'], reverse=True)
    return files


def _resolve_backup_path(filename: str) -> str:
    """Kiểm tra tên file hợp lệ và trả về đường dẫn tuyệt đối trong _BACKUP_DIR."""
    if not re.match(r"^(auto|manual)_backup_[0-9T_-]+\.zip$", filename):
        raise HTTPException(status_code=400, detail="Tên file không hợp lệ")

    file_path = os.path.abspath(os.path.join(_BACKUP_DIR, filename))
    if not file_path.startswith(os.path.abspath(_BACKUP_DIR)):
        raise HTTPException(status_code=400, detail="Đường dẫn không hợp lệ")

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Không tìm thấy file sao lưu")

    return file_path


@router.get("/auto-backups/download/{filename}")
def download_auto_backup(filename: str, user: dict = Depends(RequireRole(['ADMIN']))):
    file_path = _resolve_backup_path(filename)
    return FileResponse(file_path, filename=filename)


@router.delete("/auto-backups/{filename}")
def delete_backup(filename: str, user: dict = Depends(RequireRole(['ADMIN']))):
    file_path = _resolve_backup_path(filename)
    try:
        os.remove(file_path)
        return {"detail": "Đã xóa bản sao lưu thành công"}
    except Exception as e:
        logger.error("[Delete Backup] Error removing %s: %s", file_path, e)
        raise HTTPException(status_code=500, detail="Lỗi khi xóa file sao lưu")
