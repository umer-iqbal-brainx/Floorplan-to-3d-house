"""HTTP view tests against a real (test) Home Assistant instance."""

from http import HTTPStatus
from pathlib import Path

from aiohttp import FormData
import pytest

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from custom_components.floorplan3d_push.const import DOMAIN, MAX_UPLOAD_BYTES, UPLOAD_URL

from .conftest import make_glb


@pytest.fixture
async def setup_integration(hass: HomeAssistant, tmp_path: Path) -> Path:
    """Point the config dir at tmp_path and load the integration via YAML."""
    hass.config.config_dir = str(tmp_path)
    (tmp_path / "www").mkdir()
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {}})
    await hass.async_block_till_done()
    return tmp_path


async def test_raw_upload(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    glb = make_glb()
    resp = await client.post(
        f"{UPLOAD_URL}?project_id=house_1",
        data=glb,
        headers={"Content-Type": "model/gltf-binary"},
    )
    assert resp.status == HTTPStatus.OK, await resp.text()
    body = await resp.json()
    assert body["path"] == "/local/floorplan3d/house_1/home.glb"
    assert body["url"].startswith("/local/floorplan3d/house_1/home.glb?v=")
    assert body["size"] == len(glb)
    assert (setup_integration / "www/floorplan3d/house_1/home.glb").read_bytes() == glb


async def test_multipart_upload_and_replace(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    versions = []
    for n in (10, 30):
        form = FormData()
        form.add_field("project_id", "p2")
        form.add_field("file", make_glb(n), filename="home.glb", content_type="model/gltf-binary")
        resp = await client.post(UPLOAD_URL, data=form)
        assert resp.status == HTTPStatus.OK, await resp.text()
        versions.append((await resp.json())["version"])
    assert versions[0] != versions[1]
    stored = setup_integration / "www/floorplan3d/p2"
    assert sorted(p.name for p in stored.iterdir()) == ["home.glb"]
    assert stored.joinpath("home.glb").read_bytes() == make_glb(30)


@pytest.mark.parametrize("pid", ["../x", "..", "A", "a/b", "", "a%2Fb"])
async def test_bad_project_id(hass, hass_client, setup_integration: Path, pid: str) -> None:
    client = await hass_client()
    resp = await client.post(UPLOAD_URL, params={"project_id": pid}, data=make_glb())
    assert resp.status == HTTPStatus.BAD_REQUEST
    assert not (setup_integration / "www/floorplan3d").exists() or not any(
        (setup_integration / "www/floorplan3d").iterdir()
    )


async def test_missing_project_id(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    resp = await client.post(UPLOAD_URL, data=make_glb())
    assert resp.status == HTTPStatus.BAD_REQUEST


async def test_not_a_glb(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    resp = await client.post(UPLOAD_URL, params={"project_id": "p"}, data=b"<html>")
    assert resp.status == HTTPStatus.BAD_REQUEST


async def test_too_large(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    resp = await client.post(
        UPLOAD_URL, params={"project_id": "p"}, data=make_glb(MAX_UPLOAD_BYTES)
    )
    assert resp.status == HTTPStatus.REQUEST_ENTITY_TOO_LARGE


async def test_over_ha_default_body_limit_is_accepted(hass, hass_client, setup_integration):
    """HA's client_max_size is 16 MB; streaming lets 18 MB through."""
    client = await hass_client()
    glb = make_glb(18 * 1024 * 1024)
    resp = await client.post(UPLOAD_URL, params={"project_id": "big"}, data=glb)
    assert resp.status == HTTPStatus.OK, await resp.text()


async def test_requires_auth(hass, hass_client_no_auth, setup_integration: Path) -> None:
    client = await hass_client_no_auth()
    resp = await client.post(UPLOAD_URL, params={"project_id": "p"}, data=make_glb())
    assert resp.status == HTTPStatus.UNAUTHORIZED


async def test_non_admin_forbidden(
    hass, hass_client, hass_read_only_access_token, setup_integration: Path
) -> None:
    client = await hass_client(hass_read_only_access_token)
    resp = await client.post(UPLOAD_URL, params={"project_id": "p"}, data=make_glb())
    assert resp.status == HTTPStatus.FORBIDDEN
    assert not (setup_integration / "www/floorplan3d").exists()


async def test_info(hass, hass_client, setup_integration: Path) -> None:
    client = await hass_client()
    resp = await client.get("/api/floorplan3d_push/info")
    assert resp.status == HTTPStatus.OK
    assert (await resp.json())["max_upload_bytes"] == MAX_UPLOAD_BYTES


async def test_cors_preflight_for_allowed_origin(hass, hass_client_no_auth, tmp_path: Path):
    """The view opts into HA's configured CORS (http.cors_allowed_origins)."""
    hass.config.config_dir = str(tmp_path)
    origin = "http://localhost:5180"
    assert await async_setup_component(hass, "http", {"http": {"cors_allowed_origins": [origin]}})
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {}})
    client = await hass_client_no_auth()
    resp = await client.options(
        UPLOAD_URL,
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert resp.status == HTTPStatus.OK
    assert resp.headers["Access-Control-Allow-Origin"] == origin

    resp = await client.options(
        UPLOAD_URL,
        headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "Access-Control-Allow-Origin" not in resp.headers


async def test_multipart_long_project_id_is_400(hass, hass_client, setup_integration: Path):
    client = await hass_client()
    form = FormData()
    form.add_field("project_id", "a" * 300)
    form.add_field("file", make_glb(), filename="home.glb", content_type="model/gltf-binary")
    resp = await client.post(UPLOAD_URL, data=form)
    assert resp.status == HTTPStatus.BAD_REQUEST


async def test_multipart_two_files_is_400(hass, hass_client, setup_integration: Path):
    client = await hass_client()
    form = FormData()
    form.add_field("project_id", "p")
    form.add_field("file", make_glb(), filename="a.glb")
    form.add_field("file", make_glb(), filename="b.glb")
    resp = await client.post(UPLOAD_URL, data=form)
    assert resp.status == HTTPStatus.BAD_REQUEST


async def test_multipart_total_budget(hass, hass_client, setup_integration: Path):
    """Unknown fields count against the request budget, chunked or not."""

    async def body():
        yield b"--b\r\nContent-Disposition: form-data; name=\"junk\"\r\n\r\n"
        for _ in range(30):
            yield b"x" * (1024 * 1024)
        yield b"\r\n--b--\r\n"

    client = await hass_client()
    resp = await client.post(
        UPLOAD_URL, data=body(), headers={"Content-Type": "multipart/form-data; boundary=b"}
    )
    assert resp.status == HTTPStatus.REQUEST_ENTITY_TOO_LARGE
