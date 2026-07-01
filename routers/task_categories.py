import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/task-categories", tags=["task-categories"])

class TaskCategoryCreate(BaseModel):
    name: str

@router.get("/")
def get_task_categories(user: dict = Depends(verify_token)):
    return read_data('task_categories')

@router.post("/")
def create_task_category(req: TaskCategoryCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    categories = read_data('task_categories')
    max_id = max([int(c['id']) for c in categories] if categories else [0])
    
    new_category = {
        'id': str(max_id + 1),
        'name': req.name
    }
    categories.append(new_category)
    write_data('task_categories', categories)
    
    return new_category

@router.put("/{id}")
def update_task_category(id: str, req: TaskCategoryCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    categories = read_data('task_categories')
    index = next((i for i, c in enumerate(categories) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy loại nhiệm vụ')
        
    categories[index]['name'] = req.name
    write_data('task_categories', categories)
    
    return categories[index]

@router.delete("/{id}")
def delete_task_category(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    if id in ["1", "2", "3"]:
        raise HTTPException(status_code=400, detail='Không thể xóa 3 loại nhiệm vụ mặc định của hệ thống.')
        
    categories = read_data('task_categories')
    index = next((i for i, c in enumerate(categories) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy loại nhiệm vụ')
        
    del categories[index]
    write_data('task_categories', categories)
    
    custom_fields = read_data('custom_fields')
    custom_fields = [f for f in custom_fields if f.get('taskType') != int(id)]
    write_data('custom_fields', custom_fields)
    
    tasks = read_data('tasks')
    tasks = [t for t in tasks if t.get('taskType') != int(id) and t.get('taskType') != id]
    write_data('tasks', tasks)
    
    return {"message": "Đã xóa loại nhiệm vụ và các dữ liệu liên quan."}

@router.patch("/{id}/toggle-lock")
def toggle_lock_task_category(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    categories = read_data('task_categories')
    index = next((i for i, c in enumerate(categories) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy loại nhiệm vụ')
        
    current_status = categories[index].get('isLocked', False)
    categories[index]['isLocked'] = not current_status
    write_data('task_categories', categories)
    
    return categories[index]
