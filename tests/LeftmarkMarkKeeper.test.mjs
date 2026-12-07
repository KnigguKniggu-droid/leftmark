// Node unit tests of the mark keeper (LeftmarkMarkKeeper.ts) with a fake anchor port.
// Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts", "LeftmarkMarkKeeper.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-keeper-test-"))
writeFileSync(join(out, "keeper.mjs"), stripTypeScriptTypes(readFileSync(src, "utf8"), {mode: "strip"}))
const {MarkKeeper} = await import(pathToFileURL(join(out, "keeper.mjs")).href)

const rejections = []
process.on("unhandledRejection", (e) => rejections.push(e))

const at = (x) => ({x, y: 0, z: 0})
const saved = (anchorId) => ({anchorId, lengthCm: 30, upright: true})
const mark = (id, x) => ({id, pos: at(x), lengthCm: 30, upright: true})
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
}

/** Fake port. With manual = true each save waits for finishSave(). */
function rig(overrides = {}) {
  const r = {log: [], places: {}, waiting: [], inFlight: 0, maxInFlight: 0, count: 0, manual: false}
  r.port = {
    open: async () => true,
    save: async (pos) => {
      r.inFlight++
      r.maxInFlight = Math.max(r.maxInFlight, r.inFlight)
      r.log.push("save " + pos.x)
      if (r.manual) await new Promise((res) => r.waiting.push(res))
      r.inFlight--
      const id = "new" + ++r.count
      r.log.push("done " + id)
      return id
    },
    restore: async (id, onPlace) => {
      r.places[id] = onPlace
      return true
    },
    forget: async (id) => void r.log.push("forget " + id),
    ...overrides
  }
  r.finishSave = async () => {
    r.waiting.shift()()
    await flush()
  }
  r.found = []
  r.moved = []
  r.nothing = 0
  r.lists = []
  r.keeper = new MarkKeeper(r.port, {
    onFound: (s, pos) => {
      r.found.push([s.anchorId, pos.x])
      return !r.full
    },
    onMoved: (id, pos) => r.moved.push([id, pos.x]),
    onNothingFound: () => r.nothing++,
    onSaved: (list) => r.lists.push(list.map((s) => s.anchorId))
  })
  return r
}

async function startFound(r, ...ids) {
  r.keeper.start(ids.map(saved))
  await flush()
  ids.forEach((id, i) => r.places[id](at(i * 100)))
}

test("found: onFound once, then onMoved; lost (null) changes nothing; no onNothingFound later", async () => {
  const r = rig()
  r.keeper.start([saved("a")])
  await flush()
  r.places.a(null)
  assert.deepEqual(r.found, [])
  r.places.a(at(5))
  r.places.a(at(6))
  r.places.a(null)
  r.places.a(at(7))
  r.keeper.update(60)
  assert.deepEqual([r.found, r.moved, r.nothing], [[["a", 5]], [["a", 6], ["a", 7]], 0])
})

test("none found: silent at 29.9 s, one call at 30 s, and a late place still counts", async () => {
  const r = rig()
  r.keeper.start([saved("a"), saved("b")])
  await flush()
  r.keeper.update(29.9)
  assert.equal(r.nothing, 0)
  r.keeper.update(0.2)
  r.keeper.update(60)
  assert.equal(r.nothing, 1)
  r.places.b(at(3))
  assert.deepEqual(r.found, [["b", 3]])
})

test("open rejects, throws or answers false: onNothingFound at once, saved marks stay in the list", async () => {
  const bad = [async () => { throw new Error("x") }, () => { throw new Error("x") }, async () => false]
  for (const open of bad) {
    const r = rig({open})
    r.keeper.start([saved("a")])
    await flush()
    r.keeper.update(60)
    assert.equal(r.nothing, 1)
    r.keeper.sync([mark("m", 1)])
    await flush()
    assert.deepEqual([r.lists, r.log], [[["a"]], []])
  }
})

test("every restore fails: tried again every 5 s, onNothingFound only at the limit", async () => {
  const none = rig({restore: async (id) => { if (id === "a") throw new Error("x"); return false }})
  none.keeper.start([saved("a"), saved("b")])
  await flush()
  none.keeper.update(29)
  assert.equal(none.nothing, 0)
  none.keeper.update(1)
  assert.equal(none.nothing, 1)
  let tries = 0
  const late = rig({restore: async (id, onPlace) => {
    if (++tries < 3) return false
    onPlace(at(7))
    return true
  }})
  late.keeper.start([saved("a")])
  for (let i = 0; i < 40; i++) {
    await flush()
    late.keeper.update(1)
  }
  assert.deepEqual([tries, late.found, late.nothing], [3, [["a", 7]], 0])
})

test("no room for a found mark: it is not deleted, and it is offered again", async () => {
  const r = rig()
  r.full = true
  await startFound(r, "a")
  r.keeper.sync([mark("m1", 50)])
  await flush()
  assert.deepEqual(r.log, ["save 50", "done new1"], "no forget")
  assert.deepEqual(r.lists, [["new1", "a"]], "marks of this session come first")
  r.full = false
  r.places.a(at(1))
  assert.deepEqual(r.found, [["a", 0], ["a", 1]])
})

test("isWaiting: only for an anchor that the service knows and that has no place yet", async () => {
  const gone = rig({restore: async () => false})
  gone.keeper.start([saved("a")])
  const closed = rig({open: async () => false})
  closed.keeper.start([saved("a")])
  const away = rig()
  away.keeper.start([saved("a")])
  await flush()
  assert.deepEqual([gone, closed, away].map((r) => r.keeper.isWaiting()), [false, false, true])
  away.places.a(at(0))
  assert.equal(away.keeper.isWaiting(), false)
})

