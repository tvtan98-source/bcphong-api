from datetime import datetime, timezone
import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/directors", tags=["directors"])

class DirectorCreate(BaseModel):
    name: str
    title: str

@router.get("/")
def get_directors(user: dict = Depends(verify_token)):
    return read_data('directors')

@router.post("/")
def create_director(dir: DirectorCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    directors = read_data('directors')
    new_dir = {
        'id': str(uuid.uuid4()),
        'name': dir.name,
        'title': dir.title,
        'createdAt': datetime.now(timezone.utc).isoformat()
    }
    directors.append(new_dir)
    write_data('directors', directors)
    return new_dir

@router.put("/{id}")
def update_director(id: str, dir: DirectorCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    directors = read_data('directors')
    index = next((i for i, d in enumerate(directors) if d['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy Người chỉ đạo.')
        
    directors[index].update({
        'name': dir.name,
        'title': dir.title,
        'updatedAt': datetime.now(timezone.utc).isoformat()
    })
    write_data('directors', directors)
    return directors[index]

@router.delete("/{id}")
def delete_director(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    directors = read_data('directors')
    filtered = [d for d in directors if d['id'] != id]
    write_data('directors', filtered)
    return {"message": "Đã xóa Người chỉ đạo"}
