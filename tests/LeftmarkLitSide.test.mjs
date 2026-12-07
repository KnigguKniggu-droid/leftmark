// Node tests of the lit side (LeftmarkGeometry.ts: sideSheet, sidePoint).
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "Assets", "Scripts", "LeftmarkGeometry.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-litside-test-"))
writeFileSync(join(out, "geo.mjs"), stripTypeScriptTypes(readFileSync(src, "utf8"), {mode: "strip"}))
const {SIDE_LINES, sideRoom, sideLine, sideLineAt, sideSheet, sidePoint, signedYawRightDeg, sub, normalize, cross, v3} = await import(pathToFileURL(join(out, "geo.mjs")).href)

const UP = v3(0, 1, 0)
const headAt = (pos, at) => {
  const dir = normalize(sub(at, pos))
  return {pos, dir, right: normalize(cross(dir, UP))}
}
const POSES = {
  sideboard: {pos: v3(0, 0, -97), at: v3(-3.5, -62, -8), mark: v3(83, -96, -10)},
  table: {pos: v3(24, -66, -190), at: v3(33, -144.4, -295), mark: v3(-22, -144.4, -290)}
}
const yawLeft = (h, p) => signedYawRightDeg(h.dir, sub(p, h.pos), h.right)
const sheetOf = (h, mark) => sideSheet(h.pos, h.dir, h.right, mark)

for (const [name, p] of Object.entries(POSES)) {
  test(`${name}: the light lies on the surface, from just left of the gaze to the mark, and starts inside the view`, () => {
    const h = headAt(p.pos, p.at)
    const s = sheetOf(h, p.mark)
    assert.ok(s)
    const a = sidePoint(s, s.from, 0)
    const m = sidePoint(s, s.to - 4, 0)
    assert.ok(Math.hypot(m.x - p.mark.x, m.y - p.mark.y, m.z - p.mark.z) < 0.01, "the line runs through the mark")
    assert.equal(a.y, p.mark.y)
    const yaw = yawLeft(h, a)
    assert.ok(yaw > 5.9 && yaw < 8, `starts ${yaw.toFixed(1)} degrees left of the gaze`)
    const inView = Math.hypot(a.x - h.pos.x, a.z - h.pos.z) * Math.tan((16 * Math.PI) / 180) - s.from
    assert.ok(inView > 8, `${inView.toFixed(0)} cm within 16 degrees`)
  })
}

test("no light: surface near eye level, mark behind, wearer turned far right, mark on the right, looking straight down", () => {
  const h = headAt(v3(0, 0, 0), v3(0, -50, 100)) // faces +z, left is +x
  assert.ok(sheetOf(h, v3(50, -60, 90)), "control case")
  assert.equal(sheetOf(h, v3(50, -20, 90)), null, "edge-on")
  assert.equal(sheetOf(h, v3(50, -60, -90)), null, "behind")
  assert.equal(sheetOf(h, v3(150, -60, 60)), null, "turned far right")
  assert.equal(sheetOf(h, v3(-50, -60, 90)), null, "mark on the right")
  assert.equal(sideSheet(h.pos, v3(0, -1, 0), v3(0, 0, 0), v3(50, -60, 90)), null, "straight down")
})

test("every room direction gives the same light", () => {
  for (let a = 0; a < 360; a += 30) {
    const c = Math.cos((a * Math.PI) / 180)
    const n = Math.sin((a * Math.PI) / 180)
    const rot = (p) => v3(p.x * c + p.z * n, p.y, -p.x * n + p.z * c)
    const s = sheetOf(headAt(rot(v3(1, 0, 2)), rot(v3(0, -50, 100))), rot(v3(50, -60, 90)))
    const s0 = sheetOf(headAt(v3(1, 0, 2), v3(0, -50, 100)), v3(50, -60, 90))
    assert.ok(Math.abs(s.from - s0.from) < 1e-6 && Math.abs(s.to - s0.to) < 1e-6, `${a} degrees`)
  }
})

test("room: the surface ends at a drop or at nothing; a cup or a book on it does not end it", () => {
  const flat = Array(SIDE_LINES.steps).fill(0.2)
  assert.equal(sideRoom(flat), 22)
  assert.equal(sideRoom([0, 0.4, 9, 12, 0, 0, 0, 0, 0, 0, 0]), 22, "a cup")
  assert.equal(sideRoom([0, 0, 0, -30, -70, -70, -70, -70, -70, -70, -70]), 6, "edge, then the floor")
  assert.equal(sideRoom([0, 0, null, 0, 0, 0, 0, 0, 0, 0, 0]), 4, "nothing there")
  const W = Infinity
  assert.equal(sideRoom([0, 0, 0, 0, 0, 0, W, W, W, W, W]), 12, "a wall")
  assert.equal(sideRoom([0, 0, W, W, 0, 0, 0, 0, 0, 0, 0]), 22, "the side of a cup")
  assert.equal(sideRoom(Array(11).fill(W)), 0, "a wall at the middle line")
  assert.equal(sideRoom([NaN, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 0, "bad value")
})

test("lines: they meet at the mark, stay inside a near edge, and bow out only where there is room", () => {
  for (const room of [null, 0, 4, 6, 10, 18, 20, 22]) {
    const l = sideLine(room)
    assert.ok(Math.abs(sideLineAt(l, 1)) < 1e-9, "meets at the mark")
    assert.equal(sideLineAt(l, 0), l.half)
    if (room !== null && room >= 6) assert.ok(l.half <= room - 3, `room ${room}: 3 cm inside the edge`)
    for (let t = 0; t < 1; t += 0.05) assert.ok(sideLineAt(l, t) >= sideLineAt(l, t + 0.05), "only comes closer")
  }
  assert.equal(sideLine(22).bow, SIDE_LINES.bow)
  assert.equal(sideLine(18).bow, 1)
  assert.equal(sideLine(null).bow, 1)
})

test("a line near an edge stays on a round table and on a narrow shelf", () => {
  // Straight line from a measured point on the top to the foot of the mark: a convex top holds all of it.
  const onTable = (x, y) => x * x + y * y <= 45 * 45
  const onShelf = (x, y) => Math.abs(x) <= 80 && y >= -12 && y <= 25
  for (const [on, gaze, mark] of [[onTable, [20, -30], [-40, -8]], [onShelf, [30, 0], [-75, -4]]]) {
    const dx = mark[0] - gaze[0]
    const dy = mark[1] - gaze[1]
    const len = Math.hypot(dx, dy)
    const heights = []
    for (let i = 1; i <= SIDE_LINES.steps; i++) {
      const d = i * SIDE_LINES.stepCm
      heights.push(on(gaze[0] - (dy / len) * d, gaze[1] + (dx / len) * d) ? 0 : -70)
    }
    const l = sideLine(sideRoom(heights))
    assert.equal(l.bow, 1, "an edge is near")
    for (let t = 0; t <= 1; t += 0.02) {
      const w = sideLineAt(l, t)
      assert.ok(on(gaze[0] + dx * t - (dy / len) * w, gaze[1] + dy * t + (dx / len) * w), `t ${t.toFixed(2)}`)
    }
  }
})
