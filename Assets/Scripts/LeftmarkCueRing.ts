/**
 * LeftmarkCueRing.ts: the ring of light at the foot of the mark, and the parts of the demonstration.
 * CueRing: during a cue a faint pool of light lies around the foot of the mark, with a ring in it.
 *   The ring is open on the wearer's left and closes while the head turns to the mark.
 *   With the option keepRing it stays for up to 3 s after a cued look (StayTimer). It gives time to
 *   look; it says nothing about what the eyes did.
 * DemoMark: a stand-in bar for the demonstration. It is never a real mark: no id, no pinch, not saved.
 * DemoCaption: the label that says that a demonstration is running.
 * Owns: SceneObjects "LeftmarkCueRing", "LeftmarkDemoMark" (three layers), "LeftmarkDemoCaption".
 * Must not: decide when to cue, read the head, show anything outside a cue, the short stay after it, or a demonstration.
 * Additive display: brightness is colour, alpha stays 1. World units are cm.
 * No imports and no Lens value at the top level, so the pure parts also load under Node.
 */

export interface P3 {
  x: number
  y: number
  z: number
}

const TWO_PI = 2 * Math.PI

/** The ring starts to close at this angle between head and mark, and is closed at the look rule's 10 degrees. */
const OPEN_DEG = 40
const CLOSED_DEG = 10
const OPEN_PART = 0.25
/** The ring closes no faster than this part per second: 0.19 s from open to closed, less than the 0.25 s look. */
const CLOSE_PER_S = 4
/** From here on the ring has no ends. */
const CLOSED_PART = 0.999

/** Above the base of the mark; the guiding light lies at 0.4 cm. */
const LIFT_CM = 0.5
const RING_COLUMNS = 49
/** Small on purpose: a sideboard may have only 4 to 6 cm of surface on the wearer's side of the mark. */
const RING_IN_CM = 2
const RING_OUT_CM = 4
const POOL_COLUMNS = 25
/** Radius: 9 cm across is about 5 degrees at 100 cm. */
const POOL_CM = 4.5
/**
 * Places in SideLight.png. Its lower half (v 0 to 0.5) is a soft line, brightest at v = 0.25.
 * u = 0.6 is full brightness; toward u = 0 it goes dark, which makes the ends of the ring soft.
 */
const FULL_U = 0.6
/** The texture is about 0.29 here: with BRIGHTNESS the middle of the pool is about 0.25, so it must not wash to white. */
const POOL_MIDDLE_V = 0.138
const POOL_EDGE_V = 0.04
const BRIGHTNESS = 0.85
const RISE_S = 0.25

const BAR_CM = 30
const BAR_SEGMENTS = 12

function limit(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

/** Pure. Part of the ring that is drawn: 0.25 at 40 degrees or more, 1 at 10 degrees or less, linear between. */
export function ringFraction(lookAngleDeg: number): number {
  if (!isFinite(lookAngleDeg)) return OPEN_PART
  const t = limit((OPEN_DEG - lookAngleDeg) / (OPEN_DEG - CLOSED_DEG), 0, 1)
  return OPEN_PART + (1 - OPEN_PART) * t
}

/** Pure. Point on the flat ring, local cm. A growing angle runs counterclockwise seen from above. */
export function ringPoint(radiusCm: number, th: number): P3 {
  return {x: radiusCm * Math.cos(th), y: 0, z: -radiusCm * Math.sin(th)}
}

function newMesh(): MeshBuilder {
  const mesh = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2}
  ])
  mesh.topology = MeshTopology.Triangles
  mesh.indexType = MeshIndexType.UInt16
  return mesh
}

/** Design choices, no published values. */
export const STAY = {maxS: 3, awayDeg: 20, awayS: 0.3, fadeS: 0.3}

/** Pure. How long the ring stays after a cued look: 3 s, or until the head has been away for 0.3 s. */
export class StayTimer {
  private on = false
  private totalS = 0
  private awayS = 0

