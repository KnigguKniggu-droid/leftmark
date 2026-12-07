/**
 * LeftmarkGrabGuard.ts - tells a grab of a mark from an accidental pinch on it.
 * Why: a wearer who eats and pinches while the hand ray crosses a mark must not open setup,
 *   end a running cue or zero the count.
 * Rule, setup closed at the pinch: the pinch is a grab only when the mark is GRAB_MOVE_CM or more
 *   from its start point, or the pinch has lasted GRAB_HOLD_S or more. A pinch that ends earlier
 *   was accidental: the mark goes back to its start point and nothing else happens.
 * Rule, setup open at the pinch: a grab at once (fine adjustment).
 * Setup is read at the pinch only, so one hand that opens setup cannot turn an accidental
 *   pinch of the other hand into a grab.
 * Owns: one state per mark; the caller keeps one GrabGuard for each mark.
 * Honest limit: an accidental pinch of GRAB_HOLD_S or more (a spoon held on the ray) is still a grab.
 * Must not: use the Lens API (Node tests: tests/LeftmarkGrabGuard.test.mjs); move the mark.
 */
export interface GuardVec3 {
  x: number
  y: number
  z: number
}

export const GRAB_MOVE_CM = 3
export const GRAB_HOLD_S = 0.5
/** Longest time one frame can add, s: a stalled frame cannot turn a short pinch into a grab. */
const MAX_STEP_S = 0.1

type GrabPhase = "idle" | "pending" | "grabbed"

/** What the end of a pinch means: put the mark back, drop it, or nothing (no pinch was open). */
export type PinchEnd = "back" | "drop" | "none"

export class GrabGuard {
  private phase: GrabPhase = "idle"
  private home: GuardVec3 = {x: 0, y: 0, z: 0}
  private heldS = 0
  private lastS = 0

  /** A pinch starts at time nowS with the mark at pos. True: it is a grab now. */
  start(nowS: number, pos: GuardVec3, setupOpen: boolean): boolean {
    if (this.phase === "pending") return false // second hand or missed end: the first start point stays
    this.phase = setupOpen ? "grabbed" : "pending"
    this.home = {x: pos.x, y: pos.y, z: pos.z}
    this.heldS = 0
    this.lastS = nowS
    return setupOpen
  }

  /** Call every frame while the pinch lasts. True once: in the frame that makes it a grab. */
  update(nowS: number, pos: GuardVec3): boolean {
    if (this.phase !== "pending") return false
    this.heldS += Math.min(MAX_STEP_S, Math.max(0, nowS - this.lastS))
    this.lastS = nowS
    const dx = pos.x - this.home.x
    const dy = pos.y - this.home.y
    const dz = pos.z - this.home.z
    const moved = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (moved < GRAB_MOVE_CM && this.heldS < GRAB_HOLD_S) return false
    this.phase = "grabbed"
    return true
  }

  /** The pinch ended, was cancelled, or the hand was lost. Safe to call again. */
  end(): PinchEnd {
    const was = this.phase
    this.phase = "idle"
    return was === "pending" ? "back" : was === "grabbed" ? "drop" : "none"
  }

  /** A pinch is open and is not (yet) a grab. */
  isPending(): boolean {
    return this.phase === "pending"
  }

  isGrabbed(): boolean {
    return this.phase === "grabbed"
  }

  /** Where the mark stood when the last pinch started. */
  getHome(): GuardVec3 {
    return this.home
  }
}
