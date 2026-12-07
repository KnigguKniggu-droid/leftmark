/**
 * LeftmarkCueLogic.ts
 * Owns: the whole "When things show" rule set of the brief as a pure engine:
 *   look rule, timer N, gating (range, stillness, task zone), pause/reset,
 *   cue schedule (chime every 3 s, max 3, quiet, restart), bead schedule,
 *   clear-on-look, fading of N, labelled test N override, and which mark is
 *   armed (the nearest one, held by a switch margin).
 * Inputs: plain numbers only (head position cm, unit look direction, unit right
 *   vector, mark centre positions cm) and dt in seconds from the caller's clock.
 * Must not: import or reference ANY Lens Studio type, global or module. It runs
 *   under plain Node with a simulated clock (tests/LeftmarkCueLogic.test.mjs).
 *   Erasable TypeScript only (no enums, no parameter properties).
 * Size reason: kept as ONE file on purpose (> 400 lines) so the whole rule set
 *   is unit-tested as a single Node-loadable module; splitting it would spread
 *   timer, gating and cue state across files that share private state.
 */

import {
  angleBetweenDeg,
  distance,
  emaAlpha,
  horizontalDistance,
  nearestByHorizontal,
  pitchDeltaDeg,
  signedYawRightDeg,
  sub
} from "./LeftmarkGeometry"
import type {Vec3} from "./LeftmarkGeometry"

export interface HeadSample {
  /** Head (camera) world position, cm. */
  pos: Vec3
  /** Unit look direction (where the head points). */
  dir: Vec3
  /** Unit right vector of the head. Left/right is derived from this only. */
  right: Vec3
}

export interface MarkSample {
  id: string
  /** Mark centre, world cm. Recomputed by the caller every frame. */
  pos: Vec3
}

export interface CueConfig {
  baseNSeconds: number
  armRangeCm: number
  stillSpeedCmS: number
  stillHoldS: number
  zoneLeftDeg: number
  zoneRightDeg: number
  zonePitchDeg: number
  lookAngleDeg: number
  lookReleaseDeg: number
  lookHoldS: number
  /** A look counts toward a longer wait only after the head rested on the mark this long. */
  lookRestS: number
  /** Smoothed turn speed toward the mark (a steady turn of about 25 deg/s reaches 20): a due cue is held back ... */
  turnToMarkDegS: number
  /** ... for at most this long. */
  turnHoldMaxS: number
  chimeIntervalS: number
  maxChimes: number
  beadPeriodS: number
  clearFadeS: number
  fadingEnabled: boolean
  nCapSeconds: number
  nFloorSeconds: number
  unpromptedLooksToDouble: number
  pauseResetS: number
  awayEndS: number
  speedTauS: number
  teleportSpeedCmS: number
  maxDtS: number
  /**
   * Another mark takes over as the armed mark only when it is nearer than the
   * armed mark by MORE than this many cm (floor plane). Optional: left out or
   * not a number >= 0, the default applies. 0 = plain nearest rule.
   */
  armSwitchMarginCm?: number
}

/**
 * Default switch margin, cm (a design choice, no published value). Limits:
 * below 15 (brief: shelf mark at 1.0 m or more, Add mark spawns at 85 cm, so
 * an added mark is nearer by 15 cm or more and takes over at once); a swap
 * there and back needs a 20 cm swing of the distance difference, which is
 * 10 cm of head travel at the least (marks on opposite sides of the head).
 */
const DEFAULT_ARM_SWITCH_MARGIN_CM = 10
const TURN_TAU_S = 0.1
/** No new head angle for longer than one frame at 10 fps: the turn has stopped. */
const TURN_STOP_S = 0.11
const MAX_TURN_DEG_S = 360

/** Brief values. Every number is a placeholder with no published value. */
export const DEFAULT_CUE_CONFIG: CueConfig = {
  baseNSeconds: 10,
  armRangeCm: 150,
  stillSpeedCmS: 30,
  stillHoldS: 1,
  zoneLeftDeg: 5,
  zoneRightDeg: 75,
  zonePitchDeg: 35,
  lookAngleDeg: 10,
  lookReleaseDeg: 12,
  lookHoldS: 0.25,
  lookRestS: 0.5,
  turnToMarkDegS: 20,
  turnHoldMaxS: 1,
  chimeIntervalS: 3,
  maxChimes: 3,
  beadPeriodS: 2,
  clearFadeS: 0.15,
  fadingEnabled: true,
  nCapSeconds: 40,
  nFloorSeconds: 10,
  unpromptedLooksToDouble: 3,
  pauseResetS: 10,
  awayEndS: 1,
  speedTauS: 0.3,
  teleportSpeedCmS: 300,
  maxDtS: 0.5,
  armSwitchMarginCm: DEFAULT_ARM_SWITCH_MARGIN_CM
}