  start(): void {
    this.on = true
    this.totalS = 0
    this.awayS = 0
  }

  stop(): void {
    this.on = false
  }

  isOn(): boolean {
    return this.on
  }

  /** True once, in the frame in which the ring must go. An unusable angle counts as head away. */
  update(dt: number, angleDeg: number): boolean {
    if (!this.on) return false
    const s = isFinite(dt) && dt > 0 ? dt : 0
    this.totalS += s
    this.awayS = angleDeg <= STAY.awayDeg ? 0 : this.awayS + s
    if (this.totalS < STAY.maxS - 1e-9 && this.awayS < STAY.awayS - 1e-9) return false
    this.on = false
    return true
  }
}

export class CueRing {
  private colour: vec4
  private obj: SceneObject
  private mat: Material
  private mesh: MeshBuilder
  /** Direction of the wearer's right on the flat ring: the middle of the drawn part. */
  private middle = 0
  private part = 0
  private gain = 0
  /** More than 0 while the light fades out. */
  private fadeS = 0

  constructor(colour: vec4) {
    this.colour = colour
    this.obj = global.scene.createSceneObject("LeftmarkCueRing")
    const visual = this.obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.mat = (requireAsset("../Materials/LeftmarkSideLight.mat") as Material).clone()
    visual.mainMaterial = this.mat
    this.mesh = newMesh()
    // The ring first, then the pool. Both are wound to face up: the material hides back faces.
    this.addStrip(0, RING_COLUMNS)
    this.addStrip(RING_COLUMNS, POOL_COLUMNS)
    for (let c = 0; c < POOL_COLUMNS; c++) {
      const th = (TWO_PI * c) / (POOL_COLUMNS - 1)
      this.setPair(RING_COLUMNS + c, th, 0, POOL_CM, FULL_U, POOL_MIDDLE_V, POOL_EDGE_V)
    }
    this.drawRing()
    visual.mesh = this.mesh.getMesh()
    this.clear()
  }

  /** Cue start. base = foot of the mark (world cm), headRight = the head's right vector. */
  show(base: P3, headRight: P3): void {
    this.clear()
    const th = Math.atan2(-headRight.z, headRight.x)
    this.middle = isFinite(th) ? th : 0
    this.part = OPEN_PART
    this.drawRing()
    this.obj.getTransform().setWorldPosition(new vec3(base.x, base.y + LIFT_CM, base.z))
    this.obj.enabled = true
  }

  /** Every frame. lookAngleDeg = head to mark during a cue, null otherwise. */
  update(dt: number, lookAngleDeg: number | null): void {
    if (!this.obj.enabled) return
    if (this.fadeS > 0) {
      this.setGain(this.gain - dt / this.fadeS)
      if (this.gain <= 0) this.clear()
      return
    }
    if (this.gain < 1) this.setGain(this.gain + dt / RISE_S)
    if (lookAngleDeg === null) return
    // The ring only closes: a glance back to the right does not open it again.
    const next = Math.min(ringFraction(lookAngleDeg), this.part + CLOSE_PER_S * dt)
    if (next > this.part) {
      this.part = next
      this.drawRing()
    }
  }

  /** Cue end. Gone after fadeS. */
  hide(fadeS: number): void {
    if (!this.obj.enabled) return
    if (fadeS > 0) this.fadeS = fadeS
    else this.clear()
  }

  isVisible(): boolean {
    return this.obj.enabled
  }

  /** Drawn part of the ring, 0.25..1; 0 while hidden. */
  fraction(): number {
    return this.obj.enabled ? this.part : 0
  }

  private clear(): void {
    this.part = 0
    this.fadeS = 0
    this.setGain(0)
    this.obj.enabled = false
  }

  private setGain(g: number): void {
    this.gain = limit(g, 0, 1)
    const b = this.gain * BRIGHTNESS
    this.mat.mainPass.baseColor = new vec4(this.colour.x * b, this.colour.y * b, this.colour.z * b, 1)
  }

