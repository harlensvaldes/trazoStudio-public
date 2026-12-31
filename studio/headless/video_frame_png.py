"""Private native MP4 frame PNG transport. Public frame PNGs stay canonical."""
import base64
import binascii
from hashlib import sha256
from .api import _error

VIDEO_FAST_PNG = 'video-fast-png-v1'


def verify_frame_png(value: dict, *, expected_encoding: str | None = None) -> bytes:
    # Private receipt identifies the exact encoding of the bytes being hashed.
    # The official encoder still verifies PNG format/dimensions and full decode.
    if (expected_encoding not in (None, VIDEO_FAST_PNG)
            or (expected_encoding is None and 'pngEncoding' in value)
            or (expected_encoding is not None and value.get('pngEncoding') != expected_encoding)):
        raise _error(500, 'INVALID_RESULT', 'Native frame encoding does not match the requested transport.')
    try:
        png = base64.b64decode(value['data'], validate=True)
    except (ValueError, KeyError, TypeError, binascii.Error) as exc:
        raise _error(500, 'INVALID_RESULT', 'Invalid native frame PNG payload.') from exc
    if sha256(png).hexdigest() != value.get('sha256'):
        raise _error(500, 'INVALID_RESULT', 'Native frame PNG SHA-256 does not match.')
    return png


def verify_video_png(value: dict) -> bytes:
    return verify_frame_png(value, expected_encoding=VIDEO_FAST_PNG)