export type CueEventType = "looked" | "cueStart" | "chime" | "beadPulse" | "cueEnd" | "nChanged" | "armedChanged"

export type CueEndReason = "look" | "quiet" | "away" | "setup" | "reset"

export interface CueEvent {
  type: CueEventType
  /** Mark the event belongs to (null only for armedChanged to "no mark"). */
  markId: string | null
  /** looked: true when a cue was needed since the previous look. */
  prompted?: boolean
  /** chime: 1-based index within the cue. */
  index?: number
  /** cueEnd: why the cue ended. */
  reason?: CueEndReason
  /** nChanged: the new effective N in seconds. */
  n?: number
}

export interface CueState {
  armedMarkId: string | null
  secondsSinceLook: number
  cueActive: boolean
  /** Effective N in seconds (test N scaled by fading when the test setting is on). */
  currentN: number
  /** Faded N on the 10/20/40 scale, ignoring the test setting. */
  fadedN: number
  baseN: number
  testN: number | null
  chimesPlayed: number
  totalChimes: number
  lookStreak: number
  timerRunning: boolean
  /** null while the timer runs. */
  reasonPaused: string | null
  lookingAtMark: boolean
  cueSeconds: number
  stillSeconds: number
  speedCmS: number
  distanceCm: number
  yawRightDeg: number
  pitchDeltaDeg: number
  lookAngleDeg: number
}

function isFiniteVec(v: Vec3 | null | undefined): boolean {
  return !!v && isFinite(v.x) && isFinite(v.y) && isFinite(v.z)
}

/**
 * Which mark is armed (pure). The mark armed now stays armed while it is in
 * the list, within rangeCm, and no other mark is nearer by more than marginCm.
 * In every other case (no armed mark yet, armed mark removed or beyond range,
 * another mark nearer by more than the margin) the nearest mark is armed.
 * Reason: with two marks at nearly the same distance, a head sway of 2 cm
 * swapped the nearest mark again and again; each swap restarts the count, so
 * no cue fired.
 */
function pickArmedMark(
  from: Vec3,
  marks: MarkSample[],
  armedId: string | null,
  rangeCm: number,
  marginCm: number
): {id: string; pos: Vec3; distanceCm: number} | null {
  const nearest = nearestByHorizontal(from, marks)
  if (nearest === null || armedId === null || nearest.id === armedId) return nearest
  for (let i = 0; i < marks.length; i++) {
    const p = marks[i]
    if (!p || !p.pos || p.id !== armedId) continue
    const d = horizontalDistance(from, p.pos)
    if (isFinite(d) && d <= rangeCm && d - nearest.distanceCm <= marginCm) return {id: p.id, pos: p.pos, distanceCm: d}
  }
  return nearest
}

/** Used when the Inspector cap is below the Inspector wait. */
const DEFAULT_CAP_RATIO = DEFAULT_CUE_CONFIG.nCapSeconds / DEFAULT_CUE_CONFIG.baseNSeconds

/** The waits the carer can choose, s. */
export const WAIT_STEPS_S: number[] = [5, 10, 15, 20, 30, 45, 60]

/** The next longer wait in the list; after the longest one, the shortest. */
export function nextWait(current: number): number {
  for (const s of WAIT_STEPS_S) {
    if (s > current + 1e-6) return s
  }
  return WAIT_STEPS_S[0]
}

export class CueEngine {
  private cfg: CueConfig

  private fadedN = 10
  private testN: number | null = null

  private armedId: string | null = null
  private lastPos: Vec3 | null = null
  private speed = 0
  private stillS = 0

