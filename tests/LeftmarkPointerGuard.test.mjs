// Node unit tests of the pointer guard (LeftmarkPointerGuard.ts): no pointer disc in normal use.
// Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts", "LeftmarkPointerGuard.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-pointer-test-"))
writeFileSync(join(out, "guard.mjs"), stripTypeScriptTypes(readFileSync(src, "utf8"), {mode: "strip"}))
const {PointerGuard} = await import(pathToFileURL(join(out, "guard.mjs")).href)

/** Stand-in for InteractionKit's cursor: counts the suppressions like the real one. */
function fakeCursor() {
  const c = {
    suppressions: 0,
    acquired: 0,
    interactor: {currentInteractable: null},
    acquireVisibilitySuppression() {
      c.suppressions++
      c.acquired++
      return {release: () => c.suppressions--}
    }
  }
  return c
}

test("normal use: every pointer is hidden, with one suppression however many frames pass", () => {
  const a = fakeCursor(), b = fakeCursor()
  const g = new PointerGuard(() => [a, b])
  for (let i = 0; i < 100; i++) g.update(false)
  assert.deepEqual([a.suppressions, a.acquired, b.suppressions, b.acquired], [1, 1, 1, 1])
})

test("a pointer on a mark or a button shows; the other one stays hidden", () => {
  const a = fakeCursor(), b = fakeCursor()
  const g = new PointerGuard(() => [a, b])
  g.update(false)
  a.interactor.currentInteractable = {}
  g.update(false)
  assert.deepEqual([a.suppressions, b.suppressions], [0, 1])
  a.interactor.currentInteractable = null
  g.update(false)
  assert.equal(a.suppressions, 1)
})

test("setup open: all pointers show; setup closed: they hide again", () => {
  const a = fakeCursor()
  const g = new PointerGuard(() => [a])
  g.update(false)
  g.update(true)
  assert.equal(a.suppressions, 0)
  g.update(false)
  assert.equal(a.suppressions, 1)
})

test("pointers that InteractionKit makes later are found; a pointer with no interactor hides", () => {
  let list = []
  const g = new PointerGuard(() => list)
  g.update(false)
  const a = fakeCursor()
  a.interactor = null
  list = [a]
  g.update(false)
  assert.equal(a.suppressions, 1)
})
