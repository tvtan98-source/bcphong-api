import logging
import os
import json
import re
import uuid
from datetime import datetime, timezone
from io import BytesIO
from typing import Optional, List, Any

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Request
from fastapi.responses import StreamingResponse
from openpyxl import Workbook, load_workbook
from pydantic import BaseModel

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/tasks", tags=["tasks"])

# Số lượng IDs tối đa trong một bulk-delete request
_BULK_DELETE_MAX = 500

# Whitelist các trường được phép khi tạo task
_TASK_ALLOWED_CREATE_FIELDS = {
    'taskType', 'thang_thuc_hien', 'so_phat_hanh', 'trich_yeu',
    'noi_dung_chi_dao', 'noi_dung', 'thong_bao_ket_luan',
    'nguoi_chi_dao', 'nguoi_theo_doi', 'thoi_han_hoan_thanh',
    'thoi_han_yeu_cau', 'phong_chu_tri_id', 'phong_phoi_hop_ids',
    'tien_do_thuc_hien', 'ngay_xac_nhan_hoan_thanh',
    'so_van_ban_so_phat_hanh', 'ly_do_qua_han', 'ket_qua_thuc_hien',
    'kho_khan_kien_nghi', 'so_van_ban_da_tham_muu'
    'custom_attributes',
}

# Whitelist các trường ADMIN được phép sửa
_TASK_ALLOWED_UPDATE_FIELDS = _TASK_ALLOWED_CREATE_FIELDS


def _clean_str(s) -> str:
    """Chuẩn hóa chuỗi để so sánh không phân biệt hoa thường."""
    return str(s).lower().strip() if s else ''


def _map_header_to_field(header_name: str) -> Optional[str]:
    """Map tên cột Excel sang tên trường trong database."""
    h = header_name.lower().strip()
    if 'tháng thực hiện' in h: return 'thang_thuc_hien'
    if 'số phát hành ubnd' in h: return 'so_phat_hanh'
    if 'trích yếu' in h: return 'trich_yeu'
    if 'nội dung chỉ đạo' in h: return 'noi_dung_chi_dao'
    if 'người chỉ đạo' in h: return 'nguoi_chi_dao'
    if 'người theo dõi' in h: return 'nguoi_theo_doi'
    if 'thời hạn hoàn thành' in h: return 'thoi_han_hoan_thanh'
    if 'thời hạn yêu cầu' in h: return 'thoi_han_yeu_cau'
    if 'phòng chủ trì' in h: return 'phong_chu_tri_id'
    if 'phòng phối hợp' in h: return 'phong_phoi_hop_ids'
    if 'tiến độ' in h: return 'tien_do_thuc_hien'
    if 'ngày xác nhận' in h: return 'ngay_xac_nhan_hoan_thanh'
    if 'số văn bản sở' in h or 'số vb sở' in h: return 'so_van_ban_so_phat_hanh'
    if 'lý do quá hạn' in h: return 'ly_do_qua_han'
    if 'nội dung nhiệm vụ' in h or 'nội dung' in h: return 'noi_dung'
    if 'kết quả' in h: return 'ket_qua_thuc_hien'
    if 'khó khăn' in h or 'kiến nghị' in h: return 'kho_khan_kien_nghi'
    if 'thông báo kết luận' in h: return 'thong_bao_ket_luan'
    if 'số văn bản đã tham mưu' in h: return 'so_van_ban_da_tham_muu'
    if 'lý do quá hạn' in h: return 'ly_do_qua_han'
    return None


def _parse_excel_field(field: str, val, all_departments: list, all_directors: list):
    """Chuyển đổi giá trị từ Excel sang giá trị phù hợp với database."""
    if field == 'phong_chu_tri_id' and val:
        val_clean = _clean_str(val)
        dept = next(
            (d for d in all_departments if
             d['id'] == val or _clean_str(d['name']) == val_clean or
             val_clean in _clean_str(d['name']) or _clean_str(d['name']) in val_clean),
            None
        )
        return dept['id'] if dept else val

    if field == 'phong_phoi_hop_ids' and val:
        names = [n.strip() for n in str(val).split(',')]
        mapped = []
        for n in names:
            n_clean = _clean_str(n)
            d = next(
                (d for d in all_departments if
                 d['id'] == n or _clean_str(d['name']) == n_clean or
                 n_clean in _clean_str(d['name']) or _clean_str(d['name']) in n_clean),
                None
            )
            mapped.append(d['id'] if d else n)
        return mapped

    if field == 'nguoi_chi_dao' and val:
        val_clean = _clean_str(val)
        director = next(
            (d for d in all_directors if
             d['id'] == val or _clean_str(d['name']) == val_clean or
             val_clean in _clean_str(d['name']) or _clean_str(d['name']) in val_clean),
            None
        )
        return director['id'] if director else val

    if field == 'thang_thuc_hien' and val:
        m = re.sub(r'(?i)Tháng\s*', '', str(val)).strip()
        if '/' in m:
            parts = m.split('/')
            if len(parts) == 2:
                return f"{parts[1]}-{parts[0].zfill(2)}"
        return f"{datetime.now().year}-{m.zfill(2)}"

    if field == 'tien_do_thuc_hien':
        s = str(val).lower()
        if ('trong hạn' in s and 'đang thực hiện' in s) or 'chưa làm' in s: return 1
        if ('trễ hạn' in s and 'đang thực hiện' in s) or 'đang làm' in s: return 2
        if 'hoàn thành' in s and 'đúng hạn' in s: return 3
        if ('hoàn thành' in s and 'trễ hạn' in s) or 'quá hạn' in s: return 4
        if 'hoàn thành' in s: return 3
        try:
            return int(val)
        except Exception:
            return 1

    if field in ('thoi_han_yeu_cau', 'thoi_han_hoan_thanh', 'ngay_xac_nhan_hoan_thanh'):
        if isinstance(val, datetime):
            return val.strftime('%Y-%m-%d')
        try:
            return str(val)[:10]
        except Exception:
            return ''

    if isinstance(val, datetime):
        return val.strftime('%Y-%m-%d')

    return val

