// OWNS: per-frame head pose sampling from the camera transform (plain module, not a component).
// INPUTS: camera SceneObject via constructor; optional HeadSample override per sample() call.
// MUST NOT: touch other components, subscribe to events, or alter the override it is given.
// Look dir = transform.back (InteractionKit convention; sign checked by the one-time basis log).

import type {HeadSample} from "./LeftmarkCueLogic"

export function toVec3(p: {x: number; y: number; z: number}): vec3 {
  return new vec3(p.x, p.y, p.z)
}

export function toPlain(v: vec3): {x: number; y: number; z: number} {
  return {x: v.x, y: v.y, z: v.z}
}

function fmt(v: vec3): string {
  return "(" + v.x.toFixed(3) + ", " + v.y.toFixed(3) + ", " + v.z.toFixed(3) + ")"
}

export class HeadSource {
  private cameraObject: SceneObject
  private logged: boolean = false
  private nullReported: boolean = false

  constructor(cameraObject: SceneObject) {
    this.cameraObject = cameraObject
  }

  /** override non-null -> returned as-is (copy). Else live camera sample with dir/right normalized (plain objects). */
  sample(override: HeadSample | null): HeadSample {
    if (override) {
      return {
        pos: {x: override.pos.x, y: override.pos.y, z: override.pos.z},
        dir: {x: override.dir.x, y: override.dir.y, z: override.dir.z},
        right: {x: override.right.x, y: override.right.y, z: override.right.z},
      }
    }
    if (!this.hasCamera()) {
      if (!this.nullReported) {
        this.nullReported = true
        print("[Leftmark] HeadSource ERROR: camera object is null; returning fixed safe pose")
      }
      return {pos: {x: 0, y: 0, z: 0}, dir: {x: 0, y: 0, z: -1}, right: {x: 1, y: 0, z: 0}}
    }
    this.logBasisOnce()
    return {
      pos: toPlain(this.getWorldPosition()),
      dir: toPlain(this.getLookDirection()),
      right: toPlain(this.getRightDirection()),
    }
  }

  /** prints position, back, forward, right once (idempotent). sample() calls it on first live sample. */
  logBasisOnce(): void {
    if (this.logged || !this.hasCamera()) return
    this.logged = true
    const t = this.cameraObject.getTransform()
    print("[Leftmark] HeadSource pos=" + fmt(t.getWorldPosition()) + " back=" + fmt(t.back) +
      " forward=" + fmt(t.forward) + " right=" + fmt(t.right))
  }

  getWorldPosition(): vec3 {
    if (!this.hasCamera()) return vec3.zero()
    return this.cameraObject.getTransform().getWorldPosition()
  }

  getLookDirection(): vec3 {
    if (!this.hasCamera()) return new vec3(0, 0, -1)
    return this.cameraObject.getTransform().back.normalize()
  }

  getRightDirection(): vec3 {
    if (!this.hasCamera()) return new vec3(1, 0, 0)
    return this.cameraObject.getTransform().right.normalize()
  }

  private hasCamera(): boolean {
    return !!this.cameraObject && !isNull(this.cameraObject)
  }
}