  private drawRing(): void {
    const half = Math.PI * this.part
    const closed = this.part >= CLOSED_PART
    const soft = 0.5 * (1 - this.part) + 0.01
    for (let c = 0; c < RING_COLUMNS; c++) {
      const t = c / (RING_COLUMNS - 1)
      const toEnd = 2 * half * Math.min(t, 1 - t)
      const u = closed ? FULL_U : Math.min(FULL_U, (FULL_U * toEnd) / soft)
      this.setPair(c, this.middle + (2 * t - 1) * half, RING_IN_CM, RING_OUT_CM, u, 0, 0.5)
    }
    this.mesh.updateMesh()
  }

  private addStrip(first: number, columns: number): void {
    for (let c = 0; c < columns; c++) {
      const i = 2 * (first + c)
      this.mesh.appendVerticesInterleaved([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0])
      if (c < columns - 1) this.mesh.appendIndices([i, i + 1, i + 2, i + 2, i + 1, i + 3])
    }
  }

  private setPair(column: number, th: number, inCm: number, outCm: number, u: number, vIn: number, vOut: number): void {
    const p = ringPoint(inCm, th)
    const q = ringPoint(outCm, th)
    this.mesh.setVertexInterleaved(2 * column, [p.x, p.y, p.z, 0, 1, 0, u, vIn])
    this.mesh.setVertexInterleaved(2 * column + 1, [q.x, q.y, q.z, 0, 1, 0, u, vOut])
  }
}

interface BarLayer {
  mat: Material
  rgb: number[]
  /** Brightness without and with the cue glow. */
  idle: number
  cue: number
}

export class DemoMark {
  private root: SceneObject
  private layers: BarLayer[] = []
  private gain = 0
  private glow = 0
  private glowOn = false
  private glowS = RISE_S
  /** More than 0 while the bar fades out. */
  private fadeS = 0

  constructor() {
    this.root = global.scene.createSceneObject("LeftmarkDemoMark")
    const accent = [0.2, 0.9, 1]
    this.addLayer("DemoCore", 1.75, [0.8, 0.97, 1], 0.6, 1)
    this.addLayer("DemoShell", 3.25, accent, 0.5, 1)
    this.addLayer("DemoGlow", 5.5, accent, 0, 0.3)
    this.clear()
  }

  /** centre = middle of the upright bar, world cm. */
  show(centre: P3): void {
    this.clear()
    this.gain = 1
    this.paint()
    this.root.getTransform().setWorldPosition(new vec3(centre.x, centre.y, centre.z))
    this.root.enabled = true
  }

  /** Full change of the glow in overS seconds. */
  setGlow(on: boolean, overS: number = RISE_S): void {
    this.glowOn = on
    this.glowS = Math.max(0.01, overS)
  }

  /** Gone after fadeS. */
  hide(fadeS: number): void {
    if (!this.root.enabled) return
    if (fadeS > 0) this.fadeS = fadeS
    else this.clear()
  }

  update(dt: number): void {
    if (!this.root.enabled) return
    if (this.fadeS > 0) {
      this.gain = Math.max(0, this.gain - dt / this.fadeS)
      if (this.gain <= 0) this.clear()
      else this.paint()
      return
    }
    const target = this.glowOn ? 1 : 0
    if (this.glow === target) return
    this.glow = limit(this.glow + (this.glowOn ? dt : -dt) / this.glowS, 0, 1)
    this.paint()
  }

  isVisible(): boolean {
    return this.root.enabled
  }

  private clear(): void {
    this.gain = 0
    this.glow = 0
    this.glowOn = false
    this.fadeS = 0
    this.paint()
    this.root.enabled = false
  }