@router.get("")
def get_tasks(
    request: Request,
    taskType: Optional[str] = None,
    month: Optional[str] = None,
    departmentId: Optional[str] = None,
    progress: Optional[str] = None,
    search: Optional[str] = None,
    user: dict = Depends(verify_token)
):
    tasks = read_data('tasks')
    if user.get('role') in ['LEADER', 'USER']:
        tasks = [t for t in tasks if t.get('phong_chu_tri_id') == user.get('departmentId')]
        
    if taskType:
        tasks = [t for t in tasks if str(t.get('taskType')) == str(taskType)]
    if month:
        tasks = [t for t in tasks if t.get('thang_thuc_hien') == month]
    if departmentId:
        tasks = [t for t in tasks if t.get('phong_chu_tri_id') == departmentId]
    if progress:
        tasks = [t for t in tasks if str(t.get('tien_do_thuc_hien')) == progress]
    if search:
        s = search.lower()
        tasks = [t for t in tasks if 
                 (t.get('trich_yeu') and s in str(t['trich_yeu']).lower()) or
                 (t.get('noi_dung') and s in str(t['noi_dung']).lower()) or
                 (t.get('thong_bao_ket_luan') and s in str(t['thong_bao_ket_luan']).lower()) or
                 (t.get('so_phat_hanh') and s in str(t['so_phat_hanh']).lower()) or
                 (t.get('ket_qua_thuc_hien') and s in str(t['ket_qua_thuc_hien']).lower()) or
                 (t.get('noi_dung_chi_dao') and s in str(t['noi_dung_chi_dao']).lower())
                 ]

    custom_filters = {k: v for k, v in request.query_params.items() if k.startswith('custom_')}
    if custom_filters:
        filtered_tasks = []
        for t in tasks:
            match = True
            for k, v in custom_filters.items():
                field_name = k[7:]
                attr_val = t.get('custom_attributes', {}).get(field_name, '')
                if str(v).lower() not in str(attr_val).lower():
                    match = False
                    break
            if match:
                filtered_tasks.append(t)
        tasks = filtered_tasks
        
    return tasks

@router.post("")
async def create_task(request: Request, user: dict = Depends(RequireRole(['ADMIN']))):
    """
    Tạo nhiệm vụ mới. Chỉ các trường trong whitelist mới được accept
    (ngăn injection các trường như id, createdAt, ...).
    """
    data = await request.json()
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail='Dữ liệu không hợp lệ.')

    # Lọc chỉ giữ các trường được phép
    filtered = {k: v for k, v in data.items() if k in _TASK_ALLOWED_CREATE_FIELDS}

    tasks = read_data('tasks')

    new_task = {
        'id': str(uuid.uuid4()),
        **filtered,
        'createdAt': datetime.now(timezone.utc).isoformat(),
        'updatedAt': datetime.now(timezone.utc).isoformat(),
    }

    if isinstance(new_task.get('custom_attributes'), str):
        try:
            new_task['custom_attributes'] = json.loads(new_task['custom_attributes'])
        except Exception:
            new_task['custom_attributes'] = {}

    tasks.append(new_task)
    write_data('tasks', tasks)

    return new_task

@router.put("/{id}")
async def update_task(id: str, request: Request, user: dict = Depends(verify_token)):
    data = await request.json()
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail='Dữ liệu không hợp lệ.')

    tasks = read_data('tasks')

    index = next((i for i, t in enumerate(tasks) if t['id'] == id), -1)
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy nhiệm vụ')

    existing_task = tasks[index]

    if user.get('role') == 'ADMIN':
        # Chỉ cập nhật các trường trong whitelist
        filtered = {k: v for k, v in data.items() if k in _TASK_ALLOWED_UPDATE_FIELDS}
        tasks[index].update(filtered)
        tasks[index]['updatedAt'] = datetime.now(timezone.utc).isoformat()

        if isinstance(tasks[index].get('custom_attributes'), str):
            try:
                tasks[index]['custom_attributes'] = json.loads(tasks[index]['custom_attributes'])
            except Exception:
                pass
    else:
        if existing_task.get('phong_chu_tri_id') != user.get('departmentId'):
            raise HTTPException(status_code=403, detail='Bạn không có quyền cập nhật nhiệm vụ này')

        allowed_fields = [
            'tien_do_thuc_hien', 'ngay_xac_nhan_hoan_thanh', 'so_van_ban_so_phat_hanh',
            'ly_do_qua_han', 'ket_qua_thuc_hien', 'kho_khan_kien_nghi', 'so_van_ban_da_tham_muu'
        ]

        for field in allowed_fields:
            if field in data:
                tasks[index][field] = data[field]

        tasks[index]['updatedAt'] = datetime.now(timezone.utc).isoformat()

    write_data('tasks', tasks)
    return tasks[index]

