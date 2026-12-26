from fastapi import APIRouter

from app.api.v1 import alerts, auth, deadlines, departments, documents, search, webhooks

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(departments.router)
api_router.include_router(documents.router)
api_router.include_router(search.router)
api_router.include_router(deadlines.router)
api_router.include_router(webhooks.router)
api_router.include_router(alerts.router)
