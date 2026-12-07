// Node unit tests of the saved carer setup (LeftmarkMemory.ts): bad data gives defaults, nothing throws.
// Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts")
const out = mkdtempSync(join(tmpdir(), "leftmark-memory-test-"))
// The memory takes the list of waits from the cue logic, which needs the geometry.
for (const name of ["LeftmarkGeometry", "LeftmarkCueLogic", "LeftmarkMemory"]) {
  const js = stripTypeScriptTypes(readFileSync(join(src, name + ".ts"), "utf8"), {mode: "strip"})
  writeFileSync(join(out, name + ".mjs"), js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"'))
}
const {SetupMemory} = await import(pathToFileURL(join(out, "LeftmarkMemory.mjs")).href)
const {WAIT_STEPS_S, nextWait} = await import(pathToFileURL(join(out, "LeftmarkCueLogic.mjs")).href)

const KEY = "leftmark.setup.v1"
const DEFAULTS = {waitS: null, marks: []}
const mark = (anchorId, lengthCm = 30, upright = true) => ({anchorId, lengthCm, upright})

/** Stand-in for GeneralDataStore: "" for a missing key. Methods named in `broken` throw. */
function fakeStore(text) {
  const data = new Map(text === undefined ? [] : [[KEY, text]])
  const broken = new Set()
  const run = (name, f) => (...args) => {
    if (broken.has(name)) throw new Error(name + " failed")
    return f(...args)
  }
  return {
    data,
    broken,
    has: run("has", (k) => data.has(k)),
    getString: run("getString", (k) => data.get(k) ?? ""),
    putString: run("putString", (k, v) => void data.set(k, v)),
    remove: run("remove", (k) => void data.delete(k))
  }
}
const open = (store) => new SetupMemory(store, () => {})
const loadText = (text) => open(fakeStore(text)).load()
const loadMarks = (marks) => loadText(JSON.stringify({waitS: 10, marks})).marks

test("no store: defaults, saves return false, clear does nothing", () => {
  const m = open(null)
  assert.deepEqual(m.load(), DEFAULTS)
  assert.deepEqual([m.saveWait(10), m.saveMarks([mark("a")])], [false, false])
  m.clear()
})

test("an empty store gives the defaults", () => {
  assert.deepEqual(open(fakeStore()).load(), DEFAULTS)
})

test("every wait that nextWait can give is saved and comes back in a new session", () => {
  const seen = []
  for (let w = nextWait(0); !seen.includes(w); w = nextWait(w)) seen.push(w)
  assert.deepEqual(seen, WAIT_STEPS_S)
  for (const w of seen) {
    const store = fakeStore()
    assert.equal(open(store).saveWait(w), true)
    assert.equal(open(store).load().waitS, w)
  }
})

test("a wait that is not a choice: not saved, and not loaded; the saved marks stay", () => {
  const store = fakeStore()
  const m = open(store)
  m.saveWait(20)
  for (const bad of [7, 0, -5, 61, NaN, Infinity, "10", null, undefined, [10]]) {
    assert.equal(m.saveWait(bad), false)
    assert.equal(m.load().waitS, 20)
    assert.deepEqual(loadText(JSON.stringify({waitS: bad, marks: [mark("a")]})), {waitS: null, marks: [mark("a")]})
  }
})

test("bad content gives the defaults, and the next save repairs it", () => {
  for (const text of ["", "{", "not json", "null", "true", "5", "\"x\"", "[]", "{}", "{\"waitS\":{},\"marks\":{}}"]) {
    const store = fakeStore(text)
    assert.deepEqual(open(store).load(), DEFAULTS, text)
    assert.equal(open(store).saveWait(15), true, text)
    assert.deepEqual(open(store).load(), {waitS: 15, marks: []}, text)
  }
})

test("marks of a wrong type give no marks; the saved wait stays", () => {
  for (const marks of [null, 3, "a", {}, {0: mark("a"), length: 1}]) {
    assert.deepEqual(loadText(JSON.stringify({waitS: 30, marks})), {waitS: 30, marks: []})
  }
})

test("bad marks are dropped and good ones stay; 5 cm and 60 cm are allowed", () => {
  const good = [mark("a", 5), mark("b", 60, false)]
  const bad = [null, 4, "a", [], {}, mark(""), mark("  "), mark(7), mark("c", 4.99), mark("c", 60.01),
    mark("c", "30"), mark("c", NaN), mark("c", 30, "yes"), {anchorId: "c", lengthCm: 30}]
  assert.deepEqual(loadMarks([good[0], ...bad, good[1]]), good)
  const store = fakeStore()
  assert.equal(open(store).saveMarks([good[0], ...bad, good[1]]), true)
  assert.deepEqual(JSON.parse(store.data.get(KEY)), {waitS: null, marks: good})
})

test("at most 4 marks, on load and on save; dropped marks do not use a place", () => {
  const five = ["a", "b", "c", "d", "e"].map((id) => mark(id))
  assert.deepEqual(loadMarks([mark(""), ...five]), five.slice(0, 4))
  const store = fakeStore()
  open(store).saveMarks(five)
  assert.deepEqual(JSON.parse(store.data.get(KEY)).marks, five.slice(0, 4))
})

test("a repeated anchor id counts once; unknown fields are not kept", () => {
  assert.deepEqual(loadMarks([{...mark("a"), junk: 1}, mark("a", 24), mark("b")]), [mark("a"), mark("b")])
})

test("saveWait keeps the marks, saveMarks keeps the wait, all under one key", () => {
  const store = fakeStore()
  const m = open(store)
  m.saveMarks([mark("a"), mark("b", 24, false)])
  m.saveWait(45)
  assert.deepEqual(m.load(), {waitS: 45, marks: [mark("a"), mark("b", 24, false)]})
  m.saveMarks([])
  assert.deepEqual(m.load(), {waitS: 45, marks: []})
  assert.deepEqual([...store.data.keys()], [KEY])
})

test("clear forgets the setup and leaves other keys alone", () => {
  const store = fakeStore()
  store.data.set("other", "x")
  const m = open(store)
  m.saveWait(10)
  m.clear()
  assert.deepEqual(m.load(), DEFAULTS)
  assert.deepEqual([...store.data.keys()], ["other"])
})

test("a store that throws: no throw gets out, one line is logged, the saved setup is not changed", () => {
  const saved = JSON.stringify({waitS: 20, marks: [mark("a")]})
  const calls = {
    has: [(m) => m.load(), (m) => m.saveWait(10), (m) => m.saveMarks([])],
    getString: [(m) => m.load(), (m) => m.saveWait(10), (m) => m.saveMarks([])],
    putString: [(m) => m.saveWait(10), (m) => m.saveMarks([])],
    remove: [(m) => m.clear()]
  }
  for (const [name, list] of Object.entries(calls)) {
    for (const call of list) {
      const store = fakeStore(saved)
      store.broken.add(name)
      const lines = []
      const result = call(new SetupMemory(store, (l) => lines.push(l)))
      assert.ok(result === false || result === undefined || (result.waitS === null && result.marks.length === 0), name)
      assert.equal(lines.length, 1, name)
      assert.equal(store.data.get(KEY), saved, name)
    }
  }
})
