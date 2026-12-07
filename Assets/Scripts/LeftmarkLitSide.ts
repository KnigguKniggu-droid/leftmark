/**
 * LeftmarkLitSide.ts: the side that goes missing, drawn on the real surface.
 * During a cue the part of the table or shelf between the wearer's gaze and the mark lights up.
 * It stays in place while the head turns, and fades as a whole with the cue.
 * Owns: one SceneObject "LeftmarkLitSide" with one flat sheet (two triangles) and one material clone.
 *   Place: sideSheet() in LeftmarkGeometry.
 * Must not: decide when to cue, move with the head, show anything outside a cue.
 * Additive display: brightness is colour, alpha stays 1.
 */
import {sidePoint, sideSheet} from "./LeftmarkGeometry"
import type {SideSheet} from "./LeftmarkGeometry"
import type {HeadSample} from "./LeftmarkCueLogic"

/** Depth of the sheet, cm; its long edges are soft. It lies a little behind the mark's line. */
const DEPTH_CM = 46
const DEPTH_SHIFT_CM = 4
const LIFT_CM = 0.4
/** Dimmer than the bead and the mark: things on the table stay visible in the light. */
const BRIGHTNESS = 0.6
/** The light runs from the gaze to the mark in this time, together with the first bead. */
const SPREAD_S = 0.8

export class LitSide {
  private obj: SceneObject
  private mat: Material
  private mesh: MeshBuilder
  private sheet: SideSheet | null = null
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
    // Corners: gaze end near and far, mark end near and far. Wound to face up.
    for (let i = 0; i < 4; i++) this.mesh.appendVerticesInterleaved([0, 0, 0, 0, 1, 0, i < 2 ? 0 : 1, i % 2])
    this.mesh.appendIndices([0, 1, 2, 2, 1, 3])
    visual.mesh = this.mesh.getMesh()
    this.obj.enabled = false
  }

  show(head: HeadSample, markBase: vec3): void {
    this.sheet = sideSheet(head.pos, head.dir, head.right, markBase)
    this.age = 0
    this.fadeS = 0
    this.setGain(1)
    this.obj.enabled = false
  }

  /** Fade the light to 0, then hide the object. */
  hide(fadeS: number): void {
    if (fadeS > 0 && this.obj.enabled) this.fadeS = fadeS
    else this.clear()
  }

  /** Length of the lit part, cm. */
  lengthCm(): number {
    return this.sheet && this.obj.enabled ? this.end() - this.sheet.from : 0
  }

  update(dt: number): void {
    if (!this.sheet) return
    if (this.fadeS > 0) {
      this.setGain(this.gain - dt / this.fadeS)
      if (this.gain <= 0) this.clear()
      return
    }
    if (this.age > SPREAD_S) return
    this.age += dt
    this.draw(this.sheet)
    this.obj.enabled = true
  }

  private end(): number {
    const s = this.sheet
    if (!s) return 0
    const u = Math.min(1, this.age / SPREAD_S)
    return s.from + (s.to - s.from) * u * (2 - u)
  }

  private clear(): void {
    this.sheet = null
    this.fadeS = 0
    this.setGain(0)
    this.obj.enabled = false
  }

  private setGain(g: number): void {
    this.gain = Math.max(0, g)
    const b = this.gain * BRIGHTNESS
    this.mat.mainPass.baseColor = new vec4(this.colour.x * b, this.colour.y * b, this.colour.z * b, 1)
  }

  /** World coordinates: the object stands at the origin. */
  private draw(s: SideSheet): void {
    for (let i = 0; i < 4; i++) {
      const p = sidePoint(s, i < 2 ? s.from : this.end(), DEPTH_SHIFT_CM + (i % 2 ? 0.5 : -0.5) * DEPTH_CM)
      this.mesh.setVertexInterleaved(i, [p.x, p.y + LIFT_CM, p.z, 0, 1, 0, i < 2 ? 0 : 1, i % 2])
    }
    this.mesh.updateMesh()
  }
}
