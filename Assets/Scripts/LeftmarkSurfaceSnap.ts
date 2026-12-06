/**
 * LeftmarkSurfaceSnap.ts — pure placement helper. No Lens Studio types: it also runs under Node.
 * Owns: the rule that puts a dropped mark ON the top of a nearby surface (no floating, no sinking).
 * Expects: world space in cm, +Y up. A surface is the axis-aligned top face of a piece of furniture
 *   (rectangle, or the ellipse inscribed in it when `round` is true).
 * Must not: touch the scene, keep state, or invent a surface that is not in the list.
 * Two sources of a surface:
 *   1. a world hit test result (snapBaseToHit): the real surface under the mark, from the
 *      device's depth data (SPECS, and Lens Studio's Interactive Preview per Snap's guide);
 *   2. a fixed list (snapBaseToSurface + PREVIEW_STANDIN_SURFACES): the stand-in furniture of
 *      the preview's Sunlit Room, used in the editor only when the hit test gives nothing.
 * Honest limit: nothing here was run on glasses.
 */

export interface SnapVec3 {
  x: number
  y: number
  z: number
}

export interface SnapSurface {
  id: string
  /** Height of the top face, world cm. */
  topY: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  /** True: the top is the ellipse inscribed in the rectangle (round table). */
  round?: boolean
}

export interface SnapConfig {
  /** Largest horizontal gap between the drop point and the usable top that still snaps, cm. */
  reachCm: number
  /** A drop up to this far ABOVE the top snaps down, cm. */
  aboveCm: number
  /** A drop up to this far BELOW the top (sunk into the furniture) snaps up, cm. */
  belowCm: number
  /** The mark keeps this distance from the edge of the top, cm. */
  insetCm: number
}

/** Half sizes of the mark's footprint on the surface, cm (upright bar: its radius both ways). */
export interface SnapFootprint {
  halfX: number
  halfZ: number
}

export interface SnapResult {
  /** Where the BASE of the mark goes. */
  base: SnapVec3
  surfaceId: string
  /** Distance from the dropped base to the snapped base, cm. */
  movedCm: number
}

export const DEFAULT_SNAP_CONFIG: SnapConfig = {reachCm: 15, aboveCm: 60, belowCm: 25, insetCm: 3}

/**
 * Stand-in surfaces of the preview's Sunlit Room, in WORLD cm.
 * Heights: MEASURED with the world hit test in the preview on 2026-12-06 (sideboard top -96.03
 *   over x 75..95 at z -10; coffee table top -144.37/-144.38 at 9 of 12 answering points, range -144.22..-144.39). Edges: furniture boxes read
 *   from the room's mesh files, moved by the calibrated offset world = room + (34, -181, -310).
 * Left out on purpose: the floor (no floor content) and the long piece at z -507..-450. Measured
 *   there: a level face at -141.0 (z -480) and an upright face at z -492, so its box top (-116)
 *   is a back, not a top to stand a mark on. (Likely a sofa; not looked at.)
 */
export const PREVIEW_STANDIN_SURFACES: SnapSurface[] = [
  {id: "sideboard", topY: -96, minX: -94, maxX: 95, minZ: -28, maxZ: 14},
  {id: "coffeeTable", topY: -144.4, minX: -53, maxX: 58, minZ: -355, maxZ: -259, round: true}
]

