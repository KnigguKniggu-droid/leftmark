/**
 * LeftmarkMarkSettler.ts — after a mark is dropped or added, stands it ON the surface under it.
 * Owns: the SurfaceProbe (world hit test), the wait for depth, the fallback to the stand-in
 *   furniture list, and the short ease that moves the mark (0.18 s, ease-out cubic).
 * Order per mark: warm-up (depth needs about two 5 Hz updates) -> one hit test -> move.
 *   No surface found: the mark stays exactly where it was dropped.
 * Fallback list: used only when the caller allows it (editor) AND this query got NO answer from
 *   the device. Measured in the preview: the hit test answers null when the surface under the
 *   mark is outside the camera's view or hidden behind furniture, which is the usual case for
 *   "Add mark" (the new mark is at eye level, the furniture top is far below the view).
 *   When the device DID see a surface there and it is not a top to stand on, the mark stays.
 *   The list describes the preview's Sunlit Room and nothing else.
 * Must not: move a mark that is held (the hand wins); decide cue timing; build visuals.
 */
import {PREVIEW_STANDIN_SURFACES, snapBaseToSurface} from "./LeftmarkSurfaceSnap"
import type {SnapFootprint, SnapResult} from "./LeftmarkSurfaceSnap"
import {SurfaceProbe} from "./LeftmarkSurfaceProbe"
import {LOG_TAG} from "./LeftmarkSceneContracts"

const SETTLE_S = 0.18
const DEPTH_WARMUP_S = 0.4
const ANSWER_TIMEOUT_S = 0.6
const MIN_MOVE_CM = 0.05
/** After a drop the hand is still at the mark. Ask no earlier than this, so the ray does not meet the hand. */
const RELEASE_WAIT_S = 0.3
/** Depth younger than this may not be ready: a null answer is then asked once more, RETRY_WAIT_S later. */
const EARLY_NULL_S = 1.5
const RETRY_WAIT_S = 0.5

export interface SettleTarget {
  /** Root of the mark; its world position is the bar's CENTRE. */
  root: SceneObject
  /** Centre height above the base, cm. */
  halfHeight: number
  footprint: SnapFootprint
  isHeld: () => boolean
}

type Phase = "warmup" | "asked" | "move"

interface Job {
  id: string
  target: SettleTarget
  phase: Phase
  t: number
  /** Shortest time in "warmup" before the ray is asked. */
  wait: number
  retried: boolean
  /** Number of the query now waiting; a late answer to an earlier query is ignored. */
  seq: number
  from: vec3
  to: vec3
}

export class MarkSettler {
  private probe = new SurfaceProbe()
  private jobs: Job[] = []
  private depthS = 0
  private useStandIns: boolean
  private onSettled: (id: string) => void

  /**
   * @param useStandIns allow the Sunlit Room fallback list (pass false on glasses)
   * @param onSettled called once when a mark starts to move to its place
   */
  constructor(useStandIns: boolean, onSettled: (id: string) => void) {
    this.useStandIns = useStandIns
    this.onSettled = onSettled
  }

  /** A drag started: start depth now, so it is ready at the drop. */
  noteGrab(): void {
    this.startDepth()
  }

  /** Ask for a settle of this mark (after a drop or an add). Replaces a running one. */
  request(id: string, target: SettleTarget): void {
    this.cancel(id)
    this.startDepth()
    this.jobs.push({id: id, target: target, phase: "warmup", t: 0, wait: RELEASE_WAIT_S, retried: false, seq: 0, from: vec3.zero(), to: vec3.zero()})
  }

