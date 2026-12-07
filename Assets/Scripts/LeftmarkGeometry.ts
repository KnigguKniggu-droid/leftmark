/**
 * LeftmarkGeometry.ts
 * Owns: pure math on plain {x,y,z} objects (cm, unit directions).
 * Inputs: none. Used by LeftmarkCueLogic (and Node tests).
 * Must not: import or reference any Lens Studio type, global or module.
 *
 * World "up" is +Y (Lens Studio convention). Left/right is NEVER assumed from
 * handedness: callers pass the head's own right vector and the sign of every
 * yaw is derived from it, so a mirrored world gives the same answers.
 */

export interface Vec3 {
  x: number
  y: number
  z: number
}

export const WORLD_UP: Vec3 = {x: 0, y: 1, z: 0}
const RAD2DEG = 180 / Math.PI

export function v3(x: number, y: number, z: number): Vec3 {
  return {x: x, y: y, z: z}
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return {x: a.x - b.x, y: a.y - b.y, z: a.z - b.z}
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return {x: a.x + b.x, y: a.y + b.y, z: a.z + b.z}
}

export function scale(a: Vec3, s: number): Vec3 {
  return {x: a.x * s, y: a.y * s, z: a.z * s}
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  }
}

export function length(a: Vec3): number {
  return Math.sqrt(dot(a, a))
}

export function normalize(a: Vec3): Vec3 {
  const l = length(a)
  if (!(l > 1e-9)) return {x: 0, y: 0, z: 0}
  return {x: a.x / l, y: a.y / l, z: a.z / l}
}

export function distance(a: Vec3, b: Vec3): number {
  return length(sub(a, b))
}

/** Floor-plane (horizontal) part of a vector: removes the WORLD_UP component. */
export function horizontal(a: Vec3): Vec3 {
  return {x: a.x, y: 0, z: a.z}
}

/** Horizontal (floor-plane) distance between two points, cm. */
export function horizontalDistance(a: Vec3, b: Vec3): number {
  return length(horizontal(sub(a, b)))
}

/** Unsigned 3D angle between two vectors, degrees (0..180). */
export function angleBetweenDeg(a: Vec3, b: Vec3): number {
  const na = normalize(a)
  const nb = normalize(b)
  let c = dot(na, nb)
  if (c > 1) c = 1
  if (c < -1) c = -1
  return Math.acos(c) * RAD2DEG
}

/** Elevation of a direction above the horizon, degrees (-90..90). */
export function elevationDeg(dir: Vec3): number {
  const h = length(horizontal(dir))
  return Math.atan2(dir.y, h) * RAD2DEG
}

/** Wrap an angle to (-180, 180]. */
export function wrapDeg(a: number): number {
  let r = a % 360
  if (r > 180) r -= 360
  if (r <= -180) r += 360
  return r
}

/**
 * Signed horizontal angle of `lookDir` relative to `toTarget`, degrees.
 * Positive = the look direction is to the wearer's RIGHT of the target.
 * The sign comes from the head's own right vector (no handedness assumed):
 * k = sign(up . (lookH x rightH)) is the world's handedness as seen by this
 * head; rotating from toTarget toward the right gives up . (toTargetH x lookH)
 * with the same sign as k.
 */
export function signedYawRightDeg(lookDir: Vec3, toTarget: Vec3, headRight: Vec3): number {
  const lh = normalize(horizontal(lookDir))
  const th = normalize(horizontal(toTarget))
  const rh = normalize(horizontal(headRight))
  if (length(lh) < 0.5 || length(th) < 0.5) return 0
  // Handedness from the head basis. If the right vector is degenerate
  // (looking straight up/down), fall back to the Lens convention (k = -1).
  let k = -1
  if (length(rh) > 0.5) {
    const kk = dot(WORLD_UP, cross(lh, rh))
    k = kk >= 0 ? 1 : -1
  }
  const s = dot(WORLD_UP, cross(th, lh)) * k
  const c = dot(th, lh)
  return Math.atan2(s, c) * RAD2DEG
}

/** Elevation of `lookDir` minus elevation of `toTarget`, degrees. */
export function pitchDeltaDeg(lookDir: Vec3, toTarget: Vec3): number {
  return elevationDeg(lookDir) - elevationDeg(toTarget)
}

/**
 * A free place for a new mark: `at`, or the first point `stepCm` farther along `left` that has no
 * other mark within `minGapCm` (horizontal). Two marks on one spot would look like one.
 */
export function freeSpot(at: Vec3, left: Vec3, taken: Vec3[], minGapCm: number, stepCm: number): Vec3 {
  let p = at
  for (let i = 0; i < taken.length && taken.some((t) => horizontalDistance(p, t) < minGapCm); i++) p = add(p, scale(left, stepCm))
  return p
}

export interface IdPoint {
  id: string
  pos: Vec3
}