  private inCone = false
  private lookHold = 0
  private latched = false
  private lookStreak = 0
  /** This look is the wearer's own (no cue, not the first after setup) and is not counted yet. */
  private ownLook = false
  /** Smoothed turn speed toward the armed mark, degrees per second, and the last look angle. */
  private turnDegS = 0
  private turnFromDeg: number | null = null
  private turnDt = 0
  /** Set while setup is open or a mark is dragged: the first look after it is the carer's and does not count for fading. */
  private setupLook = false
  /** Longest faded wait / base wait, fixed at start so that repeated presses cannot change it. */
  private readonly capRatio: number
  /** The wait settings at start: reset() goes back to them. */
  private readonly startWait: {baseNSeconds: number; nFloorSeconds: number; nCapSeconds: number}

  private secondsSinceLook = 0
  private pauseS = 0
  private timerRunning = false
  private reasonPaused: string | null = "noHead"
  private wasPaused = false

  private cueActive = false
  private cueMarkId: string | null = null
  private cueT = 0
  private chimesPlayed = 0
  private totalChimes = 0
  private nextBeadT = 0
  private awayS = 0
  private neededSinceLook = false

  private distanceCm = 0
  private yawRight = 0
  private pitchDelta = 0
  private lookAngle = 180

  constructor(cfg?: Partial<CueConfig>) {
    this.cfg = Object.assign({}, DEFAULT_CUE_CONFIG, cfg || {})
    this.capRatio = this.cfg.nCapSeconds >= this.cfg.baseNSeconds ? this.cfg.nCapSeconds / this.cfg.baseNSeconds : DEFAULT_CAP_RATIO
    this.startWait = {baseNSeconds: this.cfg.baseNSeconds, nFloorSeconds: this.cfg.nFloorSeconds, nCapSeconds: this.cfg.nCapSeconds}
    this.reset()
  }

  getConfig(): CueConfig {
    return Object.assign({}, this.cfg)
  }

  /** Back to first-run state (N = the wait at start, no cue, no history). */
  reset(): CueEvent[] {
    const events: CueEvent[] = []
    // A reset during a cue ends it, so the caller stops glow, bead and chime.
    if (this.cueActive) this.endCue("reset", events)
    Object.assign(this.cfg, this.startWait)
    this.fadedN = this.cfg.baseNSeconds
    this.armedId = null
    this.lastPos = null
    this.speed = 0
    this.stillS = 0
    this.inCone = false
    this.lookHold = 0
    this.latched = false
    this.lookStreak = 0
    this.ownLook = false
    this.turnDegS = 0
    this.turnDt = 0
    this.turnFromDeg = null
    this.setupLook = false
    this.secondsSinceLook = 0
    this.pauseS = 0
    this.timerRunning = false
    this.reasonPaused = "noHead"
    this.wasPaused = false
    this.cueActive = false
    this.cueMarkId = null
    this.cueT = 0
    this.chimesPlayed = 0
    this.totalChimes = 0
    this.nextBeadT = 0
    this.awayS = 0
    this.neededSinceLook = false
    return events
  }

  /**
   * Labelled test setting: shortens N for tests. null = off (demo value).
   * Fading still applies on top: effective N = testN * fadedN / baseN.
   */
  setTestN(n: number | null): void {
    if (n === null || n === undefined || !(n > 0) || !isFinite(n)) this.testN = null
    else this.testN = n
  }

  /**
   * The carer's wait (base N). Fading keeps its steps relative to it: the floor is the new
   * wait, the cap keeps its ratio (10 -> 40 s) but is never above 60 s, the longest wait the
   * carer can choose. The learned wait, the look streak and the running count start again. Out-of-range or invalid values change nothing.
   */
  setBaseN(n: number): CueEvent[] {
    const events: CueEvent[] = []
    if (!(n >= WAIT_STEPS_S[0] && n <= WAIT_STEPS_S[WAIT_STEPS_S.length - 1])) return events
    if (this.cueActive) this.endCue("reset", events)
    this.cfg.baseNSeconds = n
    this.cfg.nFloorSeconds = n
    this.cfg.nCapSeconds = Math.max(n, Math.min(WAIT_STEPS_S[WAIT_STEPS_S.length - 1], n * this.capRatio))
    this.fadedN = n
    this.lookStreak = 0
    this.ownLook = false
    this.neededSinceLook = false
    this.secondsSinceLook = 0
    this.pauseS = 0
    events.push({type: "nChanged", markId: this.armedId, n: this.getEffectiveN()})
    return events
  }