  cancel(id: string): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      if (this.jobs[i].id === id) this.jobs.splice(i, 1)
    }
  }

  /** Where the mark's CENTRE will be when its move ends; null when no move is running. */
  pendingCentre(id: string): vec3 | null {
    for (const j of this.jobs) {
      if (j.id === id && j.phase === "move") return j.to
    }
    return null
  }

  /** True from request() until the mark has reached its place or was left where it is. */
  isBusy(id: string): boolean {
    for (const j of this.jobs) {
      if (j.id === id) return true
    }
    return false
  }

  update(dt: number, anyHeld: boolean): void {
    if (this.probe.isRunning()) this.depthS += dt
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const j = this.jobs[i]
      if (j.target.isHeld()) {
        this.jobs.splice(i, 1)
        continue
      }
      j.t += dt
      if (j.phase === "warmup") {
        if (j.t >= j.wait && (!this.probe.isRunning() || this.depthS >= DEPTH_WARMUP_S)) this.ask(j)
      } else if (j.phase === "asked") {
        if (j.t >= ANSWER_TIMEOUT_S) this.resolve(j, null, false)
      } else {
        const p = Math.min(1, j.t / SETTLE_S)
        const e = 1 - Math.pow(1 - p, 3)
        j.target.root.getTransform().setWorldPosition(vec3.lerp(j.from, j.to, e))
        if (p >= 1) this.remove(j)
      }
    }
    if (this.jobs.length === 0 && !anyHeld) this.stopDepth()
  }

  private ask(j: Job): void {
    j.phase = "asked"
    j.t = 0
    if (!this.probe.isRunning()) {
      this.resolve(j, null, false)
      return
    }
    const c = j.target.root.getTransform().getWorldPosition()
    const seq = ++j.seq
    this.probe.query({x: c.x, y: c.y - j.target.halfHeight, z: c.z}, (result, sawSurface) => {
      // The answer can come after a cancel, a re-grab or the timeout: only a waiting job takes it,
      // and only the answer to ITS current query (a late answer to the timed-out first query must
      // not end the retry; code review of 95a0747, finding 1).
      if (this.jobs.indexOf(j) < 0 || j.phase !== "asked" || seq !== j.seq) return
      this.resolve(j, result, sawSurface)
    })
  }

  /** sawSurface: the device returned a hit for this query (even one that is not a top). */
  private resolve(j: Job, fromWorld: SnapResult | null, sawSurface: boolean): void {
    j.seq++
    const c = j.target.root.getTransform().getWorldPosition()
    let result = fromWorld
    let how = "world hit test"
    if (!result && !sawSurface && this.useStandIns) {
      result = snapBaseToSurface(
        {x: c.x, y: c.y - j.target.halfHeight, z: c.z},
        PREVIEW_STANDIN_SURFACES,
        undefined,
        j.target.footprint
      )
      if (result) how = "stand-in list (" + result.surfaceId + ")"
    }
    // The device said nothing and depth has only just started: it may not be ready yet. Ask once more.
    if (!result && !sawSurface && !j.retried && this.probe.isRunning() && this.depthS < EARLY_NULL_S) {
      j.retried = true
      j.phase = "warmup"
      j.t = 0
      j.wait = RETRY_WAIT_S
      return
    }
    if (!result || result.movedCm < MIN_MOVE_CM) {
      const why = result ? "already on " + how : sawSurface ? "surface there is not a top, stays where dropped" : "no surface seen, stays where dropped"
      print(LOG_TAG + " settle " + j.id + ": " + why)
      this.remove(j)
      return
    }
    j.from = c
    j.to = new vec3(result.base.x, result.base.y + j.target.halfHeight, result.base.z)
    j.phase = "move"
    j.t = 0
    print(LOG_TAG + " settle " + j.id + ": " + how + ", moves " + result.movedCm.toFixed(1) + " cm")
    this.onSettled(j.id)
  }

  private remove(j: Job): void {
    const i = this.jobs.indexOf(j)
    if (i >= 0) this.jobs.splice(i, 1)
  }

  private startDepth(): void {
    if (this.probe.isRunning()) return
    this.depthS = 0
    this.probe.start()
  }

  private stopDepth(): void {
    if (this.probe.isRunning()) this.probe.stop()
  }
}