function finite(v: number): boolean {
  return typeof v === "number" && isFinite(v)
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Nearest usable point of the top to (x, z); null when the top is too small for the footprint. */
function nearestOnTop(s: SnapSurface, x: number, z: number, insetX: number, insetZ: number): {x: number; z: number} | null {
  const halfX = (s.maxX - s.minX) / 2 - insetX
  const halfZ = (s.maxZ - s.minZ) / 2 - insetZ
  if (!(halfX > 0) || !(halfZ > 0)) return null
  const cx = (s.minX + s.maxX) / 2
  const cz = (s.minZ + s.maxZ) / 2
  const dx = x - cx
  const dz = z - cz
  if (s.round) {
    const r = Math.sqrt((dx * dx) / (halfX * halfX) + (dz * dz) / (halfZ * halfZ))
    if (r <= 1) return {x: x, z: z}
    return {x: cx + dx / r, z: cz + dz / r}
  }
  return {x: cx + clamp(dx, -halfX, halfX), z: cz + clamp(dz, -halfZ, halfZ)}
}

/**
 * Snap a dropped mark base onto the best surface, or return null to leave it where it was dropped.
 * Best = smallest (vertical distance + horizontal gap). Calling it again on its own result moves nothing.
 */
export function snapBaseToSurface(
  base: SnapVec3 | null,
  surfaces: SnapSurface[] | null,
  cfg?: Partial<SnapConfig>,
  footprint?: SnapFootprint
): SnapResult | null {
  if (!base || !finite(base.x) || !finite(base.y) || !finite(base.z) || !surfaces) return null
  const c: SnapConfig = {
    reachCm: cfg && finite(cfg.reachCm as number) ? (cfg.reachCm as number) : DEFAULT_SNAP_CONFIG.reachCm,
    aboveCm: cfg && finite(cfg.aboveCm as number) ? (cfg.aboveCm as number) : DEFAULT_SNAP_CONFIG.aboveCm,
    belowCm: cfg && finite(cfg.belowCm as number) ? (cfg.belowCm as number) : DEFAULT_SNAP_CONFIG.belowCm,
    insetCm: cfg && finite(cfg.insetCm as number) ? (cfg.insetCm as number) : DEFAULT_SNAP_CONFIG.insetCm
  }
  const fx = footprint && finite(footprint.halfX) ? Math.max(0, footprint.halfX) : 0
  const fz = footprint && finite(footprint.halfZ) ? Math.max(0, footprint.halfZ) : 0
  let best: SnapResult | null = null
  let bestScore = Infinity
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i]
    if (!s || !finite(s.topY) || !finite(s.minX) || !finite(s.maxX) || !finite(s.minZ) || !finite(s.maxZ)) continue
    const dy = base.y - s.topY
    if (dy > c.aboveCm || dy < -c.belowCm) continue
    const q = nearestOnTop(s, base.x, base.z, c.insetCm + fx, c.insetCm + fz)
    if (!q) continue
    const gx = base.x - q.x
    const gz = base.z - q.z
    const gap = Math.sqrt(gx * gx + gz * gz)
    if (gap > c.reachCm) continue
    const score = Math.abs(dy) + gap
    if (score < bestScore) {
      bestScore = score
      best = {base: {x: q.x, y: s.topY, z: q.z}, surfaceId: s.id, movedCm: Math.sqrt(gap * gap + dy * dy)}
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// World hit test path (pure part). The Lens-side call lives in LeftmarkSurfaceProbe.ts.
// ---------------------------------------------------------------------------

/** One world hit test result: where the ray met the real surface, and that surface's normal. */
export interface SnapHit {
  position: SnapVec3
  normal: SnapVec3
}

/** A top counts as "flat enough to stand on" up to this tilt from level, degrees. */
export const HIT_MAX_TILT_DEG = 25
/**
 * A world hit may LIFT a mark by this much at most. The furniture list allows 25 cm (belowCm), but the
 * device cannot tell a table from a hand, a cup or a book: a hand that still holds the bar sits about
 * 15 cm above its base. 8 cm covers a mark that was dropped a little into the surface.
 */
export const HIT_LIFT_MAX_CM = 8

/**
 * The ray for the hit test: straight down through the mark's base.
 * It starts HIT_LIFT_MAX_CM above the base (so a mark sunk a little into the furniture still finds
 * the top) and ends aboveCm below it (so a mark held above the furniture finds it).
 */
export function hitRayForBase(base: SnapVec3, cfg?: Partial<SnapConfig>): {start: SnapVec3; end: SnapVec3} {
  const up = cfg && finite(cfg.belowCm as number) ? (cfg.belowCm as number) : HIT_LIFT_MAX_CM
  const down = cfg && finite(cfg.aboveCm as number) ? (cfg.aboveCm as number) : DEFAULT_SNAP_CONFIG.aboveCm
  return {start: {x: base.x, y: base.y + up, z: base.z}, end: {x: base.x, y: base.y - down, z: base.z}}
}

/**
 * Turn a hit into a place for the mark's base, or null when the hit is not a top to stand on:
 * a wall or a steep face (tilt above HIT_MAX_TILT_DEG), an underside, a point outside the
 * height window, or a point that drifted sideways from the ray by more than reachCm.
 * The base keeps its x and z (the ray is vertical) and takes the height of the hit.
 */
export function snapBaseToHit(base: SnapVec3 | null, hit: SnapHit | null, cfg?: Partial<SnapConfig>): SnapResult | null {
  if (!base || !finite(base.x) || !finite(base.y) || !finite(base.z)) return null
  if (!hit || !hit.position || !hit.normal) return null
  const p = hit.position
  const n = hit.normal
  if (!finite(p.x) || !finite(p.y) || !finite(p.z) || !finite(n.x) || !finite(n.y) || !finite(n.z)) return null
  const len = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z)
  if (!(len > 1e-6)) return null
  if (n.y / len < Math.cos((HIT_MAX_TILT_DEG * Math.PI) / 180)) return null
  const above = cfg && finite(cfg.aboveCm as number) ? (cfg.aboveCm as number) : DEFAULT_SNAP_CONFIG.aboveCm
  const below = cfg && finite(cfg.belowCm as number) ? (cfg.belowCm as number) : HIT_LIFT_MAX_CM
  const reach = cfg && finite(cfg.reachCm as number) ? (cfg.reachCm as number) : DEFAULT_SNAP_CONFIG.reachCm
  const dy = base.y - p.y
  if (dy > above || dy < -below) return null
  const gx = p.x - base.x
  const gz = p.z - base.z
  if (Math.sqrt(gx * gx + gz * gz) > reach) return null
  return {base: {x: base.x, y: p.y, z: base.z}, surfaceId: "world", movedCm: Math.abs(dy)}
}