  getEffectiveN(): number {
    if (this.testN !== null) return (this.testN * this.fadedN) / this.cfg.baseNSeconds
    return this.fadedN
  }

  /**
   * Advance the engine by dtS seconds.
   * @param paused true while setup is open or a mark is being dragged:
   *   no timer and no cue; the count resets when setup ends.
   */
  update(dtS: number, head: HeadSample | null, marks: MarkSample[], paused?: boolean): CueEvent[] {
    const events: CueEvent[] = []
    const cfg = this.cfg
    let dt = typeof dtS === "number" && isFinite(dtS) && dtS > 0 ? dtS : 0
    if (dt > cfg.maxDtS) dt = cfg.maxDtS

    // --- Setup / drag: nothing runs. -----------------------------------
    if (paused) {
      if (this.cueActive) this.endCue("setup", events)
      this.secondsSinceLook = 0
      this.pauseS = 0
      this.timerRunning = false
      this.reasonPaused = "setup"
      this.wasPaused = true
      this.setupLook = true
      this.inCone = false
      this.lookHold = 0
      this.latched = false
      if (head && isFiniteVec(head.pos)) this.lastPos = {x: head.pos.x, y: head.pos.y, z: head.pos.z}
      return events
    }
    if (this.wasPaused) {
      this.wasPaused = false
      this.secondsSinceLook = 0
    }

    if (!head || !isFiniteVec(head.pos) || !isFiniteVec(head.dir) || !isFiniteVec(head.right)) {
      this.timerRunning = false
      this.reasonPaused = "noHead"
      return events
    }

    // --- Stillness from a smoothed head speed. --------------------------
    if (this.lastPos === null) {
      // Seed: the wearer counts as still at the first sample.
      this.speed = 0
      this.stillS = cfg.stillHoldS
    } else if (dt > 0) {
      const disp = distance(head.pos, this.lastPos)
      const inst = disp / dt
      // Faster than a person moves (pose jump: test override, re-centre):
      // not counted as movement.
      if (inst <= cfg.teleportSpeedCmS) {
        this.speed += emaAlpha(dt, cfg.speedTauS) * (inst - this.speed)
      }
      if (this.speed < cfg.stillSpeedCmS) this.stillS += dt
      else this.stillS = 0
    }
    this.lastPos = {x: head.pos.x, y: head.pos.y, z: head.pos.z}

    // --- Armed mark = nearest by floor-plane distance, held by a margin. --
    // A change of the armed mark restarts the count and ends a running cue.
    const m = cfg.armSwitchMarginCm
    const marginCm = typeof m === "number" && m >= 0 ? m : DEFAULT_ARM_SWITCH_MARGIN_CM
    const armed = pickArmedMark(head.pos, marks || [], this.armedId, cfg.armRangeCm, marginCm)
    const armedId = armed ? armed.id : null
    if (armedId !== this.armedId) {
      if (this.cueActive) this.endCue("reset", events)
      this.armedId = armedId
      this.secondsSinceLook = 0
      this.pauseS = 0
      this.inCone = false
      this.lookHold = 0
      this.latched = false
      this.turnDegS = 0
      this.turnDt = 0
      this.turnFromDeg = null
      events.push({type: "armedChanged", markId: armedId})
    }
    if (!armed) {
      this.timerRunning = false
      this.reasonPaused = "noMarks"
      this.secondsSinceLook = 0
      return events
    }

    // --- Geometry, recomputed from the mark's current position. ---------
    const toMark = sub(armed.pos, head.pos)
    this.distanceCm = horizontalDistance(head.pos, armed.pos)
    this.lookAngle = angleBetweenDeg(head.dir, toMark)
    this.yawRight = signedYawRightDeg(head.dir, toMark, head.right)
    this.pitchDelta = pitchDeltaDeg(head.dir, toMark)
    const inRange = this.distanceCm <= cfg.armRangeCm
    // Smoothed speed of the turn; above 0 = toward the mark. A jump counts as a fast turn at most.
    // Main feeds one head sample in several sub-steps, so the time runs until the angle changes.
    this.turnDt += dt
    if (this.turnFromDeg === null) this.turnFromDeg = this.lookAngle
    if (this.turnDt > 0 && (this.lookAngle !== this.turnFromDeg || this.turnDt > TURN_STOP_S)) {
      const turn = (this.turnFromDeg - this.lookAngle) / this.turnDt
      const alpha = emaAlpha(this.turnDt, TURN_TAU_S)
      this.turnDegS += alpha * (Math.max(-MAX_TURN_DEG_S, Math.min(MAX_TURN_DEG_S, turn)) - this.turnDegS)
      this.turnFromDeg = this.lookAngle
      this.turnDt = 0
    }

    // --- Look rule: <= lookAngleDeg for lookHoldS, release > lookReleaseDeg.
    if (this.inCone) {
      if (this.lookAngle > cfg.lookReleaseDeg) {
        this.inCone = false
        this.lookHold = 0
        this.latched = false
      } else {
        this.lookHold += dt
      }
    } else if (this.lookAngle <= cfg.lookAngleDeg) {
      this.inCone = true
      this.lookHold = dt
    }
    if (this.inCone && !this.latched && this.lookHold >= cfg.lookHoldS - 1e-9 && inRange) {
      this.latched = true
      this.onLook(events)
    }
    if (this.ownLook && this.latched && this.lookHold >= cfg.lookRestS - 1e-9) this.countOwnLook(events)

    // --- Gating. ---------------------------------------------------------
    const still = this.stillS >= cfg.stillHoldS
    const inYaw = this.yawRight >= -cfg.zoneLeftDeg && this.yawRight <= cfg.zoneRightDeg
    const inPitch = Math.abs(this.pitchDelta) <= cfg.zonePitchDeg
    if (!inRange) {
      this.timerRunning = false
      this.reasonPaused = "outOfRange"
      this.secondsSinceLook = 0
      this.pauseS = 0
    } else if (still && inYaw && inPitch) {
      this.timerRunning = !this.latched
      this.reasonPaused = this.latched ? "lookingAtMark" : null
      this.pauseS = 0
      if (!this.latched) this.secondsSinceLook += dt
    } else {
      this.timerRunning = false
      if (!still) this.reasonPaused = "moving"
      else if (!inYaw) this.reasonPaused = this.yawRight > cfg.zoneRightDeg ? "turnedRight" : "leftOfMark"
      else this.reasonPaused = "pitchOutOfZone"
      this.pauseS += dt
      if (this.pauseS > cfg.pauseResetS) this.secondsSinceLook = 0
    }
    if (this.latched) this.secondsSinceLook = 0

    // --- Active cue: schedule, away, quiet. ------------------------------
    if (this.cueActive) {
      this.cueT += dt
      const away = !inRange || !still || this.yawRight > cfg.zoneRightDeg
      if (away) this.awayS += dt
      else this.awayS = 0
      if (this.awayS >= cfg.awayEndS) {
        this.endCue("away", events)
        this.secondsSinceLook = 0
      } else {
        while (this.chimesPlayed < cfg.maxChimes && this.cueT >= this.chimesPlayed * cfg.chimeIntervalS - 1e-9) {
          this.chimesPlayed++
          this.totalChimes++
          events.push({type: "chime", markId: this.cueMarkId, index: this.chimesPlayed})
        }
        const quietAt = cfg.maxChimes * cfg.chimeIntervalS
        while (this.nextBeadT < quietAt - 1e-9 && this.cueT >= this.nextBeadT - 1e-9) {
          events.push({type: "beadPulse", markId: this.cueMarkId})
          this.nextBeadT += cfg.beadPeriodS
        }
        if (this.cueT >= quietAt - 1e-9) {
          this.endCue("quiet", events)
          this.secondsSinceLook = 0
        }
      }
    }

    // --- Cue start. Not while the head is already on its way to the mark. --
    const lateS = this.secondsSinceLook - this.getEffectiveN()
    const onTheWay = (this.inCone || this.turnDegS >= cfg.turnToMarkDegS) && lateS < cfg.turnHoldMaxS
    if (!this.cueActive && this.timerRunning && lateS >= -1e-9 && !onTheWay) this.startCue(events)
    return events
  }

