"""Floor Plan 3D Push: receives GLB models from the Floor Plan to 3D web app."""

from __future__ import annotations

import logging
import os

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import DOMAIN
from .views import Floorplan3dInfoView, Floorplan3dUploadView

_LOGGER = logging.getLogger(__name__)

# `floorplan3d_push:` in configuration.yaml (no options) or a UI config entry.
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)


YAML_SOURCE = "yaml"


async def _async_register(hass: HomeAssistant, source: str) -> None:
    """Mark `source` as loaded and register the views once.

    aiohttp routes cannot be removed, so the views stay registered until restart, but they
    answer 404 while no source (YAML or config entry) is loaded.
    """
    if (data := hass.data.get(DOMAIN)) is not None:
        data["sources"].add(source)
        return
    hass.data[DOMAIN] = {"sources": {source}}

    www = hass.config.path("www")
    if not await hass.async_add_executor_job(os.path.isdir, www):
        await hass.async_add_executor_job(os.makedirs, www, 0o755, True)
        _LOGGER.warning(
            "Created %s. Home Assistant only serves /local/ if this folder exists at startup, "
            "so restart Home Assistant before pushed models can be loaded",
            www,
        )

    hass.http.register_view(Floorplan3dUploadView())
    hass.http.register_view(Floorplan3dInfoView())


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up from YAML if `floorplan3d_push:` is present."""
    if DOMAIN in config:
        await _async_register(hass, YAML_SOURCE)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up from a config entry."""
    await _async_register(hass, entry.entry_id)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload. The views stay registered but return 404 once nothing is loaded."""
    if (data := hass.data.get(DOMAIN)) is not None:
        data["sources"].discard(entry.entry_id)
    return True
