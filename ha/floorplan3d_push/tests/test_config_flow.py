"""Config flow tests."""

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType

from custom_components.floorplan3d_push.const import DOMAIN


async def test_user_flow_creates_single_entry(hass: HomeAssistant, tmp_path) -> None:
    hass.config.config_dir = str(tmp_path)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    # www did not exist, setup creates it
    assert (tmp_path / "www").is_dir()

    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "single_instance_allowed"


async def test_unloaded_entry_disables_upload(hass: HomeAssistant, hass_client, tmp_path) -> None:
    from http import HTTPStatus

    from custom_components.floorplan3d_push.const import UPLOAD_URL

    from .conftest import make_glb

    hass.config.config_dir = str(tmp_path)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    entry = result["result"]
    await hass.async_block_till_done()
    client = await hass_client()

    resp = await client.post(UPLOAD_URL, params={"project_id": "p"}, data=make_glb())
    assert resp.status == HTTPStatus.OK

    assert await hass.config_entries.async_unload(entry.entry_id)
    resp = await client.post(UPLOAD_URL, params={"project_id": "q"}, data=make_glb())
    assert resp.status == HTTPStatus.NOT_FOUND
    assert not (tmp_path / "www/floorplan3d/q").exists()

    assert await hass.config_entries.async_setup(entry.entry_id)
    resp = await client.post(UPLOAD_URL, params={"project_id": "q"}, data=make_glb())
    assert resp.status == HTTPStatus.OK
