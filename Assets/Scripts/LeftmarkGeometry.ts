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

/**
 * Bead travel profile (pure, Node-tested). u = 0..1 normalised travel time.
 * Ease-out cubic distance from the view centre in the view plane, ending at
 * endAngleDeg off axis at depthCm. Brightness is full until u = 0.55, then falls
 * linearly to exactly 0 at the end of travel (u = 1).
 */
export function beadTravel(u: number, endAngleDeg: number, depthCm: number): {distanceCm: number; brightness: number} {
  let t = isFinite(u) ? u : 0
  if (t < 0) t = 0
  if (t > 1) t = 1
  const eased = 1 - Math.pow(1 - t, 3)
  const reach = depthCm * Math.tan((endAngleDeg * Math.PI) / 180)
  const brightness = t >= 1 ? 0 : t <= 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45)
  return {distanceCm: reach * eased, brightness: brightness}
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
