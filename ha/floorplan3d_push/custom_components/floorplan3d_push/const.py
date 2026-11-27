"""Constants for the Floor Plan 3D Push integration."""

from typing import Final

DOMAIN: Final = "floorplan3d_push"

# Folder under /config/www. HA serves /config/www at /local/ (no auth).
WWW_SUBDIR: Final = "floorplan3d"
MODEL_FILENAME: Final = "home.glb"

MAX_UPLOAD_BYTES: Final = 20 * 1024 * 1024
MAX_PROJECT_ID_LEN: Final = 64

UPLOAD_URL: Final = "/api/floorplan3d_push/upload"
INFO_URL: Final = "/api/floorplan3d_push/info"
