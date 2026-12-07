/**
 * LeftmarkShowMe.ts
 * Owns: the labelled demonstration ("Show me"). It runs the REAL rules in a second CueEngine
 *   with a 1 s wait, so chimes, bead schedule, look rule and clear are the tested ones. LeftmarkMain
 *   pauses the wearer's engine meanwhile, as setup does: its wait and its history stay, its
 *   count of seconds starts again from 0 after the demonstration.
 * Phases: aim (until the cue starts) -> cue -> end (last caption) -> done. One cue, never two.
 * Target: a real mark, or a stand-in bar (DEMO_ID) when no real mark is being set up.
 * Must not: use any Lens Studio type or global. It runs under plain Node
 *   (LeftmarkShowMe.test.mjs). Erasable TypeScript only.
 */

import {CueEngine} from "./LeftmarkCueLogic"
import type {CueConfig, CueEvent, HeadSample} from "./LeftmarkCueLogic"
import {WORLD_UP, add, angleBetweenDeg, cross, dot, horizontal, horizontalDistance, length, normalize, scale, signedYawRightDeg, sub} from "./LeftmarkGeometry"
import type {Vec3} from "./LeftmarkGeometry"

export const DEMO_ID = "demo"
/** Half length of the stand-in bar, cm: its foot is this far below its centre. */
export const DEMO_HALF_CM = 15

/** Design choices, no published values. */
export const SHOW_ME = {
  aimDeg: 20, // the panel stands beside the mark: the wait starts only when the head is this far right of it
  waitS: 1,
  giveUpS: 15, // with no cue; starts again ONCE, when the head first comes to the right of the mark
  endS: 3,
  standInDeg: 40, // left of the gaze, outside the view
  standInCm: 100,
  standInDropCm: 10, // a level turn left ends 5.7 degrees from the centre, inside the look rule
  cardWalkCm: 50
}

export type DemoPhase = "aim" | "cue" | "end" | "done"

export interface DemoStep {
  events: CueEvent[]
  /** Head to target during the cue, otherwise null. */
  lookAngleDeg: number | null
  /** Full caption: the title, and one or two lines under it outside the cue. "" when done. */
  text: string
  done: boolean
}

/** The only line during the cue: the chime and the bead give the direction. */
const TITLE = "DEMONSTRATION, short wait"
/** Lines of 36 characters at most, two under the title: the text area holds three lines. */
const TEXT_AIM_STAND_IN = "Look ahead. The cue comes soon."
const TEXT_AIM_MARK = "Look right, at the task."
const TEXT_LOOK_STAND_IN = "The head reached the mark.\nThe cue is gone."
const TEXT_LOOK_MARK = "The cue is gone.\nOptional: what is beside the mark?"
const TEXT_OTHER_END = "The cue has ended."
const TEXT_NO_CUE = "No cue came. Next time,\nlook at the task and keep still."

/** Shorter than this (horizontal part of a unit vector): no usable heading. */
const MIN_HEADING = 0.05
const ROUTED = ["cueStart", "chime", "beadPulse", "looked", "cueEnd"]

/** Centre of the stand-in bar: left of the gaze on the head's OWN left, a little below the eyes. */
export function standInCentre(head: HeadSample): Vec3 {
  const look = horizontal(head.dir)
  const toLeft = scale(horizontal(head.right), -1)
  let ahead: Vec3 = {x: 0, y: 0, z: -1}
  let left: Vec3 = {x: -1, y: 0, z: 0}
  if (length(look) > MIN_HEADING) {
    ahead = normalize(look)
    // Square to the gaze; only the side comes from the right vector.
    left = cross(WORLD_UP, ahead)
    if (dot(left, toLeft) < 0) left = scale(left, -1)
  } else if (length(toLeft) > MIN_HEADING) {
    left = normalize(toLeft)
    ahead = cross(left, WORLD_UP)
  }
  const a = (SHOW_ME.standInDeg * Math.PI) / 180
  const flat = add(scale(ahead, SHOW_ME.standInCm * Math.cos(a)), scale(left, SHOW_ME.standInCm * Math.sin(a)))
  return {x: head.pos.x + flat.x, y: head.pos.y - SHOW_ME.standInDropCm, z: head.pos.z + flat.z}
}

