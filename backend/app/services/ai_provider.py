"""Provider-neutral interface and sanitized provider failure types."""

from __future__ import annotations

from typing import Protocol


class AIProviderError(Exception):
    """Safe-to-classify AI provider failure; contains no provider response body."""


class AIProviderRateLimitError(AIProviderError):
    pass


class AIProviderTimeoutError(AIProviderError):
    pass


class AIProviderUnavailableError(AIProviderError):
    pass


class AIProvider(Protocol):
    def generate(self, *, system_prompt: str, messages: list[dict[str, str]]) -> str:
        """Generate one assistant turn from trusted system context and chat history."""

