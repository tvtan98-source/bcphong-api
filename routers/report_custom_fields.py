import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/report-custom-fields", tags=["report-custom-fields"])

class ReportCustomFieldCreate(BaseModel):
    reportType: str
    fieldKey: str
    fieldLabel: str
    fieldType: str
    isRequired: Optional[bool] = False
    displayOrder: Optional[int] = 0

@router.get("")
def get_report_custom_fields(user: dict = Depends(verify_token)):
    return read_data('report_custom_fields')

@router.post("")
def create_report_custom_field(req: ReportCustomFieldCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('report_custom_fields')
    
    if any(f.get('reportType') == req.reportType and f.get('fieldKey') == req.fieldKey for f in fields):
        raise HTTPException(status_code=400, detail='Mã trường (Key) đã tồn tại cho loại báo cáo này.')
        
    new_field = {
        'id': str(uuid.uuid4()),
        'reportType': req.reportType,
        'fieldKey': req.fieldKey,
        'fieldLabel': req.fieldLabel,
        'fieldType': req.fieldType,
        'isRequired': req.isRequired,
        'displayOrder': req.displayOrder
    }
    
    fields.append(new_field)
    write_data('report_custom_fields', fields)
    
    return new_field

@router.put("/{id}")
def update_report_custom_field(id: str, req: ReportCustomFieldCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('report_custom_fields')
    index = next((i for i, f in enumerate(fields) if f['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy trường động')
        
    if any(f['id'] != id and f.get('reportType') == req.reportType and f.get('fieldKey') == req.fieldKey for f in fields):
        raise HTTPException(status_code=400, detail='Mã trường (Key) đã tồn tại cho loại báo cáo này.')
        
    fields[index].update({
        'reportType': req.reportType,
        'fieldKey': req.fieldKey,
        'fieldLabel': req.fieldLabel,
        'fieldType': req.fieldType,
        'isRequired': req.isRequired,
        'displayOrder': req.displayOrder
    })
    
    write_data('report_custom_fields', fields)
    return fields[index]

@router.delete("/{id}")
def delete_report_custom_field(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('report_custom_fields')
    index = next((i for i, f in enumerate(fields) if f['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy trường động')
        
    del fields[index]
    write_data('report_custom_fields', fields)
    
    return {"message": "Đã xóa trường động thành công"}
