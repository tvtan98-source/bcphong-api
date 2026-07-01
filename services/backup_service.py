"""
services/backup_service.py
~~~~~~~~~~~~~~~~~~~~~~~~~~~
Dịch vụ sao lưu dữ liệu tự động theo lịch (APScheduler).
"""
import logging
import os
import zipfile
import datetime

from apscheduler.schedulers.background import BackgroundScheduler

logger = logging.getLogger(__name__)


def perform_backup() -> None:
    """Tạo file zip sao lưu thư mục database/ và uploads/."""
    base_dir = os.path.dirname(os.path.dirname(__file__))
    backup_dir = os.path.join(base_dir, 'backups')
    os.makedirs(backup_dir, exist_ok=True)

    timestamp = datetime.datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    backup_file = os.path.join(backup_dir, f"auto_backup_{timestamp}.zip")

    try:
        with zipfile.ZipFile(backup_file, 'w', zipfile.ZIP_DEFLATED) as zf:
            # Chỉ backup dữ liệu người dùng – không backup source code
            for folder_name in ['database', 'uploads']:
                folder_path = os.path.join(base_dir, folder_name)
                if os.path.exists(folder_path):
                    for root, _dirs, files in os.walk(folder_path):
                        for file in files:
                            file_path = os.path.join(root, file)
                            arcname = os.path.relpath(file_path, base_dir)
                            zf.write(file_path, arcname)

        logger.info("[Auto Backup] Backup created successfully: %s", backup_file)
        cleanup_old_backups()
    except Exception as e:
        logger.error("[Auto Backup] Error during backup process: %s", e, exc_info=True)


def cleanup_old_backups(max_backups: int = 5) -> None:
    """Giữ lại tối đa `max_backups` file backup gần nhất, xoá các file cũ hơn."""
    base_dir = os.path.dirname(os.path.dirname(__file__))
    backup_dir = os.path.join(base_dir, 'backups')
    if not os.path.exists(backup_dir):
        return

    files = [
        {"path": os.path.join(backup_dir, f), "time": os.stat(os.path.join(backup_dir, f)).st_mtime}
        for f in os.listdir(backup_dir)
        if f.startswith('auto_backup_') and f.endswith('.zip')
    ]
    files.sort(key=lambda x: x['time'], reverse=True)

    for file in files[max_backups:]:
        try:
            os.remove(file['path'])
            logger.info("[Auto Backup] Removed old backup file: %s", file['path'])
        except Exception as e:
            logger.warning("[Auto Backup] Error removing %s: %s", file['path'], e)


def init_backup_cron() -> None:
    """Khởi động lịch sao lưu tự động mỗi Chủ nhật lúc 02:00 sáng."""
    scheduler = BackgroundScheduler()
    scheduler.add_job(perform_backup, 'cron', day_of_week='sun', hour=2, minute=0)
    scheduler.start()
    logger.info("[Auto Backup] Automated weekly backup scheduled for Sunday at 02:00 AM")
