// Stress test of LeftmarkMarkSettler.ts + LeftmarkSurfaceProbe.ts + LeftmarkSurfaceSnap.ts with a FAKE world hit test.
// 2 x 200 random placing sessions (seeded): grabs, drags, drops, Add mark, test-hook moves, late / wrong / missing
// hit answers, frame-time spikes. Every frame is checked against the rules in APPLY.md.
// What it cannot prove: the real HitTestSession and InteractionKit. Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const out = mkdtempSync(join(tmpdir(), "leftmark-settler-stress-"))
for (const name of ["LeftmarkSceneContracts", "LeftmarkSurfaceSnap", "LeftmarkSurfaceProbe", "LeftmarkMarkSettler"]) {
  const inAssets = join(here, "..", "Assets", "Scripts", name + ".ts")
  const file = existsSync(inAssets) ? inAssets : join(here, name + ".ts")
  let js = stripTypeScriptTypes(readFileSync(file, "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"')
  writeFileSync(join(out, name + ".mjs"), js)
}
class V3 {
  constructor(x, y, z) { this.x = x; this.y = y; this.z = z }
  static zero() { return new V3(0, 0, 0) }
  static lerp(a, b, t) { return new V3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t) }
}
globalThis.vec3 = V3
globalThis.print = () => {}
globalThis.HitTestSessionOptions = {create: () => ({filter: true})}
const world = {starts: 0, stops: 0, running: false, waiting: []}
const session = {
  start() { world.starts++; world.running = true },
  stop() { if (world.running) world.stops++; world.running = false }, // the wrapper stops a new session once before first use
  hitTest(a, b, cb) { world.waiting.push({a, b, cb, owner: world.owner ? world.owner(a) : null}) }
}
globalThis.require = () => ({createHitTestSessionWithOptions: () => session})
const {MarkSettler} = await import(pathToFileURL(join(out, "LeftmarkMarkSettler.mjs")).href)
const {snapBaseToHit} = await import(pathToFileURL(join(out, "LeftmarkSurfaceSnap.mjs")).href)

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const HALF = 15
// Longest time a job may live without a grab: warm-up 0.4 + answer limit 0.6 + one retry (0.5 + 0.6) + move 0.18, plus 5 spike frames.
const MAX_JOB_S = 0.4 + 0.6 + 0.5 + 0.6 + 0.18 + 5 * 0.5

function runSession(seed, useStandIns) {
  const r = mulberry32(seed)
  const pick = (lo, hi) => lo + (hi - lo) * r()
  world.starts = 0; world.stops = 0; world.running = false; world.waiting = []
  const settledCalls = {}
  const marks = []
  const s = new MarkSettler(useStandIns, (id) => {
    settledCalls[id] = (settledCalls[id] || 0) + 1
    const m = marks.find((k) => k.id === id)
    const t = s.pendingCentre(id)
    m.announced = t ? {x: t.x, y: t.y, z: t.z} : null
  })
  // Every ray is tagged with the mark and the request it belongs to.
  world.owner = (a) => {
    const m = marks.find((k) => Math.abs(k.pos.x - a.x) < 1e-9 && Math.abs(k.pos.z - a.z) < 1e-9)
    return m ? {m: m, gen: m.gen} : null
  }
  const n = 1 + Math.floor(r() * 4)
  for (let i = 0; i < n; i++) {
    // Half of the marks start over the stand-in furniture, half in free space.
    const overSideboard = r() < 0.5
    const m = {
      id: "M" + i, held: false, writes: 0, writesWhileHeld: 0, writesWhileIdle: 0,
      pos: overSideboard ? new V3(pick(-100, 100), pick(-110, -20), pick(-35, 20)) : new V3(pick(-300, 300), pick(-200, 50), pick(-500, 100)),
      reqPos: null, busyS: 0, gen: 0, tops: [], announced: null
    }
    m.root = {getTransform: () => ({
      getWorldPosition: () => m.pos,
      setWorldPosition: (p) => {
        m.writes++
        if (m.held) m.writesWhileHeld++
        if (!s.isBusy(m.id)) m.writesWhileIdle++
        m.pos = p
      }
    })}
    m.target = {root: m.root, halfHeight: HALF, footprint: {halfX: 1.625, halfZ: 1.625}, isHeld: () => m.held}
    marks.push(m)
  }
  const request = (m) => {
    m.reqPos = new V3(m.pos.x, m.pos.y, m.pos.z)
    m.busyS = 0; m.gen++; m.tops = []; m.announced = null
    settledCalls[m.id] = 0
    s.request(m.id, m.target)
  }
  const answer = (w) => {
    const m = w.owner && w.owner.gen === w.owner.m.gen ? w.owner.m : null // null: an answer to an old request
    const kind = r()
    let hit = null
    const baseY = w.a.y - 8 // hitRayForBase starts 8 cm above the base
    if (kind < 0.25) hit = null
    else if (kind < 0.6) hit = {position: {x: w.a.x, y: baseY - pick(-30, 70), z: w.a.z}, normal: {x: 0, y: 1, z: 0}}
    else if (kind < 0.7) hit = {position: {x: w.a.x, y: baseY - pick(0, 40), z: w.a.z}, normal: {x: 1, y: 0, z: 0}} // wall
    else if (kind < 0.8) hit = {position: {x: w.a.x, y: baseY - pick(0, 40), z: w.a.z}, normal: {x: 0.6, y: 0.8, z: 0}} // 37 degrees
    else if (kind < 0.9) hit = {position: {x: w.a.x + pick(-40, 40), y: baseY - pick(0, 40), z: w.a.z}, normal: {x: 0, y: 1, z: 0}} // drifted
    else hit = {position: {x: NaN, y: NaN, z: NaN}, normal: {x: 0, y: 1, z: 0}} // broken depth
    if (m && hit && s.isBusy(m.id) && !m.held) {
      const res = snapBaseToHit({x: m.pos.x, y: m.pos.y - HALF, z: m.pos.z}, hit)
      if (res && res.movedCm >= 0.05) m.tops.push(res.base.y + HALF) // a top the device gave for THIS request
    }
    w.cb(hit)
  }
  let frames = 0
  const total = 60 * 180 // three minutes of frames
  while (frames < total) {
    frames++
    for (const m of marks) {
      const e = r()
      if (!m.held && e < 0.004) { m.held = true; if (r() < 0.7) s.cancel(m.id); s.noteGrab() } // manipulation start; sometimes the start event is missed and only isHeld() tells
      else if (m.held && e < 0.03) { m.held = false; request(m) } // manipulation end
      else if (m.held && e < 0.6) m.pos = new V3(m.pos.x + pick(-2, 2), m.pos.y + pick(-2, 2), m.pos.z + pick(-2, 2)) // the hand drags
      else if (!m.held && e < 0.006) request(m) // Add mark, or a second request while one runs
      else if (!m.held && e < 0.007) { s.cancel(m.id); m.pos = new V3(pick(-100, 100), pick(-150, 0), pick(-320, 20)) } // setMarkBase (test hook)
    }
    // Answers arrive late, out of order, or never.
    if (world.waiting.length > 0 && r() < 0.2) {
      const i = Math.floor(r() * world.waiting.length)
      answer(world.waiting.splice(i, 1)[0])
    }
    if (world.waiting.length > 20) world.waiting.splice(0, 5) // dropped answers
    const dt = r() < 0.02 ? pick(0.1, 0.5) : r() < 0.05 ? pick(0, 0.002) : 1 / 60
    const before = marks.map((m) => ({x: m.pos.x, y: m.pos.y, z: m.pos.z, busy: s.isBusy(m.id)}))
    s.update(dt, marks.some((m) => m.held))
    marks.forEach((m, i) => {
      const where = `seed ${seed} frame ${frames} ${m.id}`
      assert.ok(Number.isFinite(m.pos.x) && Number.isFinite(m.pos.y) && Number.isFinite(m.pos.z), `NaN position: ${where}`)
      assert.equal(m.writesWhileHeld, 0, `a held mark was moved by the settler: ${where}`)
      assert.equal(m.writesWhileIdle, 0, `a mark with no job was moved: ${where}`)
      assert.ok((settledCalls[m.id] || 0) <= 1, `onMarkSettled fired twice for one request: ${where}`)
      const moved = m.pos.x !== before[i].x || m.pos.y !== before[i].y || m.pos.z !== before[i].z
      if (moved && !m.held) {
        assert.ok(before[i].busy, `moved without a job: ${where}`)
        assert.ok(m.announced, `moved without announcing a target: ${where}`)
        const fromDevice = m.tops.some((y) => Math.abs(y - m.announced.y) < 1e-6)
        const fromList = Math.abs(m.announced.y - (-96 + HALF)) < 1e-6 || Math.abs(m.announced.y - (-144.4 + HALF)) < 1e-6
        if (!useStandIns) assert.ok(fromDevice, `glasses mode: target ${m.announced.y} is not a top the device gave for this request: ${where}`)
        else assert.ok(fromDevice || fromList, `target ${m.announced.y} is neither a device top nor a list top: ${where}`)
        if (fromDevice && !fromList) assert.ok(m.announced.x === m.reqPos.x && m.announced.z === m.reqPos.z, `a device hit moved the mark sideways: ${where}`)
        // One settle never carries a mark further than the rules allow.
        const dx = m.pos.x - m.reqPos.x, dz = m.pos.z - m.reqPos.z, dy = m.pos.y - m.reqPos.y
        assert.ok(Math.hypot(dx, dz) <= 25, `sideways ${Math.hypot(dx, dz).toFixed(1)} cm: ${where}`)
        assert.ok(dy <= 25 + 1e-6 && dy >= -60 - 1e-6, `vertical ${dy.toFixed(1)} cm: ${where}`)
      }
      if (s.isBusy(m.id) && !m.held) {
        m.busyS += dt
        assert.ok(m.busyS <= MAX_JOB_S, `job still running after ${m.busyS.toFixed(2)} s: ${where}`)
      }
      if (!s.isBusy(m.id) && before[i].busy && !m.held && m.announced && (settledCalls[m.id] || 0) === 1 && moved) {
        // A finished move ends exactly on the announced target.
        assert.ok(Math.abs(m.pos.x - m.announced.x) < 1e-9 && Math.abs(m.pos.y - m.announced.y) < 1e-9 && Math.abs(m.pos.z - m.announced.z) < 1e-9,
          `ended at (${m.pos.x}, ${m.pos.y}, ${m.pos.z}), announced (${m.announced.x}, ${m.announced.y}, ${m.announced.z}): ${where}`)
      }
    })
    assert.ok(world.starts - world.stops === (world.running ? 1 : 0), `depth start/stop out of balance: seed ${seed} frame ${frames} starts ${world.starts} stops ${world.stops} running ${world.running}`)
    if (!marks.some((m) => m.held || s.isBusy(m.id))) assert.equal(world.running, false, `depth left on with nothing to place: seed ${seed} frame ${frames}`)
  }
  // End of session: everything released, answers stop coming.
  for (const m of marks) if (m.held) { m.held = false; request(m) }
  world.waiting = []
  for (let i = 0; i < 60 * 4; i++) s.update(1 / 60, false)
  for (const m of marks) assert.equal(s.isBusy(m.id), false, `seed ${seed}: ${m.id} still busy at the end`)
  assert.equal(world.running, false, `seed ${seed}: depth still on at the end`)
  assert.equal(world.starts, world.stops, `seed ${seed}: depth starts ${world.starts} != stops ${world.stops}`)
  return {writes: marks.reduce((a, m) => a + m.writes, 0), starts: world.starts}
}

test("glasses rules (no list): 200 random 3-minute placing sessions keep every invariant", () => {
  let writes = 0, starts = 0
  for (let seed = 1; seed <= 200; seed++) { const o = runSession(seed, false); writes += o.writes; starts += o.starts }
  assert.ok(writes > 1000, "the sessions must actually move marks (" + writes + " writes)")
  assert.ok(starts > 1000, "the sessions must actually start depth (" + starts + ")")
})

test("editor rules (Sunlit Room list on): 200 random 3-minute placing sessions keep every invariant", () => {
  let writes = 0
  for (let seed = 1001; seed <= 1200; seed++) writes += runSession(seed, true).writes
  assert.ok(writes > 1000, "the sessions must actually move marks (" + writes + " writes)")
})
