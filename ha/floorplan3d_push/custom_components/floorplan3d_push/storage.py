"""Path validation and atomic file writes. No Home Assistant imports, so it is easy to test."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import struct
import tempfile

from .const import MAX_PROJECT_ID_LEN, MODEL_FILENAME, WWW_SUBDIR

PROJECT_ID_RE = re.compile(rf"[a-z0-9_-]{{1,{MAX_PROJECT_ID_LEN}}}")

GLB_MAGIC = b"glTF"
GLB_HEADER_LEN = 12


class InvalidProjectIdError(ValueError):
    """project_id is malformed or resolves outside the allowed folder."""


class InvalidGlbError(ValueError):
    """Payload is not a binary glTF 2.0 file."""


def resolve_project_dir(www_dir: str | os.PathLike[str], project_id: object) -> Path:
    """Return the resolved folder for a project, or raise InvalidProjectIdError.

    The folder must be a direct child of <www>/floorplan3d, and <www>/floorplan3d must be
    a direct child of <www>, after resolving symlinks.
    """
    if not isinstance(project_id, str) or not PROJECT_ID_RE.fullmatch(project_id):
        raise InvalidProjectIdError("project_id must match [a-z0-9_-]{1,64}")

    www = Path(www_dir).resolve()
    base = (www / WWW_SUBDIR).resolve()
    if base.parent != www or base.name != WWW_SUBDIR:
        raise InvalidProjectIdError(f"{WWW_SUBDIR} folder resolves outside www")

    target = (base / project_id).resolve()
    if target.parent != base or target.name != project_id:
        raise InvalidProjectIdError("project_id resolves outside the allowed folder")
    return target


def validate_glb(data: bytes) -> None:
    """Check the 12 byte GLB header: magic, version 2, declared length matches."""
    if len(data) < GLB_HEADER_LEN:
        raise InvalidGlbError("file too short for a GLB header")
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != GLB_MAGIC:
        raise InvalidGlbError("missing glTF magic (not a binary .glb)")
    if version != 2:
        raise InvalidGlbError(f"unsupported glTF version {version}")
    if length != len(data):
        raise InvalidGlbError("GLB header length does not match payload size")


def write_model_atomic(target_dir: Path, data: bytes) -> tuple[Path, str]:
    """Write data to <target_dir>/home.glb via temp file + rename. Returns (path, sha256)."""
    target_dir.mkdir(parents=True, exist_ok=True)
    final = target_dir / MODEL_FILENAME
    fd, tmp_name = tempfile.mkstemp(dir=target_dir, prefix=f".{MODEL_FILENAME}.", suffix=".tmp")
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, 0o644)
        os.replace(tmp, final)
    finally:
        tmp.unlink(missing_ok=True)
    return final, hashlib.sha256(data).hexdigest()
