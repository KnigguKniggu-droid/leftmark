"""Writes the two stand-in objects of the preview room: a place setting and a mug.

Assets/GeneratedMeshes/StandInPlaceSetting.glb: plate, mat, fork, knife and low cup (46 x 3 x 34 cm).
Assets/GeneratedMeshes/StandInBelonging.glb: mug, 8 cm wide and 9.5 cm high, with a round handle.
They replace the first versions, voxel meshes with 0.5 cm blocks that looked pixelated up close.
The node, mesh and material names are the old ones, so the scene links stay.
The plate and mat are dark on purpose: stand-ins add light to the room, and the cue bead must show on them.
Python standard library only. Run from the project root: python tools/make_stand_ins.py
"""
import json, math, struct

FOLDER = "Assets/GeneratedMeshes/"
SEG = 64


class Part:
    def __init__(self):
        self.pos, self.nor, self.idx = [], [], []

    def face(self, pts, normals):
        """Convex face, counter-clockwise seen from outside."""
        base = len(self.pos)
        self.pos += pts
        self.nor += normals
        for i in range(1, len(pts) - 1):
            self.idx += [base, base + i, base + i + 1]

    def lathe(self, cx, cz, profile):
        """Revolves (radius, height) points around a vertical axis; hard edge between segments."""
        for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
            dr, dy = r1 - r0, y1 - y0
            n = math.hypot(dr, dy)
            nr, ny = dy / n, -dr / n
            for k in range(SEG):
                a, b = 2 * math.pi * k / SEG, 2 * math.pi * (k + 1) / SEG
                ca, sa, cb, sb = math.cos(a), math.sin(a), math.cos(b), math.sin(b)
                na, nb = (nr * ca, ny, nr * sa), (nr * cb, ny, nr * sb)
                p = [(cx + r0 * ca, y0, cz + r0 * sa), (cx + r1 * ca, y1, cz + r1 * sa),
                     (cx + r1 * cb, y1, cz + r1 * sb), (cx + r0 * cb, y0, cz + r0 * sb)]
                self.face(p, [na, na, nb, nb])

    def tube(self, centre, radius, start, end, steps=32, sides=16):
        """Tube along an arc in the x-y plane. centre(a) gives the point, start and end are angles in radians."""
        rings = []
        for i in range(steps + 1):
            a = start + (end - start) * i / steps
            (x, y), (x1, y1), (x2, y2) = centre(a), centre(a - 1e-4), centre(a + 1e-4)
            n = math.hypot(x2 - x1, y2 - y1)
            ux, uy = (y2 - y1) / n, -(x2 - x1) / n  # across the path, in the x-y plane
            ring = []
            for k in range(sides + 1):
                b = 2 * math.pi * k / sides
                normal = (ux * math.cos(b), uy * math.cos(b), math.sin(b))
                ring.append(((x + radius * normal[0], y + radius * normal[1], radius * normal[2]), normal))
            rings.append(ring)
        for p, q in zip(rings, rings[1:]):
            for k in range(sides):
                quad = [p[k], p[k + 1], q[k + 1], q[k]]
                self.face([v[0] for v in quad], [v[1] for v in quad])

    def slab(self, outline, y0, y1):
        """Flat plate from a convex (x, z) outline."""
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1]))
        if area > 0:
            outline = outline[::-1]
        self.face([(x, y1, z) for x, z in outline], [(0, 1, 0)] * len(outline))
        for (ax, az), (bx, bz) in zip(outline, outline[1:] + outline[:1]):
            n = math.hypot(bx - ax, bz - az)
            normal = (-(bz - az) / n, 0, (bx - ax) / n)
            self.face([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], [normal] * 4)


def rounded(x0, x1, z0, z1, r, steps=8):
    pts = []
    for cx, cz, start in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):
        for k in range(steps + 1):
            a = math.radians(start + 90 * k / steps)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


mat, plate, steel, cup = Part(), Part(), Part(), Part()
mat.slab(rounded(-0.23, 0.23, -0.17, 0.17, 0.015), 0.0, 0.005)
plate.lathe(0, 0, [(0.085, 0.0052), (0.130, 0.0135), (0.130, 0.015), (0.126, 0.015), (0.090, 0.0085), (0.0005, 0.0085)])
# The node is turned 180 degrees about Y: +x here is the wearer's left (fork), -z is nearest the wearer.
steel.slab(rounded(0.159, 0.167, -0.110, 0.035, 0.0035), 0.0052, 0.0085)
steel.slab(rounded(0.151, 0.175, 0.030, 0.052, 0.006), 0.0052, 0.0085)
for x in (0.151, 0.1577, 0.1643, 0.171):
    steel.slab(rounded(x, x + 0.004, 0.046, 0.100, 0.0018), 0.0052, 0.0085)
