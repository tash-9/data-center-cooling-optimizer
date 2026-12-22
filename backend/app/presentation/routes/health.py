from fastapi import APIRouter

from app import VERSION

router = APIRouter()


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "version": VERSION}