  getState(): CueState {
    return {
      armedMarkId: this.armedId,
      secondsSinceLook: this.secondsSinceLook,
      cueActive: this.cueActive,
      currentN: this.getEffectiveN(),
      fadedN: this.fadedN,
      baseN: this.cfg.baseNSeconds,
      testN: this.testN,
      chimesPlayed: this.chimesPlayed,
      totalChimes: this.totalChimes,
      lookStreak: this.lookStreak,
      timerRunning: this.timerRunning,
      reasonPaused: this.reasonPaused,
      lookingAtMark: this.latched,
      cueSeconds: this.cueActive ? this.cueT : 0,
      stillSeconds: this.stillS,
      speedCmS: this.speed,
      distanceCm: this.distanceCm,
      yawRightDeg: this.yawRight,
      pitchDeltaDeg: this.pitchDelta,
      lookAngleDeg: this.lookAngle
    }
  }

  private onLook(events: CueEvent[]): void {
    const prompted = this.neededSinceLook || this.cueActive
    events.push({type: "looked", markId: this.armedId, prompted: prompted})
    if (this.cueActive) this.endCue("look", events)
    if (prompted) this.lookStreak = 0
    this.ownLook = !prompted && !this.setupLook
    this.setupLook = false
    this.neededSinceLook = false
    this.secondsSinceLook = 0
    this.pauseS = 0
  }

