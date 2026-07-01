import logging
import time
from datetime import datetime, timezone, timedelta

from data.db import read_data, write_data

logger = logging.getLogger(__name__)

def log_system_change(user_id: str, action: str, description: str):
    """
    Ghi lại lịch sử thay đổi cập nhật vào hệ thống (audit_logs).
    Chỉ giữ lại dữ liệu của 30 ngày (1 tháng) gần nhất.
    """
    try:
        logs = read_data('audit_logs')
        now = datetime.now(timezone.utc)
        thirty_days_ago = now - timedelta(days=30)
        
        logs.append({
            'id': str(int(time.time() * 1000)),
            'userId': user_id,
            'action': action,
            'description': description,
            'timestamp': now.isoformat()
        })
        
        recent_logs = []
        for log in logs:
            try:
                # Replace Z with +00:00 for older Python version compatibility if needed
                ts_str = log['timestamp'].replace('Z', '+00:00')
                log_time = datetime.fromisoformat(ts_str)
                if log_time >= thirty_days_ago:
                    recent_logs.append(log)
            except Exception:
                # Fallback: check timestamp using id
                try:
                    if int(log['id']) >= int(thirty_days_ago.timestamp() * 1000):
                        recent_logs.append(log)
                except Exception:
                    pass

        write_data('audit_logs', recent_logs)
    except Exception as e:
        logger.error("[AUDIT] Error logging system change: %s", e, exc_info=True)