steel.slab(rounded(-0.168, -0.157, -0.110, -0.010, 0.005), 0.0052, 0.0085)
steel.slab(rounded(-0.172, -0.157, -0.016, 0.100, 0.007), 0.0052, 0.0075)
cup.lathe(-0.1825, 0.1275, [(0.0005, 0.0052), (0.024, 0.0052), (0.0325, 0.030), (0.030, 0.030), (0.022, 0.009), (0.0005, 0.009)])

# The mug: body axis at MUG_X, handle toward +x (the wearer's right after the 180 degree turn of the node).
MUG_X, WALL = -0.014, 0.00175
mug = Part()
rim = [(0.03825 + WALL * math.cos(math.radians(a)), 0.09325 + WALL * math.sin(math.radians(a))) for a in range(0, 181, 30)]
mug.lathe(MUG_X, 0, [(0.0005, 0.0), (0.033, 0.0), (0.0375, 0.003), (0.0395, 0.008), *rim, (0.0365, 0.012), (0.031, 0.006), (0.0005, 0.006)])
mug.tube(lambda a: (MUG_X + 0.0385 + 0.024 * math.cos(a), 0.050 + 0.027 * math.sin(a)), 0.0052, math.pi / 2, -math.pi / 2)

SETTING = [("Voxel_mat_grey", mat, (0.024, 0.027, 0.03)), ("Voxel_plate_warm", plate, (0.085, 0.09, 0.095)),
         ("Voxel_steel_mid", steel, (0.10, 0.10, 0.11)), ("Voxel_cup_sage", cup, (0.17, 0.24, 0.17))]

MUG = [("Voxel_mug_warm", mug, (0.30, 0.27, 0.24))]


def write_glb(name, parts):
    blob, views, accessors, prims, materials = b"", [], [], [], []

    def add(data, target, accessor):
        nonlocal blob
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
        blob += data + bytes(-len(data) % 4)
        accessors.append(dict(accessor, bufferView=len(views) - 1))
        return len(accessors) - 1

    for i, (label, p, rgb) in enumerate(parts):
        n = len(p.pos)
        assert n < 65536
        f32 = [struct.unpack("<3f", struct.pack("<3f", *v)) for v in p.pos]
        lo, hi = [min(c) for c in zip(*f32)], [max(c) for c in zip(*f32)]
        pos = add(b"".join(struct.pack("<3f", *v) for v in p.pos), 34962, {"componentType": 5126, "count": n, "type": "VEC3", "min": lo, "max": hi})
        nor = add(b"".join(struct.pack("<3f", *v) for v in p.nor), 34962, {"componentType": 5126, "count": n, "type": "VEC3"})
        ind = add(struct.pack("<%dH" % len(p.idx), *p.idx), 34963, {"componentType": 5123, "count": len(p.idx), "type": "SCALAR"})
        prims.append({"attributes": {"POSITION": pos, "NORMAL": nor}, "indices": ind, "material": i})
        materials.append({"name": label, "doubleSided": True, "pbrMetallicRoughness": {"baseColorFactor": [*rgb, 1], "metallicFactor": 0, "roughnessFactor": 0.7}})
        print(label, n, "verts", len(p.idx) // 3, "tris", [round(v, 4) for v in lo], [round(v, 4) for v in hi])

    doc = {"asset": {"version": "2.0", "generator": "Leftmark tools/make_stand_ins.py"}, "scene": 0,
           "scenes": [{"name": "Scene", "nodes": [1]}],
           "nodes": [{"mesh": 0, "name": name},
                     {"name": "Root_Assembly", "children": [0], "matrix": [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]}],
           "meshes": [{"name": name, "primitives": prims}], "materials": materials,
           "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    with open(FOLDER + name + ".glb", "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(blob)))
        f.write(struct.pack("<II", len(head), 0x4E4F534A) + head + struct.pack("<II", len(blob), 0x004E4942) + blob)


write_glb("StandInPlaceSetting", SETTING)
write_glb("StandInBelonging", MUG)
