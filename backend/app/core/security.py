from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from base64 import urlsafe_b64decode, urlsafe_b64encode


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000)
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return hmac.compare_digest(candidate, digest)


def create_token(username: str, role: str, secret: str, ttl_seconds: int = 8 * 3600) -> str:
    payload = {"sub": username, "role": role, "exp": int(time.time()) + ttl_seconds}
    raw = urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode()
    signature = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return f"{raw}.{signature}"


def parse_token(token: str, secret: str) -> dict:
    try:
        raw, signature = token.split(".", 1)
    except ValueError as exc:
        raise ValueError("invalid token") from exc
    expected = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected):
        raise ValueError("invalid token")
    payload = json.loads(urlsafe_b64decode(raw.encode()).decode())
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("token expired")
    return payload
