from datetime import datetime, timezone
import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/departments", tags=["departments"])

class DepartmentCreate(BaseModel):
    name: str
    code: str

@router.get("/")
def get_departments(user: dict = Depends(verify_token)):
    return read_data('departments')

@router.post("/")
def create_department(dept: DepartmentCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    departments = read_data('departments')
    new_dept = {
        'id': str(uuid.uuid4()),
        'name': dept.name,
        'code': dept.code,
        'createdAt': datetime.now(timezone.utc).isoformat()
    }
    departments.append(new_dept)
    write_data('departments', departments)
    return new_dept

@router.put("/{id}")
def update_department(id: str, dept: DepartmentCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    departments = read_data('departments')
    index = next((i for i, d in enumerate(departments) if d['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy phòng ban.')
        
    departments[index].update({
        'name': dept.name,
        'code': dept.code,
        'updatedAt': datetime.now(timezone.utc).isoformat()
    })
    write_data('departments', departments)
    return departments[index]

@router.delete("/{id}")
def delete_department(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    departments = read_data('departments')
    filtered = [d for d in departments if d['id'] != id]
    write_data('departments', filtered)
    return {"message": "Đã xóa phòng ban"}
