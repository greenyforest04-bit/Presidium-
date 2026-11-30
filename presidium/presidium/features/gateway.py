"""Execute recovered business modules within the existing FastAPI backend.

Only verified Matrix identities enter this interface. No new HTTP service or
alternate authentication provider is introduced. Secrets travel over stdin,
never command arguments or client-visible configuration.

Schema migrations run once per database file, and a long-lived Node worker pool
reuses a warm runtime instead of spawning a process (and reloading the bundle)
on every request. When no pool is running (e.g. direct unit tests) each call
falls back to a single spawned process with identical behavior.
"""
import asyncio
import base64
import hashlib
import io
import json
import logging
import os
from pathlib import Path
from typing import cast

from fastapi import HTTPException, Request, Response

from .store import migrate

log = logging.getLogger("presidium.argon")

_RUNTIME_TIMEOUT = 45
_migrated: set[str] = set()
_pool: "_WorkerPool | None" = None


def product_directory() -> Path:
    return Path((os.environ.get("PRESIDIUM_PRODUCT_DATA_DIR") or ".data/product")).resolve()


def _ensure_schema(database: Path) -> None:
    """Migrate a database file exactly once per process."""
    key = str(database)
    if key in _migrated:
        return
    migrate(database)
    _migrated.add(key)


def _runtime_path() -> Path:
    runtime = Path(__file__).with_name("argon-runtime.mjs")
    if not runtime.is_file():
        raise HTTPException(503, "Run npm run build:argon in presidium/web first.")
    return runtime


def _node_bin() -> str:
    return os.environ.get("PRESIDIUM_NODE_BIN") or "node"


def _config() -> dict:
    config = {k: v for k, v in os.environ.items() if k.startswith(("COMMISSIONKA_", "CAPSULE_")) or k in ("PRESIDIUM_MODERATOR_IDS", "PRESIDIUM_BILLING_WEBHOOK_SECRET")}
    config["MATRIX_PUBLIC_URL"] = (os.environ.get("PRESIDIUM_MATRIX_PUBLIC_URL") or "http://localhost:8008")
    return config


def _payload(area, identity, token, *, method, body, query, headers) -> dict:
    directory = product_directory()
    database = directory / "product.sqlite3"
    return dict(area=area, identity=identity, sessionHash=hashlib.sha256(token.encode()).hexdigest(), database=str(database), mediaDirectory=str(directory / "media"), method=method, body=body or {}, query=query or {}, config=_config(), headers=headers or {})


def _result(result: dict):
    if result["status"] >= 400:
        raise HTTPException(result["status"], result["value"])
    return result["value"]


