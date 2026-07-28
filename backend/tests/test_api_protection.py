import asyncio
import json

from app.middleware.protection import ApiProtectionMiddleware


def _run_request(middleware, *, path="/api/test", body=b"", headers=None):
    sent = []
    incoming = [{"type": "http.request", "body": body, "more_body": False}]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": headers or [],
        "client": ("192.0.2.10", 12345),
        "server": ("test", 80),
    }

    async def receive():
        return incoming.pop(0) if incoming else {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    asyncio.run(middleware(scope, receive, send))
    return sent


async def _ok_app(scope, receive, send):
    await receive()
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"{}"})


def test_rejects_body_without_relying_on_content_length():
    middleware = ApiProtectionMiddleware(
        _ok_app,
        max_body_bytes=4,
        general_limit=100,
        auth_limits={},
    )
    sent = _run_request(middleware, body=b"12345")
    assert sent[0]["status"] == 413


def test_rate_limit_and_security_headers():
    middleware = ApiProtectionMiddleware(
        _ok_app,
        max_body_bytes=100,
        general_limit=1,
        auth_limits={},
    )
    first = _run_request(middleware)
    second = _run_request(middleware)

    assert first[0]["status"] == 200
    assert (b"x-content-type-options", b"nosniff") in first[0]["headers"]
    assert second[0]["status"] == 429
    payload = json.loads(second[1]["body"])
    assert payload["detail"] == "请求过于频繁，请稍后再试"
