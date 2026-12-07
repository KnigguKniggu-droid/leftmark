"""Makes Assets/Textures/SideLight.png: the soft light of the lit side (256 x 64, grey = brightness).
Left edge of the picture = gaze end (dark), right edge = the mark. Standard library only."""
import math
import struct
import zlib

W, H = 256, 64


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


rows = b""
for j in range(H):
    v = (j + 0.5) / H
    across = smooth(min(v, 1 - v) / 0.35)
    row = b"\x00"
    for i in range(W):
        u = (i + 0.5) / W
        along = smooth(u / 0.3) * (0.75 + 0.25 * u) * smooth((1 - u) / 0.08)
        g = round(255 * along * across)
        row += bytes((g, g, g))
    rows += row


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


with open("Assets/Textures/SideLight.png", "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