test("the new list is stored before the old anchor is deleted", async () => {
  const r = rig({forget: () => new Promise(() => {})})
  await startFound(r, "a")
  r.keeper.sync([mark("a", 20)])
  await flush()
  assert.deepEqual(r.lists, [["new1"]], "a delete that never ends must not lose the mark")
})

test("empty saved list: no onNothingFound, and the first setup saves one mark after another", async () => {
  const r = rig()
  r.keeper.start([])
  await flush()
  r.keeper.update(60)
  r.keeper.sync([mark("m1", 1), mark("m2", 2)])
  await flush()
  assert.deepEqual([r.nothing, r.maxInFlight, r.lists], [0, 1, [["new1", "new2"]]])
  assert.deepEqual(r.log, ["save 1", "done new1", "save 2", "done new2"])
})

test("move: up to 1 cm keeps the anchor; more saves the new anchor first, then deletes the old one", async () => {
  const r = rig()
  await startFound(r, "a")
  r.keeper.sync([mark("a", 1)])
  await flush()
  assert.deepEqual([r.log, r.lists], [[], [["a"]]])
  r.keeper.sync([mark("a", 1.5)])
  await flush()
  assert.deepEqual([r.log, r.lists[1]], [["save 1.5", "done new1", "forget a"], ["new1"]])
  r.places.a(at(0))
  assert.deepEqual(r.moved, [], "the old anchor must not pull the mark back")
  r.keeper.sync([mark("a", 20)])
  await flush()
  assert.deepEqual([r.log.slice(3), r.lists[2]], [["save 20", "done new2", "forget new1"], ["new2"]])
})

test("an anchor correction is not a move, even when it comes between sync and its run", async () => {
  const r = rig()
  await startFound(r, "a")
  r.places.a(at(8))
  r.keeper.sync([mark("a", 8)])
  r.places.a(at(12))
  await flush()
  assert.deepEqual([r.log, r.moved], [[], [["a", 8], ["a", 12]]])
})

test("save rejects: the old anchor stays, a new mark is not listed, the next sync tries again", async () => {
  const r = rig()
  const save = r.port.save
  r.port.save = async () => { throw new Error("x") }
  await startFound(r, "a")
  r.keeper.sync([mark("a", 50), mark("m", 9)])
  await flush()
  assert.deepEqual([r.log, r.lists], [[], [["a"]]])
  r.places.a(at(0.6))
  assert.deepEqual(r.moved, [], "the mark stays where the carer put it")
  r.port.save = save
  r.keeper.sync([mark("a", 50), mark("m", 9)])
  await flush()
  assert.deepEqual(r.lists[1], ["new1", "new2"])
})

test("remove: the anchor is deleted and leaves the list, also when the delete rejects", async () => {
  const r = rig()
  await startFound(r, "a", "b")
  r.keeper.sync([mark("b", 100)])
  await flush()
  assert.deepEqual([r.log, r.lists], [["forget a"], [["b"]]])
  r.port.forget = async () => { throw new Error("x") }
  r.keeper.sync([])
  await flush()
  assert.deepEqual(r.lists[1], [])
})

test("sync during sync: one save at a time, one more run, with the newest list", async () => {
  const r = rig()
  r.manual = true
  r.keeper.start([])
  r.keeper.sync([mark("m1", 1)])
  await flush()
  r.keeper.sync([mark("m1", 1), mark("skipped", 2)])
  r.keeper.sync([mark("m1", 40), mark("m3", 3)])
  await flush()
  assert.deepEqual(r.log, ["save 1"])
  await r.finishSave()
  await r.finishSave()
  await r.finishSave()
  assert.deepEqual(r.log, ["save 1", "done new1", "save 40", "done new2", "save 3", "done new3", "forget new1"])
  assert.deepEqual([r.maxInFlight, r.lists], [1, [["new1"], ["new2", "new3"]]])
})

test("a mark removed while its first save runs is deleted by the next run", async () => {
  const r = rig()
  r.manual = true
  r.keeper.start([])
  r.keeper.sync([mark("m1", 1)])
  await flush()
  r.keeper.sync([])
  await r.finishSave()
  assert.deepEqual([r.log, r.lists], [["save 1", "done new1", "forget new1"], [["new1"], []]])
})

test("sync before a saved mark is found: not deleted, still listed, also when found during the run", async () => {
  const r = rig()
  r.manual = true
  r.keeper.start([saved("a"), saved("b")])
  await flush()
  r.keeper.sync([mark("m", 1)])
  await flush()
  r.places.a(at(70))
  await r.finishSave()
  assert.deepEqual([r.log, r.lists], [["save 1", "done new1"], [["a", "new1", "b"]]])
  assert.deepEqual(r.found, [["a", 70]])
  r.keeper.sync([mark("m", 1)])
  await flush()
  assert.deepEqual([r.log.slice(2), r.lists[1]], [["forget a"], ["new1", "b"]], "a was found, so now it counts as removed")
})

test("handlers that throw do not stop the keeper; sync before start does nothing", async () => {
  const r = rig()
  let calls = 0
  const boom = () => { calls++; throw new Error("handler") }
  const k = new MarkKeeper(r.port, {onFound: boom, onMoved: boom, onNothingFound: boom, onSaved: boom, onError: boom})
  k.sync([mark("early", 1)])
  await flush()
  assert.deepEqual([calls, r.log], [0, []])
  k.start([saved("a")])
  await flush()
  r.places.a(at(1))
  r.places.a(at(2))
  k.sync([mark("a", 2)])
  await flush()
  k.sync([mark("a", 2)])
  await flush()
  assert.equal(calls, 4)
})

test("no promise was left without a catch", async () => {
  await flush()
  assert.deepEqual(rejections, [])
})
