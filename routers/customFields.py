import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/custom-fields", tags=["custom-fields"])

class CustomFieldCreate(BaseModel):
    taskType: int
    fieldName: str
    fieldLabel: str
    fieldType: str
    isRequired: Optional[bool] = False

@router.get("/")
def get_custom_fields(user: dict = Depends(verify_token)):
    return read_data('custom_fields')

@router.post("/")
def create_custom_field(req: CustomFieldCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('custom_fields')
    
    if any(f.get('taskType') == req.taskType and f.get('fieldName') == req.fieldName for f in fields):
        raise HTTPException(status_code=400, detail='Tên định danh (fieldName) đã tồn tại cho loại nhiệm vụ này')
        
    new_field = {
        'id': str(uuid.uuid4()),
        'taskType': req.taskType,
        'fieldName': req.fieldName,
        'fieldLabel': req.fieldLabel,
        'fieldType': req.fieldType,
        'isRequired': req.isRequired,
        'createdAt': datetime.now(timezone.utc).isoformat()
    }
    
    fields.append(new_field)
    write_data('custom_fields', fields)
    
    return new_field

@router.delete("/{id}")
def delete_custom_field(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('custom_fields')
    index = next((i for i, f in enumerate(fields) if f['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy cấu hình')
        
    del fields[index]
    write_data('custom_fields', fields)
    
    return {"message": "Đã xóa trường dữ liệu thành công"}
