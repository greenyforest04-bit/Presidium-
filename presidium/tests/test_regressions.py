"""Regression tests for the authenticated Matrix gateway."""

import json

import pytest
from aiohttp import web
from presidium.core.messaging.matrix_transport import MatrixTransport, MatrixTransportConfig


async def asgi_request(app, path, data, token=None):
    body = json.dumps(data).encode()
    headers = [(b"content-type", b"application/json")]
    if token:
        headers.append((b"authorization", f"Bearer {token}".encode()))
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": headers,
        "server": ("test", 80),
        "client": ("127.0.0.1", 1),
        "root_path": "",
    }
    messages = []

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(message):
        messages.append(message)

    await app(scope, receive, send)
    status = next(m["status"] for m in messages if m["type"] == "http.response.start")
    content = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
    return status, json.loads(content)


@pytest.mark.asyncio
async def test_gateway_authentication_room_isolation_and_encrypted_submission(monkeypatch):
    import presidium.api as api

    alice, bob = "@alice:local", "@bob:local"
    members = [alice, bob]
    sent = []
    encrypted = {
        "algorithm": "m.megolm.v1.aes-sha2",
        "sender_key": "sender",
        "session_id": "session",
        "device_id": "DEVICE",
        "ciphertext": "ciphertext",
    }

    async def matrix(request):
        if request.headers.get("Authorization") != "Bearer valid":
            return web.json_response({"errcode": "M_UNKNOWN_TOKEN"}, status=401)
        if request.path.endswith("whoami"):
            return web.json_response({"user_id": alice, "device_id": "DEVICE"})
        if request.path.endswith("/state"):
            return web.json_response(
                [
                    {
                        "type": "m.room.encryption",
                        "state_key": "",
                        "content": {"algorithm": encrypted["algorithm"]},
                    }
                ]
                + [
                    {"type": "m.room.member", "state_key": user, "content": {"membership": "join"}}
                    for user in members
                ]
            )
        if "state/m.room.encryption" in request.path:
            return web.json_response({"algorithm": encrypted["algorithm"]})
        if "/send/m.room.encrypted/" in request.path:
            sent.append(await request.json())
            return web.json_response({"event_id": "$actual_server_event"})
        return web.json_response({"errcode": "M_UNRECOGNIZED"}, status=404)

    upstream = web.Application()
    upstream.router.add_route("*", "/{path:.*}", matrix)
    runner = web.AppRunner(upstream)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    monkeypatch.setattr(
        api,
        "transport",
        lambda token="": MatrixTransport(
            MatrixTransportConfig(homeserver_url=f"http://127.0.0.1:{port}", access_token=token)
        ),
    )
    payload = {"room_id": "!room:local", "recipient": bob, "encrypted_content": encrypted}
    try:
        assert (await asgi_request(api.app, "/v1/messaging/direct", payload))[0] == 401
        assert (await asgi_request(api.app, "/v1/messaging/direct", payload, "invalid"))[0] == 401
        assert (
            await asgi_request(
                api.app,
                "/v1/messaging/direct",
                {**payload, "sender": "mallory", "text": "plaintext"},
                "valid",
            )
        )[0] == 422
        assert (
            await asgi_request(
                api.app,
                "/v1/messaging/direct",
                {**payload, "encrypted_content": {"body": "plaintext"}},
                "valid",
            )
        )[0] == 400
        status, result = await asgi_request(api.app, "/v1/messaging/direct", payload, "valid")
        assert status == 200 and result["event_id"] == "$actual_server_event"
        assert sent == [encrypted]
        members.append("@eve:local")
        assert (await asgi_request(api.app, "/v1/messaging/direct", payload, "valid"))[0] == 400
        assert sent == [encrypted]
    finally:
        await runner.cleanup()
