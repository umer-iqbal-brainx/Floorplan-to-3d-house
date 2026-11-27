"""Path validation, GLB header check and atomic write."""

import os
from pathlib import Path

import pytest

from custom_components.floorplan3d_push.storage import (
    InvalidGlbError,
    InvalidProjectIdError,
    resolve_project_dir,
    validate_glb,
    write_model_atomic,
)

from .conftest import make_glb


@pytest.mark.parametrize("pid", ["abc", "a1_b-2", "x" * 64, "-", "_"])
def test_valid_ids(tmp_path: Path, pid: str) -> None:
    target = resolve_project_dir(tmp_path, pid)
    assert target == tmp_path.resolve() / "floorplan3d" / pid


@pytest.mark.parametrize(
    "pid",
    [
        "",
        ".",
        "..",
        "../etc",
        "a/b",
        "a\\b",
        "/abs",
        "ABC",
        "a b",
        "a.b",
        "abc\n",
        "abc\x00",
        "x" * 65,
        "%2e%2e",
        "é",
        None,
        123,
        ["a"],
    ],
)
def test_invalid_ids(tmp_path: Path, pid: object) -> None:
    with pytest.raises(InvalidProjectIdError):
        resolve_project_dir(tmp_path, pid)


def test_symlinked_project_dir_outside_is_rejected(tmp_path: Path) -> None:
    www = tmp_path / "www"
    outside = tmp_path / "outside"
    (www / "floorplan3d").mkdir(parents=True)
    outside.mkdir()
    os.symlink(outside, www / "floorplan3d" / "evil")
    with pytest.raises(InvalidProjectIdError):
        resolve_project_dir(www, "evil")


def test_symlinked_base_dir_outside_is_rejected(tmp_path: Path) -> None:
    www = tmp_path / "www"
    outside = tmp_path / "outside"
    www.mkdir()
    outside.mkdir()
    os.symlink(outside, www / "floorplan3d")
    with pytest.raises(InvalidProjectIdError):
        resolve_project_dir(www, "ok")


def test_symlinked_www_is_followed(tmp_path: Path) -> None:
    """/config/www itself may be a symlink (e.g. a mounted volume); that is allowed."""
    real = tmp_path / "real_www"
    real.mkdir()
    os.symlink(real, tmp_path / "www")
    assert resolve_project_dir(tmp_path / "www", "p1") == real.resolve() / "floorplan3d" / "p1"


def test_validate_glb_ok() -> None:
    validate_glb(make_glb())


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"glTF",
        b"NOPE" + make_glb()[4:],
        make_glb()[:4] + (1).to_bytes(4, "little") + make_glb()[8:],
        make_glb() + b"extra",
    ],
)
def test_validate_glb_rejects(data: bytes) -> None:
    with pytest.raises(InvalidGlbError):
        validate_glb(data)


def test_write_atomic_creates_and_replaces(tmp_path: Path) -> None:
    target = tmp_path / "floorplan3d" / "p1"
    path, sha1 = write_model_atomic(target, b"first")
    assert path.read_bytes() == b"first"
    assert oct(path.stat().st_mode & 0o777) == oct(0o644)
    path2, sha2 = write_model_atomic(target, b"second")
    assert path2 == path
    assert path.read_bytes() == b"second"
    assert sha1 != sha2
    # no temp files left behind
    assert sorted(p.name for p in target.iterdir()) == ["home.glb"]


def test_write_atomic_cleans_temp_on_failure(tmp_path: Path, monkeypatch) -> None:
    target = tmp_path / "p1"

    def boom(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        write_model_atomic(target, b"data")
    assert list(target.iterdir()) == []
