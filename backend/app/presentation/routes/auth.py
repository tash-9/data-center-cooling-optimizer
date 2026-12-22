from fastapi import APIRouter, HTTPException, Request

from app.core.security import create_token, verify_password
from app.presentation.schemas import LoginRequest, LoginResponse

router = APIRouter()


@router.post("/auth/login", response_model=LoginResponse)
def login(body: LoginRequest, request: Request) -> LoginResponse:
    container = request.app.state.container
    user = container.users.find(body.username)
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="invalid credentials")
    token = create_token(user.username, user.role, container.config.token_secret)
    return LoginResponse(token=token, role=user.role, username=user.username)