  /** The wearer's own look rested on the mark (a sweep past it does not count): toward a longer wait. */
  private countOwnLook(events: CueEvent[]): void {
    const cfg = this.cfg
    this.ownLook = false
    this.lookStreak++
    if (!cfg.fadingEnabled || this.lookStreak < cfg.unpromptedLooksToDouble) return
    this.lookStreak = 0
    // Cap never below base N, so doubling can never shorten N.
    const cap = Math.max(cfg.nCapSeconds, cfg.baseNSeconds)
    const next = Math.min(cap, this.fadedN * 2)
    if (next !== this.fadedN) {
      this.fadedN = next
      events.push({type: "nChanged", markId: this.armedId, n: this.getEffectiveN()})
    }
  }

  private startCue(events: CueEvent[]): void {
    const cfg = this.cfg
    this.cueActive = true
    this.cueMarkId = this.armedId
    this.cueT = 0
    this.chimesPlayed = 1
    this.totalChimes++
    this.nextBeadT = cfg.beadPeriodS
    this.awayS = 0
    this.neededSinceLook = true
    this.lookStreak = 0
    events.push({type: "cueStart", markId: this.cueMarkId})
    events.push({type: "chime", markId: this.cueMarkId, index: 1})
    events.push({type: "beadPulse", markId: this.cueMarkId})
    if (cfg.fadingEnabled) {
      const next = Math.max(cfg.nFloorSeconds, this.fadedN / 2)
      if (next !== this.fadedN) {
        this.fadedN = next
        events.push({type: "nChanged", markId: this.cueMarkId, n: this.getEffectiveN()})
      }
    }
  }

  private endCue(reason: CueEndReason, events: CueEvent[]): void {
    if (!this.cueActive) return
    this.cueActive = false
    events.push({type: "cueEnd", markId: this.cueMarkId, reason: reason})
    this.cueT = 0
    this.awayS = 0
  }
}

/**
 * Setup idle timeout (pure). Setup ends by itself timeoutS after the last mark
 * drop or button press, while no mark is held. Main owns the setup flag and
 * calls touch() on enter / drop / button press, update() every frame.
 */
export class SetupIdleTimer {
  private timeoutS: number
  private idleS = 0
  private active = false

  constructor(timeoutS: number) {
    this.timeoutS = timeoutS > 0 ? timeoutS : 10
  }

  /** Setup opened, or a drop / button press happened: restart the count. */
  touch(): void {
    this.active = true
    this.idleS = 0
  }

  /** Setup ended (Done or timeout). */
  stop(): void {
    this.active = false
    this.idleS = 0
  }

  isActive(): boolean {
    return this.active
  }

  getIdleSeconds(): number {
    return this.idleS
  }

  /** Returns true exactly once, on the frame the timeout is reached. */
  update(dtS: number, markHeld: boolean): boolean {
    if (!this.active) return false
    const dt = typeof dtS === "number" && isFinite(dtS) && dtS > 0 ? Math.min(dtS, 0.5) : 0
    if (markHeld) {
      this.idleS = 0
      return false
    }
    this.idleS += dt
    if (this.idleS >= this.timeoutS - 1e-9) {
      this.stop()
      return true
    }
    return false
  }
}
