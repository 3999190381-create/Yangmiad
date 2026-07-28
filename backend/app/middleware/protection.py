from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class _SlidingWindowLimiter:
    def __init__(self) -> None:
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._last_cleanup = 0.0

    def check(self, key: str, *, limit: int, window_seconds: int) -> int | None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            events = self._events[key]
            while events and events[0] <= cutoff:
                events.popleft()
            if len(events) >= limit:
                return max(1, int(window_seconds - (now - events[0])) + 1)
            events.append(now)

            if now - self._last_cleanup >= window_seconds:
                self._last_cleanup = now
                stale = [bucket for bucket, values in self._events.items() if not values or values[-1] <= cutoff]
                for bucket in stale:
                    self._events.pop(bucket, None)
        return None


class ApiProtectionMiddleware:
    """Bound request size and blunt abusive request bursts before route handling."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        max_body_bytes: int,
        general_limit: int,
        auth_limits: dict[str, int],
        window_seconds: int = 60,
    ) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.general_limit = general_limit
        self.auth_limits = auth_limits
        self.window_seconds = window_seconds
        self.limiter = _SlidingWindowLimiter()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers") or [])
        content_length = headers.get(b"content-length")
        if content_length:
            try:
                too_large = int(content_length) > self.max_body_bytes
            except ValueError:
                too_large = True
            if too_large:
                await self._reject(scope, receive, send, 413, "请求内容过大")
                return

        client = scope.get("client")
        client_ip = client[0] if client else "unknown"
        retry_after = self.limiter.check(
            f"general:{client_ip}",
            limit=self.general_limit,
            window_seconds=self.window_seconds,
        )

        path = str(scope.get("path") or "")
        auth_limit = self.auth_limits.get(path)
        if retry_after is None and auth_limit is not None:
            retry_after = self.limiter.check(
                f"auth:{path}:{client_ip}",
                limit=auth_limit,
                window_seconds=self.window_seconds,
            )
        if retry_after is not None:
            await self._reject(
                scope,
                receive,
                send,
                429,
                "请求过于频繁，请稍后再试",
                retry_after=retry_after,
            )
            return

        method = str(scope.get("method") or "GET").upper()
        if method in {"POST", "PUT", "PATCH"}:
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                if message["type"] != "http.request":
                    continue
                body.extend(message.get("body") or b"")
                if len(body) > self.max_body_bytes:
                    await self._reject(scope, receive, send, 413, "请求内容过大")
                    return
                if not message.get("more_body", False):
                    break

            delivered = False

            async def replay_body() -> Message:
                nonlocal delivered
                if delivered:
                    return {"type": "http.disconnect"}
                delivered = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            receive = replay_body

        async def send_with_security_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                response_headers = list(message.get("headers") or [])
                response_headers.extend(
                    [
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                        (b"referrer-policy", b"no-referrer"),
                    ]
                )
                message["headers"] = response_headers
            await send(message)

        await self.app(scope, receive, send_with_security_headers)

    @staticmethod
    async def _reject(
        scope: Scope,
        receive: Receive,
        send: Send,
        status_code: int,
        detail: str,
        *,
        retry_after: int | None = None,
    ) -> None:
        headers = {"Retry-After": str(retry_after)} if retry_after is not None else None
        response = JSONResponse({"detail": detail}, status_code=status_code, headers=headers)
        await response(scope, receive, send)