/** Nearest point by horizontal distance. Returns null for an empty list. */
export function nearestByHorizontal(from: Vec3, points: IdPoint[]): {id: string; pos: Vec3; distanceCm: number} | null {
  let best: {id: string; pos: Vec3; distanceCm: number} | null = null
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (!p || !p.pos) continue
    const d = horizontalDistance(from, p.pos)
    if (!isFinite(d)) continue
    if (best === null || d < best.distanceCm) best = {id: p.id, pos: p.pos, distanceCm: d}
  }
  return best
}

/** Exponential smoothing factor for a time constant tau (s) and step dt (s). */
export function emaAlpha(dtS: number, tauS: number): number {
  if (!(tauS > 0)) return 1
  return 1 - Math.exp(-dtS / tauS)
}

/** The bead keeps full brightness until this part of its travel, so it arrives before it fades. */
const BEAD_FULL_UNTIL = 0.85

/**
 * Bead travel profile (pure, Node-tested). u = 0..1 normalised travel time.
 * Ease-out cubic distance from the view centre in the view plane, ending at
 * endAngleDeg off axis at depthCm. Brightness is full until BEAD_FULL_UNTIL, then falls
 * linearly to exactly 0 at the end of travel (u = 1).
 */
export function beadTravel(u: number, endAngleDeg: number, depthCm: number): {distanceCm: number; brightness: number} {
  let t = isFinite(u) ? u : 0
  if (t < 0) t = 0
  if (t > 1) t = 1
  const eased = 1 - Math.pow(1 - t, 3)
  const reach = depthCm * Math.tan((endAngleDeg * Math.PI) / 180)
  const brightness = t >= 1 ? 0 : t <= BEAD_FULL_UNTIL ? 1 : Math.max(0, (1 - t) / (1 - BEAD_FULL_UNTIL))
  return {distanceCm: reach * eased, brightness: brightness}
}

/** How much the head bead grows in the middle of its travel (0.3 = 30 percent wider). */
export const BEAD_SWELL = 0.3

/**
 * Size factor of the head bead at travel progress u (0..1): one smooth swell per travel, 1 at both
 * ends. A change of size, not of brightness, and only one per travel: no flashing.
 */
export function beadSwell(u: number): number {
  if (!isFinite(u) || u <= 0 || u >= 1) return 1
  const s = Math.sin(Math.PI * u)
  return 1 + BEAD_SWELL * s * s
}

/**
 * Distance from the view centre of trail copy k (1, 2, 3 ...) behind the head bead (k = 0), cm.
 * The copies follow by a fixed gap along the path, so the tail keeps its length when the bead
 * slows down at the end and still points back to the view centre. Returns -1 while the copy has
 * not left the centre yet (hidden).
 */
export function beadTrailDistanceCm(headDistanceCm: number, k: number, gapCm: number): number {
  if (!isFinite(headDistanceCm) || !isFinite(k) || !isFinite(gapCm)) return -1
  if (k <= 0) return Math.max(0, headDistanceCm)
  const d = headDistanceCm - k * Math.max(0, gapCm)
  return d > 0 ? d : -1
}

/** Past this angle to the right of the view centre the panel no longer fits on the mark's right. */
const PANEL_FLIP_DEG = 3

/**
 * Side of the mark for the setup panel: 1 = the wearer's right, -1 = the wearer's left.
 * On the right by default. Left when the mark itself is right of the view centre, so the whole
 * panel (far edge about 12 degrees from the mark) stays inside the view. right = the head's right.
 */
export function setupPanelSide(head: Vec3, right: Vec3, mark: Vec3): number {
  const d = sub(mark, head)
  return dot(d, right) > Math.sqrt(dot(d, d)) * Math.sin(PANEL_FLIP_DEG / RAD2DEG) ? -1 : 1
}

/** Off the look direction by more than this (horizontal) the first-run panel is outside the view. */
const PANEL_RECALL_DEG = 25
/** Nearer than this it is too close to read; farther than this it is out of easy reach. */
const PANEL_RECALL_NEAR_CM = 35
const PANEL_RECALL_FAR_CM = 120
/** Higher or lower than the eyes by more than this: the wearer sat down or stood up. */
const PANEL_RECALL_HEIGHT_CM = 40
const PANEL_RECALL_HOLD_S = 1

/**
 * First-run panel recall (pure, Node-tested). With no mark yet the panel is the only thing in the
 * Lens, so it must not be left behind: when it has been out of view or out of reach for 1 s, Main
 * places it in front of the wearer again. This also corrects a first frame with a head pose that
 * was not ready. The angle is horizontal only: looking down at the task does not move the panel.
 */
export class PanelRecall {
  private outS = 0

  reset(): void {
    this.outS = 0
  }

  /** True once per PANEL_RECALL_HOLD_S of continuous "out"; the caller then places the panel again. */
  update(dt: number, head: Vec3, look: Vec3, panel: Vec3): boolean {
    if (!(dt > 0) || !isFinite(dt)) return false
    if (!panelIsOut(head, look, panel)) {
      this.outS = 0
      return false
    }
    this.outS += dt
    if (this.outS < PANEL_RECALL_HOLD_S) return false
    this.outS = 0
    return true
  }
}

