"""GroqCloud chat-completions provider implementation."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import Depends

from app.core.config import Settings, get_settings
from app.services.ai_provider import (
    AIProvider,
    AIProviderRateLimitError,
    AIProviderTimeoutError,
    AIProviderUnavailableError,
)

GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqChatProvider(AIProvider):
    def __init__(self, api_key: str, model: str, timeout_seconds: int = 45, max_completion_tokens: int = 1200) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout_seconds = timeout_seconds
        self._max_completion_tokens = max_completion_tokens

    def generate(self, *, system_prompt: str, messages: list[dict[str, str]]) -> str:
        request_messages = [{"role": "system", "content": system_prompt}, *messages]
        try:
            response = httpx.post(
                GROQ_CHAT_COMPLETIONS_URL,
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self._model,
                    "messages": request_messages,
                    "stream": False,
                    "max_completion_tokens": self._max_completion_tokens,
                },
                timeout=self._timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError from exc
        except httpx.HTTPError as exc:
            raise AIProviderUnavailableError from exc

        if response.status_code == 429:
            raise AIProviderRateLimitError
        if response.status_code >= 400:
            raise AIProviderUnavailableError
        try:
            payload: Any = response.json()
            content = payload["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise AIProviderUnavailableError from exc
        if not isinstance(content, str) or not content.strip():
            raise AIProviderUnavailableError
        return content.strip()


def get_ai_provider(settings: Settings = Depends(get_settings)) -> AIProvider | None:
    """Return the configured provider, or ``None`` when server configuration is absent."""
    if not settings.groq_api_key:
        return None
    return GroqChatProvider(
        settings.groq_api_key,
        settings.groq_model,
        settings.groq_timeout_seconds,
        settings.groq_max_completion_tokens,
    )

