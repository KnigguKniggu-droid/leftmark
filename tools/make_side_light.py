"""Makes Assets/Textures/SideLight.png: the light of the lit side (512 x 256, grey = brightness).
Left edge of the picture = gaze end, right end of the shape = the foot of the mark. Standard library only.
Open shape: two bright soft lines start wide on both sides of the gaze line and meet at the mark.
Between them only a faint glow, so that things on the table are not covered by the light."""
import math
import struct
import zlib

W, H = 512, 256
HALF = 0.4  # half width at the gaze end, as a part of the sheet's depth
TIP = 0.945  # where the lines meet, as a part of the sheet's length
CURVE = 2.2  # 1 = straight wedge; higher = stays wide longer
LINE = 0.026  # soft half width of a line
FILL = 0.15  # glow between the lines


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


rows = b""
for j in range(H):
    off = abs((j + 0.5) / H - 0.5)
    row = b"\x00"
    for i in range(W):
        u = (i + 0.5) / W
        half = HALF * (1 - min(1.0, u / TIP) ** CURVE)
        line = math.exp(-(((off - half) / LINE) ** 2))
        inside = FILL * smooth((half - off) / 0.08 + 0.5)
        g = round(255 * max(line, inside) * smooth(u / 0.3) * smooth((TIP + 0.03 - u) / 0.03))
        row += bytes((g, g, g))
    rows += row


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


with open("Assets/Textures/SideLight.png", "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