/** Out of view or out of reach (horizontal angle, horizontal distance, height). An unusable head pose or a vertical look gives false. */
export function panelIsOut(head: Vec3, look: Vec3, panel: Vec3): boolean {
  const px = panel.x - head.x
  const pz = panel.z - head.z
  const d = Math.sqrt(px * px + pz * pz)
  if (!isFinite(d)) return false
  if (Math.abs(panel.y - head.y) > PANEL_RECALL_HEIGHT_CM) return true
  if (d < PANEL_RECALL_NEAR_CM || d > PANEL_RECALL_FAR_CM) return true
  const l = Math.sqrt(look.x * look.x + look.z * look.z)
  if (!isFinite(l) || l < 0.1) return false
  return px * look.x + pz * look.z < d * l * Math.cos(PANEL_RECALL_DEG / RAD2DEG)
}

/** The lit side: a sheet of light on the surface that carries the mark, between the wearer's gaze and the mark. */
export const SIDE_SHEET = {
  startDeg: 6, // left of the gaze, so what the wearer looks at stays free
  maxLengthCm: 80,
  pastMarkCm: 4,
  minDropCm: 25, // a surface nearer to eye level is seen edge-on
  maxYawDeg: 55 // beyond this the wearer does not face the surface
}

/**
 * A line through the mark, across the wearer's line of sight, at the height of the mark's base.
 * Places on it are cm to the left of `foot`, the point straight ahead of the wearer.
 */
export interface SideSheet {
  foot: Vec3
  left: Vec3
  ahead: Vec3
  from: number
  to: number
}

/** Null when the wearer does not face the surface, sees it edge-on, or the mark is not to the left. */
export function sideSheet(head: Vec3, look: Vec3, right: Vec3, markBase: Vec3): SideSheet | null {
  const c = SIDE_SHEET
  const ahead = normalize(horizontal(look))
  const left = scale(normalize(horizontal(right)), -1)
  if (length(ahead) < 0.5 || length(left) < 0.5 || head.y - markBase.y < c.minDropCm) return null
  const to = horizontal(sub(markBase, head))
  const depth = dot(to, ahead)
  const side = dot(to, left)
  if (depth <= 0 || side > depth * Math.tan((c.maxYawDeg * Math.PI) / 180)) return null
  const from = Math.max(depth * Math.tan((c.startDeg * Math.PI) / 180), side - c.maxLengthCm)
  if (from >= side) return null
  const foot = add(head, scale(ahead, depth))
  return {foot: {x: foot.x, y: markBase.y, z: foot.z}, left: left, ahead: ahead, from: from, to: side + c.pastMarkCm}
}

export function sidePoint(s: SideSheet, leftCm: number, aheadCm: number): Vec3 {
  return add(s.foot, add(scale(s.left, leftCm), scale(s.ahead, aheadCm)))
}

/** The two lines of the lit side: wide apart near the gaze, together at the foot of the mark. */
export const SIDE_LINES = {
  halfCm: 18, // from the middle line, where there is room
  unknownCm: 7, // where the surface could not be measured
  minCm: 3,
  marginCm: 3, // stay this far inside a measured edge
  dropCm: 2, // lower than the surface by more than this = past its edge
  stepCm: 2,
  steps: 11,
  bow: 2.2
}

/**
 * Room on one side of the middle line, cm: the last place before the surface ends.
 * heights[i] = measured height over the surface at (i + 1) steps from the middle; null = nothing there.
 * Higher things (a cup, a book) stand on the surface, so they count as surface. Infinity = an upright
 * face: if nothing but that is seen from some place on, it is taken for a wall, and the surface ends there.
 */
export function sideRoom(heights: (number | null)[]): number {
  let end = heights.length
  while (end > 0 && heights[end - 1] === Infinity) end--
  for (let i = 0; i < end; i++) {
    const h = heights[i]
    if (h === null || !(h >= -SIDE_LINES.dropCm)) return i * SIDE_LINES.stepCm
  }
  return end * SIDE_LINES.stepCm
}

export interface SideLine {
  half: number
  bow: number
}

/**
 * Shape of one line. With enough room it bows out, so that things on the surface stay clear of it.
 * Near an edge it is straight: between two points of a straight-edged or round top, a straight line stays on the top.
 */
export function sideLine(room: number | null): SideLine {
  const c = SIDE_LINES
  if (room === null) return {half: c.unknownCm, bow: 1}
  if (room >= c.halfCm + c.marginCm) return {half: c.halfCm, bow: c.bow}
  return {half: Math.max(c.minCm, room - c.marginCm), bow: 1}
}

/** Distance of a line from the middle line at t (0 = gaze end, 1 = foot of the mark), cm. */
export function sideLineAt(l: SideLine, t: number): number {
  return l.half * (1 - Math.pow(Math.max(0, Math.min(1, t)), l.bow))
}
