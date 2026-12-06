// Node unit tests of snapBaseToSurface (LeftmarkSurfaceSnap.ts). Run: node --test <this file>
// Same loader as LeftmarkCueLogic.test.mjs: the pure .ts file is type-stripped and imported.
// Looks for the source in ../Assets/Scripts first, then beside this file (patch folder).
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const inAssets = join(here, "..", "Assets", "Scripts", "LeftmarkSurfaceSnap.ts")
const srcFile = existsSync(inAssets) ? inAssets : join(here, "LeftmarkSurfaceSnap.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-snap-test-"))
writeFileSync(join(out, "snap.mjs"), stripTypeScriptTypes(readFileSync(srcFile, "utf8"), {mode: "strip"}))
const {snapBaseToSurface, PREVIEW_STANDIN_SURFACES, DEFAULT_SNAP_CONFIG} = await import(pathToFileURL(join(out, "snap.mjs")).href)

const SIDEBOARD = {id: "sideboard", topY: -94, minX: -94, maxX: 90, minZ: -28, maxZ: 14}
const TABLE = {id: "table", topY: -141, minX: -53, maxX: 58, minZ: -355, maxZ: -259, round: true}
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} not within ${eps} of ${b}`)

test("drop above the top, inside the edges: straight down, x and z kept", () => {
  const r = snapBaseToSurface({x: 20, y: -74, z: -5}, [SIDEBOARD])
  assert.equal(r.surfaceId, "sideboard")
  assert.deepEqual(r.base, {x: 20, y: -94, z: -5})
  near(r.movedCm, 20)
})

test("drop past the end of the sideboard: pulled back to 3 cm inside the edge", () => {
  const r = snapBaseToSurface({x: 98, y: -84, z: -5}, [SIDEBOARD])
  near(r.base.x, 87)
  near(r.base.y, -94)
  near(r.base.z, -5)
})

test("footprint keeps the whole bar on the top", () => {
  const r = snapBaseToSurface({x: 95, y: -90, z: 13}, [SIDEBOARD], undefined, {halfX: 1.625, halfZ: 1.625})
  near(r.base.x, 90 - 3 - 1.625)
  near(r.base.z, 14 - 3 - 1.625)
})

test("drop sunk into the furniture: lifted to the top", () => {
  const r = snapBaseToSurface({x: 0, y: -104, z: 0}, [SIDEBOARD])
  near(r.base.y, -94)
})

test("too far to the side, too high or too low: left where it was dropped (null)", () => {
  assert.equal(snapBaseToSurface({x: 130, y: -90, z: 0}, [SIDEBOARD]), null)   // 43 cm past the usable edge
  assert.equal(snapBaseToSurface({x: 0, y: -30, z: 0}, [SIDEBOARD]), null)     // 64 cm above
  assert.equal(snapBaseToSurface({x: 0, y: -125, z: 0}, [SIDEBOARD]), null)    // 31 cm below
})

test("limits are inclusive at exactly reach, above and below", () => {
  assert.ok(snapBaseToSurface({x: 87 + DEFAULT_SNAP_CONFIG.reachCm, y: -94, z: 0}, [SIDEBOARD]))
  assert.ok(snapBaseToSurface({x: 0, y: -94 + DEFAULT_SNAP_CONFIG.aboveCm, z: 0}, [SIDEBOARD]))
  assert.ok(snapBaseToSurface({x: 0, y: -94 - DEFAULT_SNAP_CONFIG.belowCm, z: 0}, [SIDEBOARD]))
})

test("two candidates: the closer surface wins", () => {
  const shelfAbove = {id: "shelf", topY: -60, minX: -94, maxX: 90, minZ: -28, maxZ: 14}
  assert.equal(snapBaseToSurface({x: 0, y: -66, z: 0}, [SIDEBOARD, shelfAbove]).surfaceId, "shelf")
  assert.equal(snapBaseToSurface({x: 0, y: -88, z: 0}, [SIDEBOARD, shelfAbove]).surfaceId, "sideboard")
})

test("round table: a point inside the ellipse keeps x and z", () => {
  const r = snapBaseToSurface({x: -15, y: -120, z: -307}, [TABLE])
  assert.deepEqual(r.base, {x: -15, y: -141, z: -307})
})

test("round table: the corner of its bounding box is thin air (null)", () => {
  assert.equal(snapBaseToSurface({x: 56, y: -141, z: -261}, [TABLE]), null)
})

test("round table: just outside the rim lands on the inset ellipse", () => {
  const r = snapBaseToSurface({x: 2.5, y: -135, z: -252}, [TABLE])   // 7 cm past the +z rim
  const a = 55.5 - 3, b = 48 - 3
  const e = ((r.base.x - 2.5) / a) ** 2 + ((r.base.z + 307) / b) ** 2
  near(e, 1, 1e-9)
  near(r.base.z, -307 + b)
})

test("snapping a snapped base moves nothing", () => {
  const first = snapBaseToSurface({x: 95, y: -70, z: 16}, [SIDEBOARD, TABLE], undefined, {halfX: 1.625, halfZ: 1.625})
  const again = snapBaseToSurface(first.base, [SIDEBOARD, TABLE], undefined, {halfX: 1.625, halfZ: 1.625})
  near(again.movedCm, 0)
  assert.deepEqual(again.base, first.base)
})

test("bad input never throws and never snaps", () => {
  assert.equal(snapBaseToSurface(null, [SIDEBOARD]), null)
  assert.equal(snapBaseToSurface({x: NaN, y: 0, z: 0}, [SIDEBOARD]), null)
  assert.equal(snapBaseToSurface({x: 0, y: -90, z: 0}, null), null)
  assert.equal(snapBaseToSurface({x: 0, y: -90, z: 0}, []), null)
  assert.equal(snapBaseToSurface({x: 0, y: -90, z: 0}, [null, {id: "bad", topY: NaN, minX: 0, maxX: 1, minZ: 0, maxZ: 1}]), null)
  assert.equal(snapBaseToSurface({x: 0, y: -94, z: 0}, [{id: "tiny", topY: -94, minX: -2, maxX: 2, minZ: -2, maxZ: 2}]), null)
})

test("shipped list uses the MEASURED tops: a mark on the measured height does not move", () => {
  const a = snapBaseToSurface({x: 83, y: -96, z: -10}, PREVIEW_STANDIN_SURFACES, undefined, {halfX: 1.625, halfZ: 1.625})
  assert.equal(a.surfaceId, "sideboard")
  near(a.movedCm, 0)
  const b = snapBaseToSurface({x: -15, y: -144.4, z: -307}, PREVIEW_STANDIN_SURFACES, undefined, {halfX: 1.625, halfZ: 12})
  assert.equal(b.surfaceId, "coffeeTable")
  near(b.movedCm, 0)
})

test("the build's default mark heights (-94 and -141) float: the list would lower them 2.0 and 3.4 cm", () => {
  const a = snapBaseToSurface({x: 83, y: -94, z: -10}, PREVIEW_STANDIN_SURFACES, undefined, {halfX: 1.625, halfZ: 1.625})
  near(a.movedCm, 2.0)
  const b = snapBaseToSurface({x: -15, y: -141, z: -307}, PREVIEW_STANDIN_SURFACES, undefined, {halfX: 1.625, halfZ: 12})
  near(b.movedCm, 3.4, 1e-6)
  assert.equal(PREVIEW_STANDIN_SURFACES.length, 2, "floor and sofa are not mark surfaces")
})

// ---- world hit test path (pure part) ----
const {snapBaseToHit, hitRayForBase, HIT_MAX_TILT_DEG} = await import(pathToFileURL(join(out, "snap.mjs")).href)
const UP = {x: 0, y: 1, z: 0}

test("hit ray: straight down through the base, 8 cm above to 60 cm below", () => {
  const r = hitRayForBase({x: 83, y: -70, z: -10})
  assert.deepEqual(r.start, {x: 83, y: -62, z: -10})
  assert.deepEqual(r.end, {x: 83, y: -130, z: -10})
})

test("hit on a level top below the mark: base takes the height of the hit, x and z stay", () => {
  const r = snapBaseToHit({x: 83, y: -70, z: -10}, {position: {x: 83, y: -94, z: -10}, normal: UP})
  assert.deepEqual(r.base, {x: 83, y: -94, z: -10})
  assert.equal(r.surfaceId, "world")
  assert.equal(r.movedCm, 24)
})

test("hit above a sunk mark lifts it; outside the height window is refused", () => {
  assert.equal(snapBaseToHit({x: 0, y: -100, z: 0}, {position: {x: 0, y: -94, z: 0}, normal: UP}).base.y, -94)
  assert.equal(snapBaseToHit({x: 0, y: -30, z: 0}, {position: {x: 0, y: -94, z: 0}, normal: UP}), null)   // 64 cm below
  assert.equal(snapBaseToHit({x: 0, y: -120, z: 0}, {position: {x: 0, y: -94, z: 0}, normal: UP}), null)  // 26 cm above
})

test("a wall, an underside and a steep face are not tops to stand on", () => {
  const b = {x: 0, y: -80, z: 0}
  const p = {x: 0, y: -94, z: 0}
  assert.equal(snapBaseToHit(b, {position: p, normal: {x: 1, y: 0, z: 0}}), null)
  assert.equal(snapBaseToHit(b, {position: p, normal: {x: 0, y: -1, z: 0}}), null)
  const tilt = (deg) => ({x: Math.sin((deg * Math.PI) / 180), y: Math.cos((deg * Math.PI) / 180), z: 0})
  assert.ok(snapBaseToHit(b, {position: p, normal: tilt(HIT_MAX_TILT_DEG - 1)}))
  assert.equal(snapBaseToHit(b, {position: p, normal: tilt(HIT_MAX_TILT_DEG + 1)}), null)
  assert.ok(snapBaseToHit(b, {position: p, normal: {x: 0, y: 5, z: 0}}), "normal need not be unit length")
})

test("a hit that drifted sideways from the ray, or bad data, is refused and never throws", () => {
  const b = {x: 0, y: -80, z: 0}
  assert.equal(snapBaseToHit(b, {position: {x: 16, y: -94, z: 0}, normal: UP}), null)
  assert.equal(snapBaseToHit(b, null), null)
  assert.equal(snapBaseToHit(null, {position: b, normal: UP}), null)
  assert.equal(snapBaseToHit(b, {position: {x: NaN, y: 0, z: 0}, normal: UP}), null)
  assert.equal(snapBaseToHit(b, {position: b, normal: {x: 0, y: 0, z: 0}}), null)
})

test("a world hit lifts a mark by 8 cm at most: a hand, a cup or a book above the base is not a top (review F3)", () => {
  const base = {x: 0, y: -100, z: 0}
  for (const up of [10, 15, 24]) {
    assert.equal(snapBaseToHit(base, {position: {x: 0, y: -100 + up, z: 0}, normal: UP}), null, up + " cm above the base")
  }
  assert.equal(snapBaseToHit(base, {position: {x: 0, y: -92, z: 0}, normal: UP}).base.y, -92, "8 cm: still lifted")
  assert.equal(snapBaseToHit(base, {position: {x: 0, y: -96.6, z: 0}, normal: UP}).base.y, -96.6, "a mark sunk 3.4 cm is lifted")
  // The furniture list keeps its own 25 cm window (editor only, no hands in it).
  assert.ok(snapBaseToSurface({x: 0, y: -94 - 20, z: 0}, [SIDEBOARD]))
})