/** True when the head is more than cardWalkCm (horizontal) from where the start card opened. */
export function startCardLeft(openedAt: Vec3, now: Vec3): boolean {
  return horizontalDistance(openedAt, now) > SHOW_ME.cardWalkCm
}

export class ShowMe {
  private readonly engine: CueEngine
  private readonly targetId: string
  private phase: DemoPhase = "aim"
  private phaseS = 0
  private endText = TEXT_OTHER_END
  /** The head has been to the right of the target. */
  private wasReady = false

  /** targetId = a real mark id, or DEMO_ID for the stand-in. cfg = the wearer's settings. */
  constructor(cfg: Partial<CueConfig>, targetId: string) {
    this.targetId = targetId
    this.engine = new CueEngine(
      Object.assign({}, cfg, {
        baseNSeconds: SHOW_ME.waitS,
        nFloorSeconds: SHOW_ME.waitS,
        nCapSeconds: 4 * SHOW_ME.waitS,
        fadingEnabled: false,
        stillHoldS: 0.3,
        zonePitchDeg: 60, // a gaze down at the table must still give the cue
        armRangeCm: 300
      })
    )
  }

  getTargetId(): string {
    return this.targetId
  }

  getPhase(): DemoPhase {
    return this.phase
  }

  update(dt: number, head: HeadSample, targetPos: Vec3): DemoStep {
    const dtS = typeof dt === "number" && isFinite(dt) && dt > 0 ? dt : 0
    let events: CueEvent[] = []
    let angle = 0
    if (this.phase === "aim" || this.phase === "cue") {
      const toTarget = sub(targetPos, head.pos)
      angle = angleBetweenDeg(head.dir, toTarget)
      const ready = angle >= SHOW_ME.aimDeg && signedYawRightDeg(head.dir, toTarget, head.right) >= SHOW_ME.aimDeg
      const hold = this.phase === "aim" && !ready
      events = this.engine.update(dtS, head, [{id: this.targetId, pos: targetPos}], hold).filter((e) => ROUTED.indexOf(e.type) >= 0)
      if (ready && !this.wasReady) {
        // A late turn to the task still gets its cue.
        this.wasReady = true
        if (this.phase === "aim") this.phaseS = 0
      }
      this.phaseS += dtS
      for (const e of events) {
        if (e.type === "cueStart") this.enter("cue")
        else if (e.type === "cueEnd") {
          if (e.reason === "look") this.endText = this.targetId === DEMO_ID ? TEXT_LOOK_STAND_IN : TEXT_LOOK_MARK
          this.enter("end")
        }
      }
      if (this.phase === "aim" && this.phaseS >= SHOW_ME.giveUpS - 1e-9) {
        this.endText = TEXT_NO_CUE
        this.enter("end")
      }
    } else if (this.phase === "end") {
      // The engine rests from here on: it would start a second cue 1 s later.
      this.phaseS += dtS
      if (this.phaseS >= SHOW_ME.endS - 1e-9) this.enter("done")
    }
    return {
      events: events,
      lookAngleDeg: this.phase === "cue" ? angle : null,
      text: this.text(),
      done: this.phase === "done"
    }
  }

  /** Ends it now. Returns the cueEnd event to route when a cue was on. */
  stop(): CueEvent[] {
    const events = this.phase === "cue" ? this.engine.reset() : []
    this.enter("done")
    return events
  }

  private enter(phase: DemoPhase): void {
    this.phase = phase
    this.phaseS = 0
  }

  private text(): string {
    if (this.phase === "aim") return TITLE + "\n" + (this.targetId === DEMO_ID ? TEXT_AIM_STAND_IN : TEXT_AIM_MARK)
    if (this.phase === "cue") return TITLE
    if (this.phase === "end") return TITLE + "\n" + this.endText
    return ""
  }
}
