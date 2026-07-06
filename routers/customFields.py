import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/custom-fields", tags=["custom-fields"])

class CustomFieldCreate(BaseModel):
    taskType: str
    fieldName: str
    fieldLabel: str
    fieldType: str
    fieldCategory: str
    isRequired: Optional[bool] = False
    isSystem: Optional[bool] = False
    isHidden: Optional[bool] = False

SYSTEM_CUSTOM_FIELDS = [
    # Base Fixed Fields
    {"taskType": "ALL", "fieldName": "thang_thuc_hien", "fieldLabel": "Tháng thực hiện", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "ALL", "fieldName": "phong_chu_tri_id", "fieldLabel": "Phòng chủ trì", "fieldType": "select", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "ALL", "fieldName": "phong_phoi_hop_ids", "fieldLabel": "Phòng phối hợp", "fieldType": "select", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "ALL", "fieldName": "tien_do_thuc_hien", "fieldLabel": "Tiến độ thực hiện", "fieldType": "select", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    # Category 1: UBND
    {"taskType": "1", "fieldName": "so_phat_hanh", "fieldLabel": "Số phát hành UBND", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "1", "fieldName": "ngay_ban_hanh", "fieldLabel": "Ngày ban hành", "fieldType": "date", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "1", "fieldName": "trich_yeu", "fieldLabel": "Trích yếu", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "1", "fieldName": "noi_dung_chi_dao", "fieldLabel": "Nội dung chỉ đạo", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "nguoi_chi_dao", "fieldLabel": "Người chỉ đạo", "fieldType": "select", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "nguoi_theo_doi", "fieldLabel": "Người theo dõi", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "thoi_han_hoan_thanh", "fieldLabel": "Thời hạn hoàn thành", "fieldType": "date", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "ngay_xac_nhan_hoan_thanh", "fieldLabel": "Ngày xác nhận hoàn thành", "fieldType": "date", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "so_van_ban_so_phat_hanh", "fieldLabel": "Số VB Sở ban hành", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "1", "fieldName": "ly_do_qua_han", "fieldLabel": "Lý do quá hạn", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    # Category 2: Lãnh đạo Sở
    {"taskType": "2", "fieldName": "noi_dung", "fieldLabel": "Nội dung", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "2", "fieldName": "nguoi_chi_dao", "fieldLabel": "Người chỉ đạo", "fieldType": "select", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "2", "fieldName": "ket_qua_thuc_hien", "fieldLabel": "Kết quả thực hiện", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "2", "fieldName": "kho_khan_kien_nghi", "fieldLabel": "Khó khăn / Kiến nghị", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    # Category 3: Giao ban
    {"taskType": "3", "fieldName": "thong_bao_ket_luan", "fieldLabel": "Thông báo Kết luận", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "3", "fieldName": "noi_dung", "fieldLabel": "Nội dung thực hiện", "fieldType": "text", "fieldCategory": "task_info", "isRequired": True, "isSystem": True},
    {"taskType": "3", "fieldName": "nguoi_chi_dao", "fieldLabel": "Người chỉ đạo", "fieldType": "select", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "3", "fieldName": "thoi_han_yeu_cau", "fieldLabel": "Thời hạn yêu cầu", "fieldType": "date", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
    {"taskType": "3", "fieldName": "so_van_ban_da_tham_muu", "fieldLabel": "Số văn bản đã tham mưu", "fieldType": "text", "fieldCategory": "task_info", "isRequired": False, "isSystem": True},
]

def _ensure_system_fields(fields: list) -> bool:
    if len(fields) > 0:
        return False
        
    for sf in SYSTEM_CUSTOM_FIELDS:
        sf['id'] = str(uuid.uuid4())
        sf['createdAt'] = datetime.now(timezone.utc).isoformat()
        fields.append(sf.copy())
    return True

@router.get("/")
def get_custom_fields(
    taskType: Optional[str] = None,
    fieldType: Optional[str] = None,
    search: Optional[str] = None,
    user: dict = Depends(verify_token)
):
    fields = read_data('custom_fields')
    if _ensure_system_fields(fields):
        write_data('custom_fields', fields)
        
    if taskType:
        fields = [f for f in fields if str(f.get('taskType')) == str(taskType)]
    if fieldType:
        fields = [f for f in fields if f.get('fieldType') == fieldType]
    if search:
        s = search.lower()
        fields = [f for f in fields if s in str(f.get('fieldName', '')).lower() or s in str(f.get('fieldLabel', '')).lower()]

    # Trả về cả các field isHidden (Frontend sẽ tự ẩn trong form, nhưng có thể hiển thị trong trang quản lý nếu cần)
    return fields

@router.post("/")
def create_custom_field(req: CustomFieldCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('custom_fields')
    if _ensure_system_fields(fields):
        write_data('custom_fields', fields)
        
    if any(f.get('taskType') == req.taskType and f.get('fieldName') == req.fieldName for f in fields):
        raise HTTPException(status_code=400, detail='Tên định danh (fieldName) đã tồn tại cho loại nhiệm vụ này')
        
    new_field = {
        'id': str(uuid.uuid4()),
        'taskType': req.taskType,
        'fieldName': req.fieldName,
        'fieldLabel': req.fieldLabel,
        'fieldType': req.fieldType,
        'fieldCategory': req.fieldCategory,
        'isRequired': req.isRequired,
        'isSystem': False,
        'isHidden': False,
        'createdAt': datetime.now(timezone.utc).isoformat()
    }
    
    fields.append(new_field)
    write_data('custom_fields', fields)
    
    return new_field

@router.put("/{id}")
def update_custom_field(id: str, req: CustomFieldCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('custom_fields')
    if _ensure_system_fields(fields):
        write_data('custom_fields', fields)

    index = next((i for i, f in enumerate(fields) if f['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy cấu hình')
        
    target_field = fields[index]

    # Kiểm tra trùng tên fieldName
    if any(f.get('taskType') == req.taskType and f.get('fieldName') == req.fieldName and f['id'] != id for f in fields):
        raise HTTPException(status_code=400, detail='Tên định danh (fieldName) đã tồn tại cho loại nhiệm vụ này')
        
    target_field['taskType'] = req.taskType
    target_field['fieldName'] = req.fieldName
        
    target_field['fieldLabel'] = req.fieldLabel
    target_field['fieldType'] = req.fieldType
    target_field['fieldCategory'] = req.fieldCategory
    target_field['isRequired'] = req.isRequired
    
    if req.isHidden is not None:
        target_field['isHidden'] = req.isHidden
    
    write_data('custom_fields', fields)
    return target_field

@router.delete("/{id}")
def delete_custom_field(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    fields = read_data('custom_fields')
    index = next((i for i, f in enumerate(fields) if f['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy cấu hình')
        
    target_field = fields[index]
    del fields[index]
        
    write_data('custom_fields', fields)
    return {"message": "Đã xóa trường dữ liệu thành công"}
