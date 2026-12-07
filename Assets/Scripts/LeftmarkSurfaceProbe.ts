/**
 * LeftmarkSurfaceProbe.ts — asks where the real surface under a mark is, and where it ends.
 * Owns: one World Query HitTestSession. Pattern from Snap's guide (Capabilities > AR > World >
 *   World Query) and from UIKit's Frame SnappingHandler: require("LensStudio:WorldQueryModule"),
 *   HitTestSessionOptions.create(), createHitTestSessionWithOptions(), start(), hitTest(), stop().
 * Facts from the guide: the hit test runs against a depth map of the CURRENT VIEW; it answers
 *   null when the ray hits nothing or falls outside the camera's field of view; depth updates
 *   at about 5 Hz; depth is computed only while a session is started.
 * Expects: start() some time before the first query (the caller waits for the depth warm-up).
 * Logs: one line per hit that snapBaseToHit refuses (hit position, normal, base y).
 * Must not: keep the session started when no mark is being placed (it costs power on glasses);
 *   throw; touch the scene.
 * Honest limit: not run on glasses.
 */
import {hitRayForBase, snapBaseToHit} from "./LeftmarkSurfaceSnap"
import type {SnapResult, SnapVec3} from "./LeftmarkSurfaceSnap"
import {LOG_TAG} from "./LeftmarkSceneContracts"

export class SurfaceProbe {
  private session: HitTestSession | null = null
  private running = false
  private failed = false

  /** Start depth computation. Safe to call again. Returns false when the hit test is unavailable. */
  start(): boolean {
    if (!this.ensure() || !this.session) return false
    if (!this.running) {
      try {
        this.session.start()
        this.running = true
      } catch (e) {
        this.fail(e)
      }
    }
    return this.running
  }

  /** Stop depth computation. Safe to call again. */
  stop(): void {
    if (!this.session || !this.running) return
    this.running = false
    try {
      this.session.stop()
    } catch (e) {
      this.fail(e)
    }
  }

  isRunning(): boolean {
    return this.running
  }

  /**
   * One query straight down through the mark's base.
   * done(result, sawSurface): result = where the base goes, or null; sawSurface = the device
   * returned a hit at all (even one that is not a top to stand on).
   * The answer can arrive in a later frame. done is called exactly once.
   */
  query(base: SnapVec3, done: (result: SnapResult | null, sawSurface: boolean) => void): void {
    if (!this.session || !this.running) {
      done(null, false)
      return
    }
    const ray = hitRayForBase(base)
    let answered = false
    // An error in the caller's step must not be reported as a broken hit test.
    const finish = (result: SnapResult | null, sawSurface: boolean): void => {
      try {
        done(result, sawSurface)
      } catch (e) {
        print(LOG_TAG + " SurfaceProbe: settle step failed: " + e)
      }
    }
    try {
      this.session.hitTest(
        new vec3(ray.start.x, ray.start.y, ray.start.z),
        new vec3(ray.end.x, ray.end.y, ray.end.z),
        (hit) => {
          if (answered) return
          answered = true
          if (!hit) {
            finish(null, false)
            return
          }
          const p = hit.position
          const n = hit.normal
          const result = snapBaseToHit(base, {position: {x: p.x, y: p.y, z: p.z}, normal: {x: n.x, y: n.y, z: n.z}})
          if (!result) this.logRefusedHit(base, p, n)
          finish(result, true)
        }
      )
    } catch (e) {
      this.fail(e)
      if (!answered) {
        answered = true
        finish(null, false)
      }
    }
  }

  /**
   * Heights of what stands at some points of a surface, seen from the eye: cm above each point,
   * null where the ray meets nothing (or the point is out of view), Infinity for an upright face
   * in front of the point (a wall, the side of a cup).
   * done is called once, when the last ray has answered. Never called if a ray throws.
   */
  heights(eye: SnapVec3, points: SnapVec3[], done: (heights: (number | null)[]) => void): void {
    if (!this.session || !this.running) return
    const out: (number | null)[] = points.map(() => null)
    let left = points.length
    try {
      for (let i = 0; i < points.length; i++) {
        const p = points[i]
        // Twice as far as the point, so that a ray past the edge can reach the floor.
        const end = new vec3(2 * p.x - eye.x, 2 * p.y - eye.y, 2 * p.z - eye.z)
        this.session.hitTest(new vec3(eye.x, eye.y, eye.z), end, (hit) => {
          if (hit) {
            const h = hit.position.y - p.y
            out[i] = h > 2 && Math.abs(hit.normal.y) < 0.5 ? Infinity : h
          }
          if (--left > 0) return
          try {
            done(out)
          } catch (e) {
            print(LOG_TAG + " SurfaceProbe: heights step failed: " + e)
          }
        })
      }
    } catch (e) {
      this.fail(e)
    }
  }

  /** One line per refused hit, so the log shows why a drop was "not a top". Never throws. */
  private logRefusedHit(base: SnapVec3, p: SnapVec3, n: SnapVec3): void {
    try {
      const f = (v: number, d: number): string => (typeof v === "number" ? v.toFixed(d) : String(v))
      print(
        LOG_TAG + " SurfaceProbe: hit refused (not a top): hit (" + f(p.x, 1) + ", " + f(p.y, 1) + ", " + f(p.z, 1) +
          ") normal (" + f(n.x, 2) + ", " + f(n.y, 2) + ", " + f(n.z, 2) + ") base y " + f(base.y, 1)
      )
    } catch (e) {
      // logging must never stop the settle step
    }
  }

  private ensure(): boolean {
    if (this.session) return true
    if (this.failed) return false
    try {
      const worldQuery = require("LensStudio:WorldQueryModule") as WorldQueryModule
      const options = HitTestSessionOptions.create()
      // One query per placed mark: the smoothing filter would blend rays of different marks.
      options.filter = false
      this.session = worldQuery.createHitTestSessionWithOptions(options)
      this.session.stop()
      return true
    } catch (e) {
      this.fail(e)
      return false
    }
  }

  private fail(e: unknown): void {
    if (!this.failed) print(LOG_TAG + " SurfaceProbe: world hit test unavailable: " + e)
    this.failed = true
    // Depth must not stay on after a failure (it costs power on glasses).
    if (this.running && this.session) {
      try {
        this.session.stop()
      } catch (e2) {
        // nothing more to do
      }
    }
    this.running = false
  }
}
