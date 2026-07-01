from fastapi import APIRouter, Depends, HTTPException, Query
from data.db import read_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/audit-logs", tags=["audit-logs"])

@router.get("/")
def get_audit_logs(
    user: dict = Depends(RequireRole(['ADMIN'])),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    action: str = None,
    userId: str = None
):
    try:
        logs = read_data('audit_logs')
        users = read_data('users')
        
        # Sort logs by timestamp descending
        logs.sort(key=lambda x: x.get('timestamp', ''), reverse=True)
        
        if action:
            logs = [log for log in logs if log.get('action') == action]
        if userId:
            logs = [log for log in logs if log.get('userId') == userId]
            
        # Add user info to logs
        users_dict = {u['id']: u for u in users}
        for log in logs:
            u = users_dict.get(log.get('userId'))
            if u:
                log['userFullName'] = u.get('fullName')
                log['username'] = u.get('username')
            else:
                log['userFullName'] = 'Unknown'
                log['username'] = 'unknown'

        total = len(logs)
        start = (page - 1) * limit
        end = start + limit
        paginated_logs = logs[start:end]

        return {
            "total": total,
            "page": page,
            "limit": limit,
            "data": paginated_logs
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail="Internal server error")
