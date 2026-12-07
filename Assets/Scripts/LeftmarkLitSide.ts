/**
 * LeftmarkLitSide.ts: a cue to look left, drawn on the real surface.
 * During a cue two lines of light run over the table or shelf from beside the wearer's gaze to the
 * foot of the mark, with a faint glow between them. Things that lie there are framed, not covered.
 * The lines stay in place while the head turns, and fade as a whole with the cue.
 * Before they show, World Query measures how much room the surface has in front of and behind the
 * middle line, beside the gaze (the only part in view at that time). See sideLine() in LeftmarkGeometry.
 * Owns: one SceneObject "LeftmarkLitSide" with one mesh and one material clone; one SurfaceProbe.
 * Must not: decide when to cue, move with the head, show anything outside a cue, keep depth running.
 * Additive display: brightness is colour, alpha stays 1.
 */
import {SIDE_LINES, SIDE_SHEET, sideLine, sideLineAt, sidePoint, sideRoom, sideSheet} from "./LeftmarkGeometry"
import type {SideLine, SideSheet} from "./LeftmarkGeometry"
import type {HeadSample} from "./LeftmarkCueLogic"
import {SurfaceProbe} from "./LeftmarkSurfaceProbe"
import {LOG_TAG} from "./LeftmarkSceneContracts"

const LIFT_CM = 0.4
/** Soft half width of a line, cm. */
const LINE_CM = 2.6
/** Dimmer than the bead and the mark. */
const BRIGHTNESS = 0.85
/** The lines run from the gaze to the mark in this time. */
const SPREAD_S = 0.8
/** Depth needs about two updates at 5 Hz. The bead leads during this time. */
const WARMUP_S = 0.4
const GIVE_UP_S = 0.7
/** The room is measured this far past the start of the lines, cm. */
const MEASURE_AT_CM = 6
const COLUMNS = 17

export class LitSide {
  private obj: SceneObject
  private mat: Material
  private mesh: MeshBuilder
  private probe = new SurfaceProbe()
  private eye: vec3 | null = null
  private sheet: SideSheet | null = null
  /** Two lines: toward the wearer, away from the wearer. Null until measured. */
  private lines: SideLine[] | null = null
  private cue = 0
  private asked = false
  private wait = 0
  private age = 0
  private gain = 0
  private fadeS = 0