  private paint(): void {
    for (const l of this.layers) {
      const b = this.gain * (l.idle + (l.cue - l.idle) * this.glow)
      l.mat.mainPass.baseColor = new vec4(l.rgb[0] * b, l.rgb[1] * b, l.rgb[2] * b, 1)
    }
  }

  private addLayer(name: string, diameterCm: number, rgb: number[], idle: number, cue: number): void {
    const obj = global.scene.createSceneObject(name)
    obj.setParent(this.root)
    const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = this.buildBar(diameterCm / 2)
    const mat = (requireAsset("../Materials/LeftmarkGlow.mat") as Material).clone()
    visual.mainMaterial = mat
    this.layers.push({mat: mat, rgb: rgb, idle: idle, cue: cue})
  }

  /** Capped upright cylinder around the origin, normals outward. Same shape as a real mark. */
  private buildBar(r: number): RenderMesh {
    const n = BAR_SEGMENTS
    const h = BAR_CM / 2
    const verts: number[] = []
    const idx: number[] = []
    // Per column: side bottom, side top, top cap, bottom cap.
    for (let i = 0; i <= n; i++) {
      const a = (TWO_PI * i) / n
      const c = Math.cos(a)
      const s = Math.sin(a)
      const u = 0.5 + 0.5 * c
      const v = 0.5 + 0.5 * s
      verts.push(r * c, -h, r * s, c, 0, s, i / n, 0)
      verts.push(r * c, h, r * s, c, 0, s, i / n, 1)
      verts.push(r * c, h, r * s, 0, 1, 0, u, v)
      verts.push(r * c, -h, r * s, 0, -1, 0, u, v)
    }
    const top = 4 * (n + 1)
    const bottom = top + 1
    verts.push(0, h, 0, 0, 1, 0, 0.5, 0.5)
    verts.push(0, -h, 0, 0, -1, 0, 0.5, 0.5)
    for (let i = 0; i < n; i++) {
      const k = 4 * i
      idx.push(k, k + 1, k + 5, k, k + 5, k + 4)
      idx.push(top, k + 6, k + 2)
      idx.push(bottom, k + 3, k + 7)
    }
    const mesh = newMesh()
    mesh.appendVerticesInterleaved(verts)
    mesh.appendIndices(idx)
    mesh.updateMesh()
    return mesh.getMesh()
  }
}

/**
 * World text: the em square is size / 43.886 cm high (StudioLib.d.ts, Text.size), so 92 gives 2.1 cm.
 * Capitals are then about 1.5 cm (estimate, 0.7 em), 0.84 degrees at 100 cm. The text area is 40 x 8 cm
 * (23 x 4.6 degrees): three lines, 36 characters each (estimate; check the wrap in the preview).
 */
const CAPTION_SIZE = 92

export class DemoCaption {
  private obj: SceneObject
  private label: Text
  private shown = ""

  /** Fixed in the view, 11.6 degrees up: its three lines stay above the bar when the head points at the middle of the bar. */
  constructor(camera: SceneObject) {
    this.obj = global.scene.createSceneObject("LeftmarkDemoCaption")
    this.obj.setParent(camera)
    this.obj.getTransform().setLocalPosition(new vec3(0, 20.5, -100))
    const t = this.obj.createComponent("Component.Text") as Text
    t.size = CAPTION_SIZE
    t.horizontalAlignment = HorizontalAlignment.Center
    t.verticalAlignment = VerticalAlignment.Center
    t.horizontalOverflow = HorizontalOverflow.Wrap
    t.worldSpaceRect = Rect.create(-20, 20, -4, 4)
    t.textFill.mode = TextFillMode.Solid
    t.textFill.color = new vec4(0.75, 0.97, 1, 1)
    t.depthTest = false
    t.text = ""
    this.label = t
    this.obj.enabled = false
  }

  /** "" hides the caption. */
  setText(text: string): void {
    if (text === this.shown) return
    this.shown = text
    this.label.text = text
    this.obj.enabled = text !== ""
  }

  getText(): string {
    return this.shown
  }
}
