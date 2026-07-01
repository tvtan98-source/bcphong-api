import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/cycles", tags=["cycles"])

class CycleCreate(BaseModel):
    name: str
    startDate: str
    endDate: str
    type: str

class CycleStatusUpdate(BaseModel):
    isActive: bool

@router.get("/")
def get_cycles(user: dict = Depends(verify_token)):
    return read_data('cycles')

@router.post("/")
def create_cycle(req: CycleCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    cycles = read_data('cycles')
    new_cycle = {
        'id': str(uuid.uuid4()),
        'name': req.name,
        'startDate': req.startDate,
        'endDate': req.endDate,
        'type': req.type,
        'isActive': True
    }
    cycles.append(new_cycle)
    write_data('cycles', cycles)
    return new_cycle

@router.put("/{id}/status")
def update_cycle_status(id: str, req: CycleStatusUpdate, user: dict = Depends(RequireRole(['ADMIN']))):
    cycles = read_data('cycles')
    index = next((i for i, c in enumerate(cycles) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy chu kỳ')
        
    cycles[index]['isActive'] = req.isActive
    write_data('cycles', cycles)
    return cycles[index]

@router.put("/{id}")
def update_cycle(id: str, req: CycleCreate, user: dict = Depends(RequireRole(['ADMIN']))):
    cycles = read_data('cycles')
    index = next((i for i, c in enumerate(cycles) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy chu kỳ')
        
    cycles[index].update({
        'name': req.name,
        'startDate': req.startDate,
        'endDate': req.endDate,
        'type': req.type
    })
    write_data('cycles', cycles)
    return cycles[index]

@router.delete("/{id}")
def delete_cycle(id: str, user: dict = Depends(RequireRole(['ADMIN']))):
    cycles = read_data('cycles')
    index = next((i for i, c in enumerate(cycles) if c['id'] == id), -1)
    
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy chu kỳ')
        
    del cycles[index]
    write_data('cycles', cycles)
    return {"message": "Đã xóa chu kỳ thành công"}
