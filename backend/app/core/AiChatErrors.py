"""Classify AI provider failures without exposing provider messages or chat content."""

from dataclasses import dataclass

import httpx
from openai import APIConnectionError, APIStatusError, APITimeoutError
from pydantic import ValidationError

AI_ERROR_HEADER = "X-AI-Error-Code"


@dataclass(frozen=True)
class AiFailure:
    code: str
    status_code: int
    detail: str


TIMEOUT = AiFailure("TIMEOUT", 504, "AI provider timed out.")
AUTH = AiFailure("PROVIDER_AUTH", 502, "AI provider rejected the server's credentials.")
QUOTA = AiFailure("PROVIDER_QUOTA", 502, "AI provider quota or balance is exhausted.")
RATE_LIMIT = AiFailure("PROVIDER_RATE_LIMIT", 502, "AI provider is rate limiting requests.")
REJECTED = AiFailure("PROVIDER_REJECTED", 502, "AI provider rejected the request.")
UNAVAILABLE = AiFailure("PROVIDER_UNAVAILABLE", 502, "AI provider is unavailable.")
INVALID_REPLY = AiFailure("INVALID_REPLY", 502, "AI provider could not generate a valid reply.")
INTERNAL = AiFailure("INTERNAL", 502, "AI reply could not be generated.")

# Error codes carried by streamed Responses events.
STREAM_FAILURES = {
    "insufficient_quota": QUOTA,
    "rate_limit_exceeded": RATE_LIMIT,
    "server_error": UNAVAILABLE,
}


class AiProviderError(Exception):
    """A failure reported inside a provider response instead of an HTTP status."""

    def __init__(self, provider_code: str | None):
        super().__init__("AI provider reported an error.")
        self.failure = STREAM_FAILURES.get(provider_code or "", REJECTED)


def classify_ai_error(exc: Exception) -> AiFailure:
    if isinstance(exc, AiProviderError):
        return exc.failure
    if isinstance(exc, TimeoutError | APITimeoutError | httpx.TimeoutException):
        return TIMEOUT
    if isinstance(exc, APIStatusError):
        if exc.status_code in (401, 403):
            return AUTH
        if exc.status_code == 402 or exc.code == "insufficient_quota":
            return QUOTA
        if exc.status_code == 429:
            return RATE_LIMIT
        return UNAVAILABLE if exc.status_code >= 500 else REJECTED
    if isinstance(exc, APIConnectionError | httpx.TransportError):
        return UNAVAILABLE
    if isinstance(exc, ValidationError | ValueError):
        return INVALID_REPLY
    return INTERNAL
