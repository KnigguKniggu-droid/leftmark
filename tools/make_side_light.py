"""Makes Assets/Textures/SideLight.png: the light of the lit side (128 x 64, grey = brightness).
Left to right: from the gaze end (dark) toward the mark. Lower half: a soft line, across its width.
Upper half: the faint glow between the two lines. Standard library only."""
import math
import struct
import zlib

W, H = 128, 64
GLOW = 0.15


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


rows = b""
for j in range(H):
    v = 1 - (j + 0.5) / H  # 0 = bottom of the picture
    across = GLOW if v > 0.5 else math.exp(-(((v - 0.25) / 0.1) ** 2))
    if abs(v - 0.5) < 0.03 or v < 0.03:
        across = min(across, GLOW)
    row = b"\x00"
    for i in range(W):
        g = round(255 * across * smooth((i + 0.5) / W / 0.3))
        row += bytes((g, g, g))
    rows += row


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


with open("Assets/Textures/SideLight.png", "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
