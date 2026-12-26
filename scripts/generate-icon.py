"""Generate and verify the JudgeForge Marketplace icon using only the standard library."""
from pathlib import Path
import struct
import zlib

SIZE = 128
SCALE = 4
SIGNATURE = b"\x89PNG\r\n\x1a\n"
PATH = Path(__file__).resolve().parents[1] / "media" / "icon.png"

SLATE = (22, 33, 49)
ICE = (226, 237, 250)
TEAL = (64, 225, 183)
BRACE = [
    (44, 25), (36, 25), (27, 30), (23, 38), (23, 51), (20, 57),
    (14, 59), (14, 69), (20, 71), (23, 77), (23, 90), (27, 98),
    (36, 103), (44, 103), (44, 92), (38, 92), (34, 88), (34, 76),
    (31, 68), (26, 64), (31, 60), (34, 52), (34, 40), (38, 36), (44, 36),
]
CHECK = [(40, 66), (48, 58), (59, 69), (80, 47), (88, 55), (59, 85)]


def draw(pixels, polygon, color):
    """Fill paired scanline intersections on the supersampled grid."""
    edges = list(zip(polygon, polygon[1:] + polygon[:1]))
    for row in range(SIZE * SCALE):
        y = (row + 0.5) / SCALE
        crossings = sorted(
            round(SCALE * (x1 + (x2 - x1) * (y - y1) / (y2 - y1)))
            for (x1, y1), (x2, y2) in edges if min(y1, y2) <= y < max(y1, y2)
        )
        for start, end in zip(crossings[::2], crossings[1::2]):
            pixels[row][start:end] = [color] * (end - start)


def raster():
    pixels = [[SLATE] * (SIZE * SCALE) for _ in range(SIZE * SCALE)]
    draw(pixels, BRACE, ICE)
    draw(pixels, [(SIZE - x, y) for x, y in BRACE], ICE)
    draw(pixels, CHECK, TEAL)
    data = bytearray()
    for y in range(0, SIZE * SCALE, SCALE):
        data.append(0)  # PNG scanline filter type None
        for x in range(0, SIZE * SCALE, SCALE):
            block = [pixel for row in pixels[y:y + SCALE] for pixel in row[x:x + SCALE]]
            data.extend(round(sum(channel) / len(block)) for channel in zip(*block))
    return bytes(data)


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def verify(image, pixels):
    if not image.startswith(SIGNATURE):
        raise ValueError("Invalid PNG signature")
    offset = len(SIGNATURE)
    chunks = {}
    while offset < len(image):
        length, kind = struct.unpack_from(">I4s", image, offset)
        offset += 8
        data = image[offset:offset + length]
        offset += length
        crc, = struct.unpack_from(">I", image, offset)
        offset += 4
        if crc != zlib.crc32(kind + data):
            raise ValueError("Invalid PNG checksum")
        chunks[kind] = data
    if list(chunks) != [b"IHDR", b"IDAT", b"IEND"] or chunks[b"IEND"]:
        raise ValueError("Invalid PNG structure")
    header = struct.unpack(">IIBBBBB", chunks[b"IHDR"])
    if header != (128, 128, 8, 2, 0, 0, 0):
        raise ValueError("Expected a 128x128 RGB PNG")
    raw = zlib.decompress(chunks[b"IDAT"])
    if len(raw) != 128 * (1 + 128 * 3) or raw != pixels:
        raise ValueError("Invalid PNG scanlines")
    print("Verified media/icon.png: 128x128 PNG, 8-bit RGB")


if __name__ == "__main__":
    pixels = raster()
    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)
    image = SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(pixels, 9))
    PATH.parent.mkdir(exist_ok=True)
    PATH.write_bytes(image + chunk(b"IEND", b""))
    verify(PATH.read_bytes(), pixels)
