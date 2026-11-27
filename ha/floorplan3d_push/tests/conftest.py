"""Shared fixtures."""

import struct

import pytest


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load integrations from ./custom_components."""
    return


def make_glb(payload_len: int = 20) -> bytes:
    """Smallest valid-looking GLB: 12 byte header plus padding."""
    total = 12 + payload_len
    return struct.pack("<4sII", b"glTF", 2, total) + b"\0" * payload_len