  constructor(private colour: vec4) {
    this.obj = global.scene.createSceneObject("LeftmarkLitSide")
    const visual = this.obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.mat = (requireAsset("../Materials/LeftmarkSideLight.mat") as Material).clone()
    visual.mainMaterial = this.mat
    this.mesh = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3, normalized: true},
      {name: "texture0", components: 2}
    ])
    this.mesh.topology = MeshTopology.Triangles
    this.mesh.indexType = MeshIndexType.UInt16
    // Three strips: near line, far line, glow between them. Wound to face up.
    for (let strip = 0; strip < 3; strip++) {
      for (let c = 0; c < COLUMNS; c++) {
        const i = 2 * (strip * COLUMNS + c)
        this.mesh.appendVerticesInterleaved([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0])
        if (c < COLUMNS - 1) this.mesh.appendIndices([i, i + 1, i + 2, i + 2, i + 1, i + 3])
      }
    }
    visual.mesh = this.mesh.getMesh()
    this.obj.enabled = false
  }

  show(head: HeadSample, markBase: vec3): void {
    this.clear()
    this.sheet = sideSheet(head.pos, head.dir, head.right, markBase)
    if (!this.sheet) return
    this.eye = new vec3(head.pos.x, head.pos.y, head.pos.z)
    this.setGain(1)
    this.probe.start()
  }

  /** Fade the light to 0, then hide the object. */
  hide(fadeS: number): void {
    if (fadeS > 0 && this.obj.enabled) this.fadeS = fadeS
    else this.clear()
  }

  /** Length of the lit part, cm. */
  lengthCm(): number {
    return this.sheet && this.obj.enabled ? (this.foot(this.sheet) - this.sheet.from) * this.grown() : 0
  }

  update(dt: number): void {
    if (!this.sheet) return
    if (this.fadeS > 0) {
      this.setGain(this.gain - dt / this.fadeS)
      if (this.gain <= 0) this.clear()
      return
    }
    if (!this.lines) {
      this.wait += dt
      if (this.wait >= GIVE_UP_S || !this.probe.isRunning()) this.settle(null, null)
      else if (this.wait >= WARMUP_S && !this.asked) this.measure(this.sheet)
      return
    }
    if (this.age > SPREAD_S) return
    this.age += dt
    this.draw(this.sheet, this.lines)
    this.obj.enabled = true
  }

  private measure(s: SideSheet): void {
    if (!this.eye) return
    this.asked = true
    const cue = this.cue
    const n = SIDE_LINES.steps
    const points = [sidePoint(s, s.from + MEASURE_AT_CM, 0)]
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 1; i <= n; i++) points.push(sidePoint(s, s.from + MEASURE_AT_CM, side * i * SIDE_LINES.stepCm))
    }
    this.probe.heights(this.eye, points, (h) => {
      if (cue !== this.cue || this.lines) return
      const seen = h[0] !== null && h[0] >= -SIDE_LINES.dropCm
      this.settle(seen ? sideRoom(h.slice(1, n + 1)) : null, seen ? sideRoom(h.slice(n + 1)) : null)
    })
  }

  private settle(near: number | null, far: number | null): void {
    this.lines = [sideLine(near), sideLine(far)]
    this.probe.stop()
    print(LOG_TAG + " LitSide: room near " + near + " cm, far " + far + " cm (null = not measured)")
  }

  /** Place of the mark's foot on the middle line. */
  private foot(s: SideSheet): number {
    return s.to - SIDE_SHEET.pastMarkCm
  }

  private grown(): number {
    const u = Math.min(1, this.age / SPREAD_S)
    return u * (2 - u)
  }

  private clear(): void {
    this.cue++
    this.sheet = null
    this.lines = null
    this.asked = false
    this.wait = 0
    this.age = 0
    this.fadeS = 0
    this.setGain(0)
    this.obj.enabled = false
    this.probe.stop()
  }

  private setGain(g: number): void {
    this.gain = Math.max(0, g)
    const b = this.gain * BRIGHTNESS
    this.mat.mainPass.baseColor = new vec4(this.colour.x * b, this.colour.y * b, this.colour.z * b, 1)
  }

  /** World coordinates: the object stands at the origin. */
  private draw(s: SideSheet, lines: SideLine[]): void {
    const length = this.foot(s) - s.from
    const g = this.grown()
    for (let c = 0; c < COLUMNS; c++) {
      const t = (g * c) / (COLUMNS - 1)
      const along = s.from + t * length
      const near = -sideLineAt(lines[0], t)
      const far = sideLineAt(lines[1], t)
      this.pair(s, 0, c, t, along, near - LINE_CM, near + LINE_CM, 0, 0.5)
      this.pair(s, 1, c, t, along, far - LINE_CM, far + LINE_CM, 0, 0.5)
      this.pair(s, 2, c, t, along, near, far, 0.75, 0.75)
    }
    this.mesh.updateMesh()
  }

  private pair(s: SideSheet, strip: number, c: number, t: number, along: number, a: number, b: number, va: number, vb: number): void {
    const i = 2 * (strip * COLUMNS + c)
    const p = sidePoint(s, along, a)
    const q = sidePoint(s, along, b)
    this.mesh.setVertexInterleaved(i, [p.x, p.y + LIFT_CM, p.z, 0, 1, 0, t, va])
    this.mesh.setVertexInterleaved(i + 1, [q.x, q.y + LIFT_CM, q.z, 0, 1, 0, t, vb])
  }
}
