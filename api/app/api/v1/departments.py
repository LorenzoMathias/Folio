from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import CurrentUser, SessionDep, require_roles
from app.models.user import User, UserRole
from app.schemas.department import DepartmentCreate, DepartmentRead
from app.services import department_service

router = APIRouter(prefix="/departments", tags=["departments"])


@router.get("", response_model=list[DepartmentRead])
async def list_departments(session: SessionDep, _: CurrentUser) -> list[DepartmentRead]:
    departments = await department_service.list_departments(session)
    return [DepartmentRead.model_validate(d) for d in departments]


@router.post("", response_model=DepartmentRead, status_code=status.HTTP_201_CREATED)
async def create_department(
    data: DepartmentCreate,
    session: SessionDep,
    _: Annotated[User, Depends(require_roles(UserRole.ADMIN))],
) -> DepartmentRead:
    department = await department_service.create_department(session, data)
    return DepartmentRead.model_validate(department)
