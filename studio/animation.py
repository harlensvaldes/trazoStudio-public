"""Encode bounded, same-sized browser-rendered frames as an animated GIF."""

import io
from PIL import Image, UnidentifiedImageError

MAX_FRAMES = 200
MAX_FRAME_SIDE = 640
MAX_FRAME_BYTES = 4 * 1024 * 1024
MAX_TOTAL_BYTES = 64 * 1024 * 1024
MAX_TOTAL_PIXELS = 82_000_000


def encode_gif(payloads, fps):
    if not 1 <= fps <= 20 or not 2 <= len(payloads) <= MAX_FRAMES:
        raise ValueError("Número de fotogramas o velocidad no válidos.")
    if sum(map(len, payloads)) > MAX_TOTAL_BYTES:
        raise ValueError("La animación supera el tamaño permitido.")
    frames = []
    size = None
    try:
        for payload in payloads:
            if not payload or len(payload) > MAX_FRAME_BYTES:
                raise ValueError("Fotograma vacío o demasiado grande.")
            with Image.open(io.BytesIO(payload)) as image:
                if image.format != "PNG" or max(image.size) > MAX_FRAME_SIDE or min(image.size) < 1:
                    raise ValueError("El fotograma no es un PNG válido o excede la resolución permitida.")
                if size is None:
                    size = image.size
                    if size[0] * size[1] * len(payloads) > MAX_TOTAL_PIXELS:
                        raise ValueError("La animación supera la resolución permitida.")
                if image.size != size:
                    raise ValueError("Los fotogramas deben tener el mismo tamaño.")
                frames.append(image.convert("RGB"))
        output = io.BytesIO()
        frames[0].save(output, format="GIF", save_all=True, append_images=frames[1:],
                       duration=round(1000 / fps), loop=0, optimize=False, disposal=2)
        return output.getvalue()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ValueError("No se pudo leer un fotograma de la animación.") from error
    finally:
        for frame in frames:
            frame.close()


def verify_gif(payload, width, height, requested_frames, fps, *, exact_timing=False):
    """Decode all stored frames; Pillow may coalesce identical source frames."""
    with Image.open(io.BytesIO(payload)) as image:
        if image.format != 'GIF' or image.size != (width, height) or image.info.get('loop') != 0:
            raise ValueError('El GIF terminado no coincide con la producción solicitada.')
        durations = []
        for index in range(image.n_frames):
            image.seek(index)
            image.load()
            duration = image.info.get('duration')
            if not isinstance(duration, int) or duration < 1:
                raise ValueError('El GIF contiene un fotograma sin duración válida.')
            durations.append(duration)
        expected = requested_frames * round(1000 / fps)
        if exact_timing and (sum(durations) != expected or any(d % round(1000 / fps) for d in durations) or len(durations) > requested_frames):
            raise ValueError('The decoded GIF duration does not match the exact sampling grid.')
        if abs(sum(durations) - expected) > max(10, requested_frames * 10):
            raise ValueError('La duración efectiva del GIF no coincide.')
        return {'decoded': True, 'width': width, 'height': height, 'stored_frames': len(durations),
                'source_frames': requested_frames, 'duration_ms': sum(durations), 'fps_source': fps,
                'loop': image.info['loop'], 'coalesced_frames': requested_frames - len(durations),
                'transparency': 'transparency' in image.info}
