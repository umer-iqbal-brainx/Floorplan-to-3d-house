"""HTTP views: GLB upload (admin only) and a small info endpoint."""

from __future__ import annotations

from http import HTTPStatus
import logging
from pathlib import Path

from aiohttp import BodyPartReader, web

from homeassistant.components.http import KEY_HASS_USER, HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS

from .const import (
    DOMAIN,
    INFO_URL,
    MAX_UPLOAD_BYTES,
    MODEL_FILENAME,
    UPLOAD_URL,
    WWW_SUBDIR,
)
from .storage import (
    InvalidGlbError,
    InvalidProjectIdError,
    resolve_project_dir,
    validate_glb,
    write_model_atomic,
)

_LOGGER = logging.getLogger(__name__)

CHUNK = 64 * 1024
# Room for multipart boundaries and the project_id field on top of the GLB.
REQUEST_OVERHEAD = 64 * 1024
MAX_FIELD_BYTES = 256


class PayloadTooLargeError(Exception):
    """Request is over the size budget."""


class BadRequestError(ValueError):
    """Malformed request."""


class _Budget:
    """Byte budget shared by every part of one request."""

    def __init__(self, limit: int) -> None:
        self.left = limit

    def take(self, n: int) -> None:
        self.left -= n
        if self.left < 0:
            raise PayloadTooLargeError


async def _read_limited(stream, limit: int, budget: _Budget) -> bytes | None:
    """Read a stream (request.content or a multipart part).

    Returns None if the stream is longer than `limit` (the rest is left unread).
    Raises PayloadTooLargeError if the whole request goes over `budget`.
    """
    read = stream.read_chunk if isinstance(stream, BodyPartReader) else stream.read
    buf = bytearray()
    while chunk := await read(CHUNK):
        budget.take(len(chunk))
        buf.extend(chunk)
        if len(buf) > limit:
            return None
    return bytes(buf)


def is_loaded(hass: HomeAssistant) -> bool:
    """True while YAML setup or a config entry has the integration loaded."""
    data = hass.data.get(DOMAIN)
    return bool(data and data["sources"])


async def _parse_request(request: web.Request) -> tuple[str | None, bytes]:
    """Return (project_id, glb bytes) from a multipart or raw body request.

    Multipart: fields `project_id` (text) and `file` (the GLB).
    Raw body: `?project_id=...` query parameter, GLB as the body.
    The body is streamed so HA's 16 MB client_max_size does not apply; our own limit does.
    """
    budget = _Budget(MAX_UPLOAD_BYTES + REQUEST_OVERHEAD)
    if request.content_length is not None and request.content_length > budget.left:
        raise PayloadTooLargeError

    if request.content_type != "multipart/form-data":
        data = await _read_limited(request.content, MAX_UPLOAD_BYTES, budget)
        if data is None:
            raise PayloadTooLargeError
        return request.query.get("project_id"), data

    project_id: str | None = None
    data = None
    reader = await request.multipart()
    while (part := await reader.next()) is not None:
        if not isinstance(part, BodyPartReader):
            raise BadRequestError("nested multipart is not supported")
        if part.name == "project_id":
            raw = await _read_limited(part, MAX_FIELD_BYTES, budget)
            if raw is None:
                raise BadRequestError("project_id too long")
            project_id = raw.decode("utf-8", errors="replace")
        elif part.name == "file":
            if data is not None:
                raise BadRequestError("only one file part is allowed")
            data = await _read_limited(part, MAX_UPLOAD_BYTES, budget)
            if data is None:
                raise PayloadTooLargeError
        else:
            # unknown fields are ignored but may only be small
            if await _read_limited(part, MAX_FIELD_BYTES, budget) is None:
                raise PayloadTooLargeError
    return project_id, data or b""


def _store(www_dir: str, project_id: str | None, data: bytes) -> str:
    """Validate and write. Runs in the executor (path resolution touches the filesystem)."""
    target_dir: Path = resolve_project_dir(www_dir, project_id)
    validate_glb(data)
    _path, sha256 = write_model_atomic(target_dir, data)
    return sha256


class Floorplan3dUploadView(HomeAssistantView):
    """POST a GLB, stored at /config/www/floorplan3d/<project_id>/home.glb."""

    url = UPLOAD_URL
    name = "api:floorplan3d_push:upload"
    requires_auth = True
    # False = CORS only for http.cors_allowed_origins. True would mean any origin ("*").
    cors_allowed = False

    async def post(self, request: web.Request) -> web.Response:
        """Handle the upload."""
        hass = request.app[KEY_HASS]
        if not is_loaded(hass):
            return self.json_message("Integration not loaded", HTTPStatus.NOT_FOUND)
        user = request[KEY_HASS_USER]
        if not user.is_admin:
            return self.json_message("Admin user required", HTTPStatus.FORBIDDEN)

        try:
            project_id, data = await _parse_request(request)
        except PayloadTooLargeError:
            return self.json_message(
                f"Upload larger than {MAX_UPLOAD_BYTES} bytes", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
            )
        except BadRequestError as err:
            return self.json_message(str(err), HTTPStatus.BAD_REQUEST)

        try:
            sha256 = await hass.async_add_executor_job(
                _store, hass.config.path("www"), project_id, data
            )
        except (InvalidProjectIdError, InvalidGlbError) as err:
            return self.json_message(str(err), HTTPStatus.BAD_REQUEST)
        except OSError:
            _LOGGER.exception("Could not write model for project %s", project_id)
            return self.json_message("Could not write file", HTTPStatus.INTERNAL_SERVER_ERROR)

        local_path = f"/local/{WWW_SUBDIR}/{project_id}/{MODEL_FILENAME}"
        version = sha256[:12]
        _LOGGER.info("Stored %s (%d bytes) for project %s", MODEL_FILENAME, len(data), project_id)
        return self.json(
            {
                "project_id": project_id,
                "path": local_path,
                # /local is served with a 31 day Cache-Control, so clients should use `url`.
                "url": f"{local_path}?v={version}",
                "version": version,
                "size": len(data),
                "sha256": sha256,
            }
        )


class Floorplan3dInfoView(HomeAssistantView):
    """GET basic info so a client can check the integration is installed."""

    url = INFO_URL
    name = "api:floorplan3d_push:info"
    requires_auth = True
    cors_allowed = False

    async def get(self, request: web.Request) -> web.Response:
        """Return version and limits."""
        if not is_loaded(request.app[KEY_HASS]):
            return self.json_message("Integration not loaded", HTTPStatus.NOT_FOUND)
        user = request[KEY_HASS_USER]
        return self.json(
            {
                "integration": DOMAIN,
                "max_upload_bytes": MAX_UPLOAD_BYTES,
                "upload_url": UPLOAD_URL,
                "is_admin": user.is_admin,
            }
        )
