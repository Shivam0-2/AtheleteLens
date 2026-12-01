"""Environment-based settings for the local assessment prototype."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv


REPOSITORY_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_POSE_MODEL_PATH = (
    REPOSITORY_ROOT / "ai_engine" / "models" / "pose_landmarker_lite.task"
)
DEFAULT_MAX_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024
DEFAULT_ANNOTATED_VIDEO_DIR = REPOSITORY_ROOT / "backend" / "storage" / "annotated_videos"
DEFAULT_ASSESSMENT_DATABASE_PATH = REPOSITORY_ROOT / "backend" / "storage" / "assessments.sqlite3"
DEFAULT_CORS_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")
PRODUCTION_FRONTEND_ORIGIN = "https://atheletelens-web.vercel.app"
BACKEND_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"


@dataclass(frozen=True)
class Settings:
    """Runtime settings read from the environment when handling a request."""

    pose_model_path: Path
    max_upload_size_bytes: int
    annotated_video_dir: Path = DEFAULT_ANNOTATED_VIDEO_DIR
    cors_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS
    assessment_database_path: Path = DEFAULT_ASSESSMENT_DATABASE_PATH
    database_url: str | None = None
    otp_hmac_secret: str | None = None
    brevo_api_key: str | None = None
    brevo_sender_email: str | None = None
    brevo_sender_name: str = "AthleteLens"
    otp_expiry_seconds: int = 300
    otp_resend_cooldown_seconds: int = 60
    otp_max_attempts: int = 5
    session_expiry_seconds: int = 86400
    session_cookie_name: str = "athletelens_session"
    session_cookie_secure: bool = True
    session_cookie_httponly: bool = True
    session_cookie_samesite: str = "lax"
    groq_api_key: str | None = None
    groq_model: str = DEFAULT_GROQ_MODEL
    groq_timeout_seconds: int = 45
    groq_max_completion_tokens: int = 1200
    coach_max_message_length: int = 4000
    coach_context_assessment_limit: int = 10
    coach_provider_history_messages: int = 20


def _positive_int(name: str, default: int) -> int:
    try:
        result = int(os.getenv(name, str(default)))
    except ValueError as exc:
        raise ValueError(f"{name} must be a positive integer") from exc
    if result < 1:
        raise ValueError(f"{name} must be a positive integer")
    return result


def _boolean(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    normalized = raw.strip().casefold()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name} must be a boolean")


def get_settings() -> Settings:
    """Read and validate AI model path and upload-size environment settings."""
    # Load the backend-local dotenv file independently of the shell's working
    # directory. Existing process environment values intentionally take priority.
    load_dotenv(dotenv_path=BACKEND_ENV_FILE, override=False)
    model_path = Path(
        os.getenv("ATHLETELENS_POSE_MODEL", str(DEFAULT_POSE_MODEL_PATH))
    ).expanduser()
    raw_max_size = os.getenv(
        "ATHLETELENS_MAX_UPLOAD_SIZE_BYTES", str(DEFAULT_MAX_UPLOAD_SIZE_BYTES)
    )
    try:
        max_upload_size = int(raw_max_size)
    except ValueError as exc:
        raise ValueError(
            "ATHLETELENS_MAX_UPLOAD_SIZE_BYTES must be a positive integer"
        ) from exc
    if max_upload_size < 1:
        raise ValueError("ATHLETELENS_MAX_UPLOAD_SIZE_BYTES must be a positive integer")
    output_dir = Path(os.getenv(
        "ATHLETELENS_ANNOTATED_VIDEO_DIR", str(DEFAULT_ANNOTATED_VIDEO_DIR)
    )).expanduser()
    raw_origins = os.getenv("ATHLETELENS_CORS_ORIGINS")
    configured_origins = tuple(dict.fromkeys(
        origin.strip().rstrip("/")
        for origin in raw_origins.split(",")
        if origin.strip()
    )) if raw_origins is not None else DEFAULT_CORS_ORIGINS
    # Keep the deployed frontend available even when the environment variable
    # is set only to local/LAN origins. This is an exact origin, not a wildcard.
    origins = tuple(dict.fromkeys((*configured_origins, PRODUCTION_FRONTEND_ORIGIN)))
    for origin in origins:
        parsed = urlsplit(origin)
        invalid_port = False
        try:
            parsed.port
        except ValueError:
            invalid_port = True
        if (parsed.scheme not in {"http", "https"} or not parsed.netloc
                or not parsed.hostname or "*" in parsed.netloc or invalid_port
                or parsed.path or parsed.query or parsed.fragment or parsed.username
                or parsed.password):
            raise ValueError(
                "ATHLETELENS_CORS_ORIGINS must contain exact http(s) origins; "
                "wildcards, paths, queries and credentials are not allowed"
            )
    database_path = Path(os.getenv(
        "ATHLETELENS_ASSESSMENT_DATABASE", str(DEFAULT_ASSESSMENT_DATABASE_PATH)
    )).expanduser()
    database_url = os.getenv("DATABASE_URL")
    otp_hmac_secret = os.getenv("ATHLETELENS_OTP_HMAC_SECRET")
    cookie_name = os.getenv("ATHLETELENS_SESSION_COOKIE_NAME", "athletelens_session").strip()
    if (not cookie_name or not cookie_name.isascii() or len(cookie_name) > 64
            or not all(c.isalnum() or c in "_-" for c in cookie_name)):
        raise ValueError("ATHLETELENS_SESSION_COOKIE_NAME must be a valid short cookie name")
    cookie_samesite = os.getenv("ATHLETELENS_SESSION_COOKIE_SAMESITE", "lax").strip().casefold()
    if cookie_samesite not in {"lax", "strict", "none"}:
        raise ValueError("ATHLETELENS_SESSION_COOKIE_SAMESITE must be lax, strict, or none")
    cookie_secure = _boolean("ATHLETELENS_SESSION_COOKIE_SECURE", True)
    cookie_httponly = _boolean("ATHLETELENS_SESSION_COOKIE_HTTPONLY", True)
    if not cookie_httponly:
        raise ValueError("AthleteLens session cookies must be HttpOnly")
    if cookie_samesite == "none" and not cookie_secure:
        raise ValueError("SameSite=None requires a Secure session cookie")
    api_key = os.getenv("BREVO_API_KEY")
    sender_email = os.getenv("BREVO_SENDER_EMAIL")
    sender_name = os.getenv("BREVO_SENDER_NAME", "AthleteLens")
    return Settings(
        pose_model_path=model_path,
        max_upload_size_bytes=max_upload_size,
        annotated_video_dir=output_dir,
        cors_origins=origins,
        assessment_database_path=database_path,
        database_url=database_url,
        otp_hmac_secret=otp_hmac_secret,
        brevo_api_key=api_key.strip() if api_key and api_key.strip() else None,
        brevo_sender_email=sender_email.strip() if sender_email and sender_email.strip() else None,
        brevo_sender_name=sender_name.strip() or "AthleteLens",
        otp_expiry_seconds=_positive_int("ATHLETELENS_OTP_EXPIRY_SECONDS", 300),
        otp_resend_cooldown_seconds=_positive_int("ATHLETELENS_OTP_RESEND_COOLDOWN_SECONDS", 60),
        otp_max_attempts=_positive_int("ATHLETELENS_OTP_MAX_ATTEMPTS", 5),
        session_expiry_seconds=_positive_int("ATHLETELENS_SESSION_EXPIRY_SECONDS", 86400),
        session_cookie_name=cookie_name,
        session_cookie_secure=cookie_secure,
        session_cookie_httponly=cookie_httponly,
        session_cookie_samesite=cookie_samesite,
        groq_api_key=(os.getenv("GROQ_API_KEY", "").strip() or None),
        groq_model=os.getenv("GROQ_MODEL", DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL,
        groq_timeout_seconds=_positive_int("GROQ_TIMEOUT_SECONDS", 45),
        groq_max_completion_tokens=_positive_int("GROQ_MAX_COMPLETION_TOKENS", 1200),
        coach_max_message_length=_positive_int("ATHLETELENS_COACH_MAX_MESSAGE_LENGTH", 4000),
        coach_context_assessment_limit=_positive_int("ATHLETELENS_COACH_CONTEXT_ASSESSMENTS", 10),
        coach_provider_history_messages=_positive_int("ATHLETELENS_COACH_PROVIDER_HISTORY_MESSAGES", 20),
    )