@router.post("/bulk-delete")
async def bulk_delete_tasks(request: Request, user: dict = Depends(RequireRole(['ADMIN']))):
    body = await request.json()
    ids = body.get('ids', [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail='Danh sách ID không hợp lệ')
    if len(ids) > _BULK_DELETE_MAX:
        raise HTTPException(status_code=400, detail=f'Tối đa {_BULK_DELETE_MAX} bản ghi mỗi lần xóa.')

    tasks = read_data('tasks')
    initial_count = len(tasks)

    id_set = set(ids)  # O(1) lookup thay vì O(n)
    tasks = [t for t in tasks if t['id'] not in id_set]

    deleted_count = initial_count - len(tasks)
    if deleted_count > 0:
        write_data('tasks', tasks)

    return {"message": f"Đã xóa {deleted_count} nhiệm vụ"}

@router.delete("/{id}")
def delete_task(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    tasks = read_data('tasks')
    index = next((i for i, t in enumerate(tasks) if t['id'] == id), -1)
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy nhiệm vụ')
        
    del tasks[index]
    write_data('tasks', tasks)
    
    return {"message": "Đã xóa nhiệm vụ"}

@router.get("/export/{type}")
def export_tasks(
    type: int,
    month: Optional[str] = None,
    deptId: Optional[str] = None,
    progress: Optional[str] = None,
    search: Optional[str] = None,
    user: dict = Depends(verify_token)
):
    tasks = [t for t in read_data('tasks') if t.get('taskType') == type]
    
    if month: tasks = [t for t in tasks if t.get('thang_thuc_hien') == month]
    if deptId: tasks = [t for t in tasks if t.get('phong_chu_tri_id') == deptId]
    if progress: tasks = [t for t in tasks if str(t.get('tien_do_thuc_hien')) == progress]
    if search:
        s = search.lower()
        tasks = [t for t in tasks if 
                 (t.get('trich_yeu') and s in str(t['trich_yeu']).lower()) or
                 (t.get('noi_dung') and s in str(t['noi_dung']).lower()) or
                 (t.get('thong_bao_ket_luan') and s in str(t['thong_bao_ket_luan']).lower()) or
                 (t.get('so_phat_hanh') and s in str(t['so_phat_hanh']).lower()) or
                 (t.get('ket_qua_thuc_hien') and s in str(t['ket_qua_thuc_hien']).lower()) or
                 (t.get('noi_dung_chi_dao') and s in str(t['noi_dung_chi_dao']).lower())
                 ]
                 
    if user.get('role') == 'LEADER':
        tasks = [t for t in tasks if t.get('phong_chu_tri_id') == user.get('departmentId')]
        
    customFields = [f for f in read_data('custom_fields') if f.get('taskType') == type]
    allDepartments = read_data('departments')
    allDirectors = read_data('directors')
    
    wb = Workbook()
    ws = wb.active
    ws.title = "Nhiệm vụ"
    
    headers = ['ID', 'Tháng thực hiện']
    header_keys = ['id', 'thang_thuc_hien']
    
    if type == 1:
        headers.extend(['Số phát hành UBND', 'Trích yếu', 'Nội dung chỉ đạo', 'Người chỉ đạo', 'Người theo dõi', 'Thời hạn hoàn thành', 'Phòng chủ trì', 'Phòng phối hợp', 'Tiến độ thực hiện', 'Ngày xác nhận HT', 'Số văn bản Sở ban hành', 'Lý do quá hạn'])
        header_keys.extend(['so_phat_hanh', 'trich_yeu', 'noi_dung_chi_dao', 'nguoi_chi_dao', 'nguoi_theo_doi', 'thoi_han_hoan_thanh', 'phong_chu_tri', 'phong_phoi_hop', 'tien_do', 'ngay_xac_nhan_hoan_thanh', 'so_van_ban_so_phat_hanh', 'ly_do_qua_han'])
    elif type == 2:
        headers.extend(['Nội dung', 'Phòng chủ trì', 'Phòng phối hợp', 'Tiến độ thực hiện', 'Kết quả thực hiện', 'Khó khăn/Kiến nghị'])
        header_keys.extend(['noi_dung', 'phong_chu_tri', 'phong_phoi_hop', 'tien_do', 'ket_qua_thuc_hien', 'kho_khan_kien_nghi'])
    elif type == 3:
        headers.extend(['Nội dung', 'Thông báo kết luận', 'Người chỉ đạo', 'Thời hạn yêu cầu', 'Phòng chủ trì', 'Phòng phối hợp', 'Tiến độ thực hiện', 'Số văn bản đã tham mưu'])
        header_keys.extend(['noi_dung', 'thong_bao_ket_luan', 'nguoi_chi_dao', 'thoi_han_yeu_cau', 'phong_chu_tri', 'phong_phoi_hop', 'tien_do', 'so_van_ban_da_tham_muu'])
    else:
        headers.extend(['Nội dung nhiệm vụ', 'Phòng chủ trì', 'Tiến độ thực hiện'])
        header_keys.extend(['noi_dung', 'phong_chu_tri', 'tien_do'])
        
    for f in customFields:
        headers.append(f"[Tùy chỉnh] {f.get('fieldLabel')}")
        header_keys.append(f"custom_{f.get('fieldName')}")
        
    ws.append(headers)
    
    def get_dept_name(d_id):
        d = next((d for d in allDepartments if d['id'] == d_id), None)
        return d['name'] if d else str(d_id)
        
    def get_dir_name(d_id):
        if not d_id: return ''
        d = next((d for d in allDirectors if d['id'] == d_id), None)
        return d['name'] if d else str(d_id)
        
    for t in tasks:
        row_dict = dict(t)
        if row_dict.get('thang_thuc_hien'):
            parts = row_dict['thang_thuc_hien'].split('-')
            if len(parts) == 2:
                row_dict['thang_thuc_hien'] = f"Tháng {parts[1]}/{parts[0]}"
                
        if t.get('phong_chu_tri_id'):
            row_dict['phong_chu_tri'] = get_dept_name(t.get('phong_chu_tri_id'))
            
        if t.get('phong_phoi_hop_ids') and isinstance(t.get('phong_phoi_hop_ids'), list):
            row_dict['phong_phoi_hop'] = ', '.join([get_dept_name(pid) for pid in t.get('phong_phoi_hop_ids')])
            
        if t.get('nguoi_chi_dao'):
            row_dict['nguoi_chi_dao'] = get_dir_name(t.get('nguoi_chi_dao'))
            
        if t.get('tien_do_thuc_hien') is not None:
            td = int(t['tien_do_thuc_hien'])
            if td == 1: row_dict['tien_do'] = 'Đang thực hiện (Trong hạn)'
            elif td == 2: row_dict['tien_do'] = 'Đang thực hiện (Trễ hạn)'
            elif td == 3: row_dict['tien_do'] = 'Hoàn thành (Đúng hạn)'
            elif td == 4: row_dict['tien_do'] = 'Hoàn thành (Trễ hạn)'
            else: row_dict['tien_do'] = t['tien_do_thuc_hien']
            
        if t.get('custom_attributes'):
            for f in customFields:
                row_dict[f"custom_{f['fieldName']}"] = t['custom_attributes'].get(f['fieldName'], '')
                
        row_data = [row_dict.get(k, '') for k in header_keys]
        ws.append(row_data)
        
    stream = BytesIO()
    wb.save(stream)
    stream.seek(0)
    
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=NhiemVu_Loai_{type}.xlsx"}
    )

@router.post("/import/{type}")
async def import_tasks(type: int, file: UploadFile = File(...), user: dict = Depends(RequireRole(['ADMIN']))):
    if not file.filename.lower().endswith(('.xls', '.xlsx')):
        raise HTTPException(status_code=400, detail='Chỉ cho phép tải lên file Excel (.xls, .xlsx).')

    custom_fields = [f for f in read_data('custom_fields') if f.get('taskType') == type]
    tasks = read_data('tasks')
    all_departments = read_data('departments')
    all_directors = read_data('directors')

    try:
        contents = await file.read()
        wb = load_workbook(filename=BytesIO(contents), data_only=True)
        ws = wb.active

        rows = list(ws.rows)
        if not rows:
            return {"message": "Đã import thành công 0 bản ghi"}

        header_row = [cell.value for cell in rows[0]]

        new_count = 0
        for row in rows[1:]:
            values = [cell.value for cell in row]
            if not any(values):
                continue

            new_task = {
                'id': str(uuid.uuid4()),
                'taskType': type,
                'custom_attributes': {},
                'createdAt': datetime.now(timezone.utc).isoformat(),
                'tien_do_thuc_hien': 1,
            }

            for col_idx, val in enumerate(values):
                if col_idx >= len(header_row):
                    break
                header_name = header_row[col_idx]
                if not header_name:
                    continue

                header_name_str = str(header_name)

                if header_name_str.startswith('[Tùy chỉnh]'):
                    label = header_name_str.replace('[Tùy chỉnh] ', '')
                    cf = next((f for f in custom_fields if f['fieldLabel'] == label), None)
                    if cf:
                        new_task['custom_attributes'][cf['fieldName']] = val
                elif header_name_str != 'ID':
                    field = _map_header_to_field(header_name_str)
                    if field:
                        new_task[field] = _parse_excel_field(field, val, all_departments, all_directors)

            tasks.append(new_task)
            new_count += 1

        write_data('tasks', tasks)
        return {"message": f"Đã import thành công {new_count} bản ghi"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("[TASKS] Import Excel error: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail='Có lỗi xảy ra khi xử lý file Excel. Vui lòng kiểm tra lại định dạng file.')

@router.get("/synthesize")
def synthesize_tasks(
    month: Optional[str] = None,
    startDate: Optional[str] = None,
    endDate: Optional[str] = None,
    departments: Optional[str] = None,
    categories: Optional[str] = None,
    format: Optional[str] = None,
    user: dict = Depends(RequireRole(['ADMIN']))
):
    tasks = read_data('tasks')
    allDepartments = read_data('departments')
    allTaskCategories = read_data('task_categories')
    allCustomFields = read_data('custom_fields')
    allDirectors = read_data('directors')

    if startDate and endDate:
        try:
            start_ts = datetime.fromisoformat(startDate.replace('Z', '+00:00')).timestamp()
            # end of day
            end_ts = datetime.fromisoformat(endDate.replace('Z', '+00:00')).timestamp() + 86399 
            
            filtered_tasks = []
            for t in tasks:
                target_date = t.get('thoi_han_hoan_thanh') or t.get('createdAt')
                if target_date:
                    try:
                        target_ts = datetime.fromisoformat(target_date.replace('Z', '+00:00')).timestamp()
                        if start_ts <= target_ts <= end_ts:
                            filtered_tasks.append(t)
                    except:
                        pass
            tasks = filtered_tasks
        except Exception:
            pass
    elif month:
        tasks = [t for t in tasks if t.get('thang_thuc_hien') == month]

    if departments:
        allowed_depts = [d.strip() for d in departments.split(',')]
        tasks = [t for t in tasks if t.get('phong_chu_tri_id') in allowed_depts]
    if categories:
        try:
            allowed_cats = [int(c.strip()) for c in categories.split(',')]
            tasks = [t for t in tasks if int(t.get('taskType', 0)) in allowed_cats]
        except:
            pass

    progressLabels = {
        '1': {'label': 'Đang thực hiện - Trong hạn', 'icon': '🔵', 'color': '#3498db'},
        '2': {'label': 'Đang thực hiện - Trễ hạn', 'icon': '🔴', 'color': '#e74c3c'},
        '3': {'label': 'Hoàn thành - Đúng hạn', 'icon': '🟢', 'color': '#2ecc71'},
        '4': {'label': 'Hoàn thành - Trễ hạn', 'icon': '🟠', 'color': '#f39c12'}
    }

    if format == 'nd30':
        header_html = """        <tr>
            <td style="width: 40%; text-align: center; vertical-align: top; border: none;">
                <span style="font-size: 12pt;">ỦY BAN NHÂN DÂN</span><br>
                <span style="font-size: 12pt;">THÀNH PHỐ HỒ CHÍ MINH</span><br>
                <strong style="font-size: 13pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO</strong><br>
                <hr width="80" align="center" style="width: 80px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
            <td style="width: 60%; text-align: center; vertical-align: top; border: none;">
                <strong style="font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br>
                <strong style="font-size: 14pt;">Độc lập - Tự do - Hạnh phúc</strong><br>
                <hr width="160" align="center" style="width: 160px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
        </tr>
        <tr>
            <td style="text-align: center; vertical-align: top; border: none;">
                <br>
                <span style="font-size: 13pt;">Số: ....../BC-SGDĐT</span>
            </td>
            <td style="text-align: center; vertical-align: top; border: none;">
                <br>
                <i style="font-size: 14pt;">Thành phố Hồ Chí Minh, ngày .... tháng .... năm 202...</i>
            </td>
        </tr>"""
    else:
        header_html = """        <tr>
            <td style="width: 40%; text-align: center; vertical-align: top; border: none;">
                <span style="font-size: 13pt;">CƠ QUAN CHỦ QUẢN</span><br>
                <strong style="font-size: 13pt;">TÊN CƠ QUAN ĐƠN VỊ</strong><br>
                <hr width="120" align="center" style="width: 120px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
            <td style="width: 60%; text-align: center; vertical-align: top; border: none;">
                <strong style="font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br>
                <strong style="font-size: 14pt;">Độc lập - Tự do - Hạnh phúc</strong><br>
                <hr width="200" align="center" style="width: 200px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
        </tr>
        <tr>
            <td style="text-align: center; vertical-align: top; border: none;">
                <br>
                Số: ....../BC-........
            </td>
            <td style="text-align: center; vertical-align: top; border: none;">
                <br>
                <i style="font-size: 14pt;">........, ngày .... tháng .... năm 202...</i>
            </td>
        </tr>"""

    html = f"""<div id="synthesized-content" style="font-family: 'Times New Roman', Times, serif; font-size: 14pt; line-height: 1.5; color: #000;">
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; border: none;">
{header_html}
    </table>"""
    timeTitle = ''
    if startDate and endDate:
        def format_d(d):
            try: return datetime.fromisoformat(d.replace('Z', '+00:00')).strftime('%d/%m/%Y')
            except: return str(d)
        timeTitle = f"từ ngày {format_d(startDate)} đến {format_d(endDate)}"
    elif month:
        parts = month.split('-')
        if len(parts) == 2:
            timeTitle = f"Tháng {parts[1]}/{parts[0]}"

    html += '<div style="text-align: center; margin: 30px 0;">'
    if format == 'nd30':
        html += '<strong style="font-size: 14pt;">BÁO CÁO</strong><br>'
        if timeTitle:
            html += f'<strong style="font-size: 14pt;">Tổng hợp nhiệm vụ {timeTitle}</strong>'
        else:
            html += '<strong style="font-size: 14pt;">Tổng hợp nhiệm vụ</strong>'
        html += '<hr width="60" align="center" style="width: 60px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">'
    else:
        html += '<strong style="font-size: 14pt;">BÁO CÁO TỔNG HỢP NHIỆM VỤ</strong><br>'
        if timeTitle:
            html += f'<i style="font-size: 14pt;">({timeTitle})</i>'
    html += '</div>'

    if len(tasks) == 0:
        html += '<p style="text-align: center; color: #999;">Không có nhiệm vụ nào trong khoảng thời gian này.</p></div>'
        return {"html": html, "taskCount": 0}

    tasksByDept = {d['id']: {'name': d['name'], 'tasks': []} for d in allDepartments}
    tasksByDept['unknown'] = {'name': 'Chưa phân công', 'tasks': []}

    for t in tasks:
        deptId = t.get('phong_chu_tri_id') or 'unknown'
        if deptId in tasksByDept:
            tasksByDept[deptId]['tasks'].append(t)
        else:
            tasksByDept['unknown']['tasks'].append(t)

    progressOrder = ['1', '2', '3', '4']

    if format == 'nd30':
        html += '<h3 style="font-size: 14pt; margin-top: 20px; margin-bottom: 15px; font-weight: bold;">I. BẢNG TỔNG HỢP SỐ LƯỢNG</h3>'
        html += '''<table style="width: 100%; border-collapse: collapse; margin-bottom: 30px; font-size: 13pt; border: 1px solid black;">
        <thead>
            <tr>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Phòng ban</th>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Đang thực hiện<br><small style="font-weight: normal;">(Trong hạn)</small></th>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Đang thực hiện<br><small style="font-weight: normal;">(Trễ hạn)</small></th>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Hoàn thành<br><small style="font-weight: normal;">(Đúng hạn)</small></th>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Hoàn thành<br><small style="font-weight: normal;">(Trễ hạn)</small></th>
                <th style="border: 1px solid black; padding: 10px; text-align: center;">Tổng số</th>
            </tr>
        </thead>
        <tbody>'''
    else:
        html += '<h3 style="color: #2c3e50; margin-top: 20px; margin-bottom: 15px; border-left: 4px solid #f39c12; padding-left: 10px;">I. BẢNG TỔNG HỢP SỐ LƯỢNG</h3>'
        html += '''<table style="width: 100%; border-collapse: collapse; margin-bottom: 30px; font-size: 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
        <thead>
            <tr style="background-color: #f8f9fa;">
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Phòng ban</th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #3498db;">Đang thực hiện<br><small style="font-weight: normal;">(Trong hạn)</small></th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #e74c3c;">Đang thực hiện<br><small style="font-weight: normal;">(Trễ hạn)</small></th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #2ecc71;">Hoàn thành<br><small style="font-weight: normal;">(Đúng hạn)</small></th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #f39c12;">Hoàn thành<br><small style="font-weight: normal;">(Trễ hạn)</small></th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: center;">Tổng số</th>
            </tr>
        </thead>
        <tbody>'''

    totals = {'1': 0, '2': 0, '3': 0, '4': 0, 'all': 0}

    for deptGroup in tasksByDept.values():
        if len(deptGroup['tasks']) == 0: continue
        
        counts = {'1': 0, '2': 0, '3': 0, '4': 0}
        for t in deptGroup['tasks']:
            p = str(t.get('tien_do_thuc_hien', '1'))
            if p in counts: counts[p] += 1
            
        rowTotal = sum(counts.values())
        
        for k in counts: totals[k] += counts[k]
        totals['all'] += rowTotal
        
        if format == 'nd30':
            html += f'''
                <tr>
                    <td style="border: 1px solid black; padding: 8px; font-weight: bold;">{deptGroup['name']}</td>
                    <td style="border: 1px solid black; padding: 8px; text-align: center;">{counts['1'] if counts['1'] > 0 else '-'}</td>
                    <td style="border: 1px solid black; padding: 8px; text-align: center; font-weight: {'bold' if counts['2'] > 0 else 'normal'};">{counts['2'] if counts['2'] > 0 else '-'}</td>
                    <td style="border: 1px solid black; padding: 8px; text-align: center;">{counts['3'] if counts['3'] > 0 else '-'}</td>
                    <td style="border: 1px solid black; padding: 8px; text-align: center; font-weight: {'bold' if counts['4'] > 0 else 'normal'};">{counts['4'] if counts['4'] > 0 else '-'}</td>
                    <td style="border: 1px solid black; padding: 8px; text-align: center; font-weight: bold;">{rowTotal}</td>
                </tr>
            '''
        else:
            html += f'''
                <tr>
                    <td style="border: 1px solid #ddd; padding: 10px; font-weight: bold; color: #2b579a;">{deptGroup['name']}</td>
                    <td style="border: 1px solid #ddd; padding: 10px; text-align: center;">{counts['1'] if counts['1'] > 0 else '-'}</td>
                    <td style="border: 1px solid #ddd; padding: 10px; text-align: center; color: {'#e74c3c' if counts['2'] > 0 else 'inherit'}; font-weight: {'bold' if counts['2'] > 0 else 'normal'};">{counts['2'] if counts['2'] > 0 else '-'}</td>
                    <td style="border: 1px solid #ddd; padding: 10px; text-align: center;">{counts['3'] if counts['3'] > 0 else '-'}</td>
                    <td style="border: 1px solid #ddd; padding: 10px; text-align: center; color: {'#f39c12' if counts['4'] > 0 else 'inherit'}; font-weight: {'bold' if counts['4'] > 0 else 'normal'};">{counts['4'] if counts['4'] > 0 else '-'}</td>
                    <td style="border: 1px solid #ddd; padding: 10px; text-align: center; font-weight: bold;">{rowTotal}</td>
                </tr>
            '''

    if format == 'nd30':
        html += f'''
            <tr style="font-weight: bold;">
                <td style="border: 1px solid black; padding: 8px; text-align: center;">TỔNG CỘNG TOÀN CƠ QUAN:</td>
                <td style="border: 1px solid black; padding: 8px; text-align: center;">{totals['1']}</td>
                <td style="border: 1px solid black; padding: 8px; text-align: center;">{totals['2']}</td>
                <td style="border: 1px solid black; padding: 8px; text-align: center;">{totals['3']}</td>
                <td style="border: 1px solid black; padding: 8px; text-align: center;">{totals['4']}</td>
                <td style="border: 1px solid black; padding: 8px; text-align: center;">{totals['all']}</td>
            </tr>
        </tbody></table>'''
        html += '<div class="landscape-section-break"></div>'
        html += '<h3 style="font-size: 14pt; margin-top: 30px; margin-bottom: 15px; font-weight: bold;">II. CHI TIẾT NHIỆM VỤ TỪNG PHÒNG BAN</h3>'
    else:
        html += f'''
            <tr style="background-color: #f1f3f5; font-weight: bold;">
                <td style="border: 1px solid #ddd; padding: 12px; text-align: right;">Tổng cộng toàn cơ quan:</td>
                <td style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #3498db; font-size: 16px;">{totals['1']}</td>
                <td style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #e74c3c; font-size: 16px;">{totals['2']}</td>
                <td style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #2ecc71; font-size: 16px;">{totals['3']}</td>
                <td style="border: 1px solid #ddd; padding: 12px; text-align: center; color: #f39c12; font-size: 16px;">{totals['4']}</td>
                <td style="border: 1px solid #ddd; padding: 12px; text-align: center; font-size: 16px;">{totals['all']}</td>
            </tr>
        </tbody></table>'''
        html += '<div class="landscape-section-break"></div>'
        html += '<h3 style="color: #2c3e50; margin-top: 30px; margin-bottom: 15px; border-left: 4px solid #3498db; padding-left: 10px;">II. CHI TIẾT NHIỆM VỤ TỪNG PHÒNG BAN</h3>'


    def format_d2(d):
        try: return datetime.fromisoformat(d.replace('Z', '+00:00')).strftime('%d/%m/%Y')
        except: return str(d)

    if format == 'nd30':
        cat_dict = {str(c['id']): c['name'] for c in allTaskCategories}
        for t in tasks:
            ttype = str(t.get('taskType', '1'))
            if ttype not in cat_dict:
                cat_dict[ttype] = f'Loại nhiệm vụ {ttype}'

        for ttype, catName in cat_dict.items():
            tasks_of_type = [t for t in tasks if str(t.get('taskType', '1')) == ttype]
            if not tasks_of_type:
                continue
                
            tasksByDeptForType = {d['id']: {'name': d['name'], 'tasks': []} for d in allDepartments}
            tasksByDeptForType['unknown'] = {'name': 'Chưa phân công', 'tasks': []}
            
            for t in tasks_of_type:
                deptId = t.get('phong_chu_tri_id') or 'unknown'
                if deptId in tasksByDeptForType:
                    tasksByDeptForType[deptId]['tasks'].append(t)
                else:
                    tasksByDeptForType['unknown']['tasks'].append(t)

            html += f'<h4 style="margin-top: 20px; margin-bottom: 10px; font-weight: bold; text-decoration: underline;">{catName}</h4>'
            
            if ttype == '3':
                html += '''
                <table border="1" style="width: 100%; border-collapse: collapse; font-size: 13pt; margin-bottom: 20px; border: 1px solid black;">
                    <thead>
                        <tr>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 4%;">STT</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Tháng thực hiện</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 18%;">Nội dung</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 15%;">Thông báo kết luận</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Người chỉ đạo</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Thời hạn yêu cầu</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Phòng chủ trì</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Tiến độ thực hiện</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 8%;">Số VB đã tham mưu</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Ghi chú</th>
                        </tr>
                    </thead>
                    <tbody>
                '''
            else:
                html += '''
                <table border="1" style="width: 100%; border-collapse: collapse; font-size: 13pt; margin-bottom: 20px; border: 1px solid black;">
                    <thead>
                        <tr>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 4%;">STT</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 8%;">Số phát hành</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 15%;">Trích yếu</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 20%;">Nội dung chỉ đạo</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Người chỉ đạo</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 8%;">Hạn hoàn thành</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 15%;">Kết quả thực hiện</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Tiến độ</th>
                            <th style="padding: 8px; text-align: center; border: 1px solid black; width: 10%;">Ghi chú</th>
                        </tr>
                    </thead>
                    <tbody>
                '''

            stt_dept = 0
            for deptId, deptGroup in tasksByDeptForType.items():
                if len(deptGroup['tasks']) == 0: continue
                
                stt_dept += 1
                if ttype == '3':
                    html += f'''
                        <tr style="font-weight: bold;">
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{stt_dept}</td>
                            <td colspan="9" style="padding: 8px; border: 1px solid black;">{deptGroup["name"]}</td>
                        </tr>
                    '''
                else:
                    html += f'''
                        <tr style="font-weight: bold;">
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{stt_dept}</td>
                            <td colspan="8" style="padding: 8px; border: 1px solid black;">{deptGroup["name"]}</td>
                        </tr>
                    '''
                
                stt_task = 0
                for t in deptGroup['tasks']:
                    stt_task += 1
                    
                    so_phat_hanh = t.get('so_phat_hanh') or ''
                    trich_yeu = t.get('trich_yeu') or ''
                    noidung = t.get('noi_dung_chi_dao') or t.get('noi_dung') or ''
                    nguoi_id = t.get('nguoi_chi_dao') or ''
                    nguoi = nguoi_id
                    if nguoi_id:
                        director = next((d for d in allDirectors if d['id'] == nguoi_id), None)
                        if director:
                            nguoi = director['name']
                            
                    nguoi_theo_doi_id = t.get('nguoi_theo_doi') or ''
                    nguoi_theo_doi = nguoi_theo_doi_id
                    if nguoi_theo_doi_id:
                        director = next((d for d in allDirectors if d['id'] == nguoi_theo_doi_id), None)
                        if director:
                            nguoi_theo_doi = director['name']
                            
                    if nguoi_theo_doi:
                        nguoi += f"<br><b>Theo dõi:</b> {nguoi_theo_doi}" if nguoi else f"<b>Theo dõi:</b> {nguoi_theo_doi}"
                        
                    if ttype == '3':
                        han = format_d2(t.get('thoi_han_yeu_cau')) if t.get('thoi_han_yeu_cau') else ''
                    else:
                        han = format_d2(t.get('thoi_han_hoan_thanh')) if t.get('thoi_han_hoan_thanh') else ''
                    p = str(t.get('tien_do_thuc_hien', '1'))
                    tiendo = progressLabels.get(p, {}).get('label', '')
                    
                    ghichu = t.get('ly_do_qua_han') or ''
                    khokhan = t.get('kho_khan_kien_nghi') or ''
                    if khokhan:
                        ghichu += f"<br><b>Khó khăn/Kiến nghị:</b> {khokhan}" if ghichu else f"<b>Khó khăn/Kiến nghị:</b> {khokhan}"
                    
                    phoi_hop = t.get('phong_phoi_hop_ids') or []
                    if phoi_hop and isinstance(phoi_hop, list):
                        phoi_hop_names = [d['name'] for d in allDepartments if d['id'] in phoi_hop]
                        if phoi_hop_names:
                            ph_str = ", ".join(phoi_hop_names)
                            ghichu += f"<br><b>Phối hợp:</b> {ph_str}" if ghichu else f"<b>Phối hợp:</b> {ph_str}"

                    custom_attrs = t.get('custom_attributes') or {}
                    if custom_attrs and allCustomFields:
                        for k, v in custom_attrs.items():
                            if v:
                                field_label = k
                                for f in allCustomFields:
                                    if f.get('fieldName') == k:
                                        field_label = f.get('fieldLabel', k)
                                        break
                                ghichu += f"<br><b>{field_label}:</b> {v}" if ghichu else f"<b>{field_label}:</b> {v}"

                    if ttype == '3':
                        thang_thuc_hien = t.get('thang_thuc_hien') or ''
                        thong_bao_kl = t.get('thong_bao_ket_luan') or ''
                        phong_chu_tri = deptGroup["name"]
                        so_vb = t.get('so_van_ban_da_tham_muu') or ''
                        
                        html += f'''
                        <tr>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{stt_dept}.{stt_task}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{thang_thuc_hien}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{noidung}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{thong_bao_kl}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: left;">{nguoi}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{han}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{phong_chu_tri}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{tiendo}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{so_vb}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{ghichu}</td>
                        </tr>
                        '''
                    else:
                        ketqua = t.get('ket_qua_thuc_hien') or ''
                        so_vb_tham_muu = t.get('so_van_ban_da_tham_muu') or ''
                        if so_vb_tham_muu:
                            ketqua += f"<br><b>VB tham mưu:</b> {so_vb_tham_muu}" if ketqua else f"<b>VB tham mưu:</b> {so_vb_tham_muu}"
                            
                        ngay_xac_nhan_hoan_thanh = t.get('ngay_xac_nhan_hoan_thanh') or ''
                        if ngay_xac_nhan_hoan_thanh:
                            ngay_xn_ht = format_d2(ngay_xac_nhan_hoan_thanh)
                            ketqua += f"<br><b>Ngày XN HT:</b> {ngay_xn_ht}" if ketqua else f"<b>Ngày XN HT:</b> {ngay_xn_ht}"

                        so_van_ban_so_phat_hanh = t.get('so_van_ban_so_phat_hanh') or ''
                        if so_van_ban_so_phat_hanh:
                            ketqua += f"<br><b>Số VB Sở ban hành:</b> {so_van_ban_so_phat_hanh}" if ketqua else f"<b>Số VB Sở ban hành:</b> {so_van_ban_so_phat_hanh}"
                            
                        html += f'''
                        <tr>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{stt_dept}.{stt_task}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: center;">{so_phat_hanh}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{trich_yeu}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{noidung}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: left;">{nguoi}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{han}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{ketqua}</td>
                            <td style="padding: 8px; text-align: center; border: 1px solid black;">{tiendo}</td>
                            <td style="padding: 8px; border: 1px solid black; text-align: justify;">{ghichu}</td>
                        </tr>
                        '''
            html += '''
                </tbody>
            </table>
            '''
    else:
        for deptGroup in tasksByDept.values():
            if len(deptGroup['tasks']) == 0: continue
            
            html += f'<h3 style="color: #2b579a; border-bottom: 2px solid #2b579a; padding-bottom: 5px; margin-top: 30px;">[{deptGroup["name"]}]</h3>'
            
            tasksByProgress = {'1': [], '2': [], '3': [], '4': []}
            for t in deptGroup['tasks']:
                p = str(t.get('tien_do_thuc_hien', '1'))
                if p in tasksByProgress: tasksByProgress[p].append(t)
                
            for p in progressOrder:
                if len(tasksByProgress[p]) > 0:
                    pInfo = progressLabels[p]
                    html += f'<h4 style="margin-top: 15px; margin-bottom: 10px; color: {pInfo["color"]};">{pInfo["icon"]} Nhóm: {pInfo["label"]} ({len(tasksByProgress[p])})</h4>'
                    html += '<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 15px; margin-top: 10px; margin-bottom: 20px;">'
                    
                    for t in tasksByProgress[p]:
                        title = t.get('trich_yeu') or t.get('noi_dung') or 'Không có tiêu đề'
                        detail = t.get('noi_dung_chi_dao') or ''
                        deadline = f"Hạn: {format_d2(t.get('thoi_han_hoan_thanh'))}" if t.get('thoi_han_hoan_thanh') else 'Không có hạn'
                        
                        html += f'''
                        <div style="border: 1px solid #e0e0e0; border-radius: 8px; padding: 15px; background-color: #ffffff; box-shadow: 0 2px 4px rgba(0,0,0,0.05); border-left: 4px solid {pInfo["color"]}; display: flex; flex-direction: column;">
                            <div style="font-weight: 600; font-size: 14px; margin-bottom: 8px; color: #2c3e50; line-height: 1.4;">{title}</div>
                            {f'<div style="font-size: 13px; color: #555; margin-bottom: 12px; flex-grow: 1; line-height: 1.5;">{detail}</div>' if detail else '<div style="flex-grow: 1;"></div>'}
                            <div style="font-size: 12px; color: #7f8c8d; border-top: 1px dashed #eee; padding-top: 8px;">
                                <i class="fas fa-clock" style="margin-right: 4px;"></i> {deadline}
                            </div>
                        </div>
                        '''
                    html += '</div>'

    if format == 'nd30':
        html += """
        <table style="width: 100%; border-collapse: collapse; margin-top: 40px; border: none;">
            <tr>
                <td style="width: 50%; vertical-align: top; border: none; padding-right: 20px;">
                    <i style="font-size: 12pt; font-weight: bold;">Nơi nhận:</i><br>
                    <span style="font-size: 11pt;">
                    - Như trên;<br>
                    - Giám đốc, các Phó Giám đốc Sở;<br>
                    - Lưu: VT, ...
                    </span>
                </td>
                <td style="width: 50%; text-align: center; vertical-align: top; border: none;">
                    <strong style="font-size: 14pt;">GIÁM ĐỐC</strong><br>
                    <i style="font-size: 11pt;">(Ký, ghi rõ họ tên và đóng dấu)</i><br>
                    <br><br><br><br><br>
                    <strong style="font-size: 14pt;">Họ và tên</strong>
                </td>
            </tr>
        </table>
        </div>"""
    else:
        html += """
        <table style="width: 100%; border-collapse: collapse; margin-top: 40px; border: none;">
            <tr>
                <td style="width: 50%; vertical-align: top; border: none; padding-right: 20px;">
                    <i style="font-size: 12pt; font-weight: bold;">Nơi nhận:</i><br>
                    <span style="font-size: 11pt;">
                    - Như trên;<br>
                    - Lưu: VT.
                    </span>
                </td>
                <td style="width: 50%; text-align: center; vertical-align: top; border: none;">
                    <strong style="font-size: 14pt;">THỦ TRƯỞNG ĐƠN VỊ</strong><br>
                    <i style="font-size: 12pt;">(Ký, ghi rõ họ tên và đóng dấu)</i><br>
                    <br><br><br><br><br>
                    <strong style="font-size: 14pt;">Họ và tên</strong>
                </td>
            </tr>
        </table>
        </div>"""
    return {"html": html, "taskCount": len(tasks)}