async def _run_oneshot(payload: dict):
    runtime = _runtime_path()
    try:
        process = await asyncio.create_subprocess_exec(_node_bin(), "--disable-warning=ExperimentalWarning", str(runtime), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    except (FileNotFoundError, PermissionError) as exc:
        raise HTTPException(503, "Node 24 runtime unavailable for the integrated domain module.") from exc
    try:
        stdout, stderr = await asyncio.wait_for(process.communicate(json.dumps(payload).encode()), timeout=_RUNTIME_TIMEOUT)
    except BaseException:
        process.kill()
        await process.wait()
        raise
    if process.returncode:
        raise HTTPException(503, "Domain module failed. Check server logs and Node version (24 required).")
    return _result(json.loads(stdout))


class _Worker:
    """A persistent Node runtime speaking one JSON line per request."""

    def __init__(self, process: asyncio.subprocess.Process):
        self.process = process
        self._stderr = asyncio.create_task(self._drain())

    @classmethod
    async def spawn(cls, runtime: Path) -> "_Worker":
        process = await asyncio.create_subprocess_exec(
            _node_bin(), "--disable-warning=ExperimentalWarning", str(runtime),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            env={**os.environ, "PRESIDIUM_WORKER": "1"},
        )
        return cls(process)

    async def _drain(self) -> None:
        assert self.process.stderr is not None
        try:
            while True:
                line = await self.process.stderr.readline()
                if not line:
                    return
                log.debug("argon worker: %s", line.decode(errors="replace").rstrip())
        except asyncio.CancelledError:
            raise
        except Exception:
            return

    async def request(self, payload: dict) -> dict:
        assert self.process.stdin is not None and self.process.stdout is not None
        self.process.stdin.write((json.dumps(payload) + "\n").encode())
        await self.process.stdin.drain()
        line = await asyncio.wait_for(self.process.stdout.readline(), timeout=_RUNTIME_TIMEOUT)
        if not line:
            raise ConnectionError("argon worker closed the connection")
        return cast(dict, json.loads(line))

    async def close(self) -> None:
        self._stderr.cancel()
        try:
            if self.process.stdin and not self.process.stdin.is_closing():
                self.process.stdin.close()
        except Exception:
            pass
        try:
            await asyncio.wait_for(self.process.wait(), timeout=5)
        except Exception:
            try:
                self.process.kill()
            except ProcessLookupError:
                pass
            await self.process.wait()


class _WorkerPool:
    def __init__(self, size: int):
        self.size = max(1, size)
        self.runtime = _runtime_path()
        self._idle: asyncio.Queue[_Worker] = asyncio.Queue()

    async def start(self) -> None:
        for _ in range(self.size):
            self._idle.put_nowait(await _Worker.spawn(self.runtime))

    async def execute(self, payload: dict):
        worker = await self._idle.get()
        try:
            result = await worker.request(payload)
        except BaseException:
            await worker.close()
            try:
                self._idle.put_nowait(await _Worker.spawn(self.runtime))
            except Exception:
                log.exception("failed to replace argon worker")
            raise
        self._idle.put_nowait(worker)
        return _result(result)

    async def shutdown(self) -> None:
        while not self._idle.empty():
            await self._idle.get_nowait().close()


async def startup() -> None:
    """Migrate the store once and warm the worker pool. Tolerant of failures."""
    global _pool
    database = product_directory() / "product.sqlite3"
    database.parent.mkdir(parents=True, exist_ok=True)
    try:
        await asyncio.to_thread(_ensure_schema, database)
    except Exception:
        log.exception("product schema migration failed at startup")
    try:
        size = int(os.environ.get("PRESIDIUM_WORKER_POOL") or min(4, os.cpu_count() or 1))
        pool = _WorkerPool(size)
        await pool.start()
    except Exception:
        log.exception("argon worker pool unavailable; using per-request processes")
        return
    _pool = pool
    log.info("argon worker pool started with %d worker(s)", pool.size)


async def shutdown() -> None:
    global _pool
    pool, _pool = _pool, None
    if pool is not None:
        await pool.shutdown()


async def execute(area: str, identity: dict, token: str, *, method="GET", body=None, query=None, headers=None):
    payload = _payload(area, identity, token, method=method, body=body, query=query, headers=headers)
    await asyncio.to_thread(_ensure_schema, Path(payload["database"]))
    if _pool is not None:
        try:
            return await _pool.execute(payload)
        except HTTPException:
            raise
        except Exception:
            log.exception("argon worker pool failed; retrying with one-shot process")
    return await _run_oneshot(payload)


async def handle(request: Request, area: str, identity: dict, token: str, *, media: bool = False):
    query = dict(request.query_params)
    if media:
        query["media"] = "1"
    if request.method == "GET":
        value = await execute(area, identity, token, query=query)
        if "binary" in value:
            return Response(base64.b64decode(value["binary"]), media_type=value["mime"], headers={"X-Content-Type-Options":"nosniff", "Cache-Control":"no-store", "Content-Security-Policy":"default-src 'none'"})
        return value
    maximum = 25 * 1024 * 1024 if query.get("media") else 200_000
    parts = bytearray()
    async for chunk in request.stream():
        parts.extend(chunk)
        if len(parts) > maximum:
            raise HTTPException(413, "Request too large")
    if query.get("media"):
        data = bytes(parts)
        mime = request.headers.get("content-type", "").split(";")[0]
        if area == "marketplace":
            from PIL import Image
            try:
                with Image.open(io.BytesIO(data)) as image:
                    maximum_dimension = 1600 if query.get("variant", "full") == "full" else 384
                    if image.format != "WEBP" or max(image.size) > maximum_dimension or getattr(image, "n_frames", 1) != 1:
                        raise ValueError("WebP size/animation")
                    # Metadata is removed; output is deterministic for request replay.
                    output = io.BytesIO()
                    image.convert("RGB").save(output, "WEBP", quality=85)
                    data = output.getvalue()
            except Exception as exc:
                raise HTTPException(415, "Expected a valid WebP photo within the dimension limit") from exc
        body = dict(bytes=base64.b64encode(data).decode(), mime=mime, kind=query.get("kind", "image"), name=query.get("name", "media"))
    else:
        try:
            body = json.loads(parts)
        except (ValueError, UnicodeError) as exc:
            raise HTTPException(400, "Invalid JSON") from exc
    return await execute(area, identity, token, method=request.method, body=body, query=query)
