// Option keepRing: after a look that a cue prompted, only the ring stays, for up to 3 s.
// Head pose override, TEST N = 3 s. The option is off in the Lens; this test switches it on and off again.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK,
  log, api, nowS, fail, check, freshStart, waitFor, lookAt, nextFrame, markChildEnabled, teardown
} from "./LeftmarkLeafHelpers"
import {markA, faceTaskRunning, glanceAtA} from "./LeftmarkPoseCommon"

const ringVisible = (): boolean => (global as any).leftmark.getDemoInfo().ringVisible === true
const setKeepRing = (on: boolean): void => (global as any).leftmark.setKeepRing(on)

/** Waits until the ring is gone. Returns the seconds. */
async function ringGone(limitS: number): Promise<number> {
  const t0 = nowS()
  while (ringVisible()) {
    if (nowS() - t0 > limitS) fail("C11 ring still visible after " + limitS + " s")
    await nextFrame()
  }
  return nowS() - t0
}

async function cueThenLook(): Promise<void> {
  await faceTaskRunning()
  await waitFor((s) => s.cueActive === true, TEST_N_S + 3, "cue start")
  await waitFor((s) => s.beadVisible === true, 2.5, "bead on")
  const t0 = nowS()
  lookAt(SHELF_HEAD, markA())
  await waitFor((s) => !s.cueActive && !s.beadVisible && s.litSideCm === 0 && !markChildEnabled("A", "Glow1"), 2, "cue output gone")
  check(nowS() - t0 <= 0.5, "C11 cue output gone in " + (nowS() - t0).toFixed(3) + " s, as without the option")
}

@component
export class LeftmarkC11StayRingScenario extends Scenario {
  async run(): Promise<void> {
    log("C11 START the ring stays (driven by: head pose override; TEST N = " + TEST_N_S + " s)")
    try {
      await freshStart()
      setKeepRing(true)
      await cueThenLook()
      check(ringVisible(), "C11a the ring stays after the cued look")
      const stay = await ringGone(5)
      check(stay > 2.4 && stay < 3.8, "C11a ring gone " + stay.toFixed(2) + " s later")

      await cueThenLook()
      check(ringVisible(), "C11b the ring stays again")
      lookAt(SHELF_HEAD, SHELF_TASK)
      const away = await ringGone(3)
      check(away < 1.0, "C11b head back at the task: ring gone in " + away.toFixed(2) + " s")

      await faceTaskRunning()
      await glanceAtA(0.6)
      check(!ringVisible(), "C11c a look without a cue shows no ring")

      const g = (global as any).leftmark
      await cueThenLook()
      check(ringVisible(), "C11e ring stays before an engine reset")
      api().resetEngine()
      check(!ringVisible(), "C11e engine reset: ring gone at once")

      await cueThenLook()
      check(ringVisible(), "C11f ring stays before Show me")
      check(g.showMe() === true, "C11f Show me started")
      check((await ringGone(1)) < 0.4, "C11f Show me: ring gone")
      api().resetEngine()

      await cueThenLook()
      check(ringVisible(), "C11g ring stays before setup opens")
      const added = api().addMark()
      check((await ringGone(1)) < 0.4, "C11g setup opened by Add mark: ring gone")
      api().moveMark(added, 0, 0, 400) // out of the way of the next cue
      api().done()

      setKeepRing(false)
      await cueThenLook()
      check((await ringGone(1)) < 0.3, "C11d option off: the ring goes with the cue")

      setKeepRing(true)
      await cueThenLook()
      check(ringVisible(), "C11h ring stays before all marks go")
      g.removeAllMarks()
      check(!ringVisible(), "C11h all marks removed: ring gone at once")
      g.openFirstRunSetup() // the state that a device shows at its first start
    } finally {
      setKeepRing(false)
      teardown()
    }
    log("C11 PASS")
  }
}
