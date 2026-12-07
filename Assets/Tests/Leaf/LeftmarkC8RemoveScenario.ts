/**
 * Criterion 8 - the carer removes a mark. LEAF right hand: real drags on the marks and real
 * pinches on the setup buttons.
 * Owns: nothing in the Lens. It destroys both preset marks; LEAF resets the Lens before each run.
 * Inputs: global.leftmark (getState, getSetupInfo); SceneObjects Mark_A, Mark_B, LeftmarkSetupUI,
 *   RemoveButton, DoneButton, AddMarkButton.
 * Must not: remove or add a mark through a test hook; move the head. One head pose for the whole
 *   run, so the first-run panel stays where it opens.
 * TEST SETTING: N = 3 s (not the demo value). No step times a cue.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {LeafHandInteractor} from "Leaf.lspkg/Interactors/interactor/LeafTwoHandInteractor"
import {findSceneObjectByName} from "Leaf.lspkg/Utils/common/Utils"
import {
  SHELF_HEAD, SHELF_TASK,
  log, api, state, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, teardown
} from "./LeftmarkLeafHelpers"

/** Long enough to see a late close, a late move or a late second removal. */
const HOLD_S = 0.5
/** The panel is still when it moves less than this, cm. */
const STILL_CM = 0.1

function info(): any {
  const a = api()
  if (!a || typeof a.getSetupInfo !== "function") fail("global.leftmark.getSetupInfo missing (LeftmarkMain first-run hooks)")
  return a.getSetupInfo()
}

function panelPos(): vec3 {
  const o = findSceneObjectByName("LeftmarkSetupUI")
  if (!o) fail("SceneObject LeftmarkSetupUI not found")
  return o.getTransform().getWorldPosition()
}

function markGone(id: string): boolean {
  const o = findSceneObjectByName("Mark_" + id)
  return !o || isNull(o)
}

/** Hold a mark for 0.8 s: longer than the 0.5 s of an accidental pinch, so setup opens. */
async function grabMark(id: string): Promise<void> {
  const mark = findInteractableByName("Mark_" + id)
  if (!mark) fail("Interactable on Mark_" + id + " not found")
  await LeafHandInteractor.get("right").drag(mark, new vec3(0, 0, -0.2), 800)
  await waitFor((s) => s.setupActive === true, 0.5, "setup open after the drag of mark " + id)
}

/**
 * One real pinch on a setup button. Returns the panel position at the start of the pinch:
 * a dropped mark may still settle before that, and then the panel follows it.
 */
async function pinch(name: string): Promise<vec3> {
  const b = findInteractableByName(name, undefined, true)
  if (!b) fail(name + " interactable not found / not enabled while setup is active")
  const seen: vec3[] = []
  const unsub = b.onTriggerStart.add(() => { seen.push(panelPos()) })
  await LeafHandInteractor.get("right").trigger(b)
  unsub()
  check(seen.length === 1, "C8 one pinch reached " + name)
  return seen[0]
}

/** Setup stays open with mark B only, and the panel stays at `from`. */
async function watchOnlyB(from: vec3, what: string): Promise<void> {
  await watch(HOLD_S, (s) => {
    const i = info()
    if (!s.setupActive || !i.visible) return "setup closed"
    if (i.firstRun) return "first-run setup opened"
    if (i.markCount !== 1) return "markCount " + i.markCount
    const moved = panelPos().distance(from)
    return moved < STILL_CM ? null : "panel moved " + moved.toFixed(2) + " cm"
  }, what)
}

@component
export class LeftmarkC8RemoveScenario extends Scenario {
  async run(): Promise<void> {
    log("C8 START remove (driven by: LEAF right-hand drags and pinches; head pose override)")
    await freshStart()
    lookAt(SHELF_HEAD, SHELF_TASK)
    await sleep(300)
    const s0 = state()
    check(s0.setupActive === false && s0.marks.length === 2 && !!markById(s0, "A") && !!markById(s0, "B"),
      "C8 start: marks A and B, setup closed")

    // ---- 8a: drag mark A, setup opens ----
    await grabMark("A")
    check(info().visible === true && info().markCount === 2, "8a drag of mark A opened setup, markCount 2")

    // ---- 8b: Remove takes mark A away, setup stays ----
    const at1 = await pinch("RemoveButton")
    await waitFor((s) => info().markCount === 1 && s.marks.length === 1, 1, "one mark after Remove")
    check(markById(state(), "B") !== null && markGone("A") && !markGone("B"),
      "8b Remove destroyed Mark_A, markCount 1, only B left")
    await watchOnlyB(at1, "8b setup still visible, panel did not move")

    // ---- 8c: a second pinch has no mark to remove ----
    // With no mark to remove the UIKit button is inactive: its Interactable is off, and a LEAF
    // pinch on it would only time out. The log says which of the two cases ran.
    if (findInteractableByName("RemoveButton", undefined, true)) {
      const at2 = await pinch("RemoveButton")
      await watchOnlyB(at2, "8c second pinch on Remove did nothing: markCount 1, setup still visible")
    } else {
      const off = findSceneObjectByName("RemoveButton")
      check(!!off && off.isEnabledInHierarchy, "8c RemoveButton is shown but inactive, so it takes no pinch (no second pinch made)")
      await watchOnlyB(at1, "8c markCount 1, setup still visible")
    }
    check(markById(state(), "B") !== null && !markGone("B"), "8c mark B still there")

    // ---- 8d: Done closes setup, because mark B exists ----
    await pinch("DoneButton")
    await waitFor((s) => s.setupActive === false, 0.5, "setupActive false after Done")
    check(info().visible === false && info().markCount === 1, "8d Done closed setup, markCount 1")

    // ---- 8e: remove the last mark, first-run setup opens ----
    await grabMark("B")
    check(info().firstRun === false && info().markCount === 1, "8e drag of mark B opened setup, markCount 1")
    await pinch("RemoveButton")
    await waitFor((s) => info().markCount === 0 && s.marks.length === 0, 1, "no marks after Remove")
    const i5 = info()
    check(i5.firstRun === true && i5.visible === true && i5.hintVisible === true && markGone("B"),
      "8e last mark removed: Mark_B destroyed, markCount 0, firstRun true, hint shown")

    // ---- 8f: Add mark starts again from zero ----
    await sleep(300) // the button column takes its first-run layout
    await pinch("AddMarkButton")
    await waitFor((s) => info().markCount === 1 && s.marks.length === 1, 1, "one mark after Add mark")
    const i6 = info()
    check(i6.firstRun === false && i6.hintVisible === false && i6.visible === true,
      "8f Add mark: mark " + state().marks[0].id + " made, markCount 1, firstRun false, setup still open")
    check(!!findInteractableByName("RemoveButton", undefined, true), "8f RemoveButton takes a pinch again")
    teardown()
    log("C8 PASS")
  }
}
