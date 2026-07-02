import asyncio
from fastapi import Request
from main import app
from fastapi.testclient import TestClient

client = TestClient(app)

import os
from data.db import read_data, pwd_context
from middlewares.auth import SECRET_KEY
import jwt
from datetime import datetime, timedelta, timezone

users = read_data('users')
admin = next((u for u in users if u['role'] == 'ADMIN'), None)
if admin:
    payload = {
        'id': admin['id'],
        'role': admin['role'],
        'departmentId': admin['departmentId'],
        'fullName': admin['fullName'],
        'exp': datetime.now(timezone.utc) + timedelta(hours=24),
    }
    token = jwt.encode(payload, SECRET_KEY, algorithm="HS256")
    
    # Try the ai_chat_report route
    response = client.post(
        "/api/ai/chat-report",
        json={"message": "Hello AI", "cycleId": "some-id", "deptId": "some-id"},
        cookies={"token": token}
    )
    print("Status code:", response.status_code)
    try:
        print("Response JSON:", response.json())
    except:
        print("Failed to print json")
else:
    print("No admin user found")
