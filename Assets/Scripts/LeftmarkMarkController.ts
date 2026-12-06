/**
 * LeftmarkMarkController.ts
 * Owns: the list of marks (round bars of light). Builds each mark at runtime:
 *   root "Mark_<id>" (world position = bar CENTRE; inputs and setMarkBase use the BASE)
 *   with collider + Interactable + InteractableManipulation (translate only), and
 *   child layers "Core", "Shell", "Glow1", "Glow2" (MeshBuilder cylinders, 12 segments,
 *   each with its own clone of markMaterial). Upright = axis local Y, length 30 cm;
 *   lying = axis local Z, length 24 cm.
 *   Animates idle / hover / cue glow / ripple / cue proximity / ack pulse in one UpdateEvent.
 * Public: onMarkGrabbed, onMarkDropped, getMarkSamples, getMarkIds, getMarkCentre,
 *   getMarkBase, isUpright, addMarkInFront, setMarkBase, setCueGlow, playRipple,
 *   setCueProximity, playAckPulse, isDragging, getActiveMarkId.
 * @inputs: markMaterial, accentColor, markAPosition, markAUpright, markBPosition,
 *   markBUpright, spawnDistanceCm, glowBoost, idleIntensity, hoverIntensity, debugColliders.
 * Must not: touch other ScriptComponents in onAwake; use alpha fades, textures or dark
 *   content (brightness only via mainPass.baseColor, alpha 1); throw on unknown ids.
 * Size reason (> 400 lines): mesh building, IK wiring and the per-mark light animation
 *   share one private MarkState record; splitting would expose that state across files.
 */
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import type {MarkSample} from "./LeftmarkCueLogic"
import {MARK_UPRIGHT_COLLIDER_CM, MARK_LYING_COLLIDER_CM, LOG_TAG} from "./LeftmarkSceneContracts"

const UPRIGHT_LEN_CM = 30
const LYING_LEN_CM = 24
const SEGMENTS = 12
const CORE_D_CM = 1.75
const SHELL_D_CM = 3.25
const GLOW1_D_CM = 4.25
const GLOW2_D_CM = 5.5
const LEN_PAD_CM = 0.5
const CORE_RGB = new vec3(0.8, 0.97, 1.0)
const CORE_BASE = 0.6
const SHELL_IDLE = 0.5
const GLOW1_GAIN = 0.45
const GLOW2_GAIN = 0.22
const RIPPLE_DURATION_S = 0.8
const RIPPLE_END_SCALE = 1.6
const RIPPLE_GAIN = 0.6
const GLOW_ON_RAMP_S = 0.25
const HOVER_RATE_PER_S = 4
const ACK_CORE_GAIN = 0.4
const ACK_GLOW1_GAIN = 0.5
const SPAWN_DROP_CM = 15

interface Layer {
  obj: SceneObject
  mat: Material
}

interface MarkState {
  id: string
  upright: boolean
  root: SceneObject
  core: Layer | null
  shell: Layer | null
  glow1: Layer | null
  glow2: Layer | null
  manip: InteractableManipulation
  shellLevel: number
  hovered: boolean
  glowLevel: number
  glowTarget: number
  glowRate: number
  rippleT: number // < 0 when inactive
  proximity: number | null
  ackT: number // < 0 when inactive
  ackDur: number
}

/** Most marks a carer can place (default two + two added). */
const MAX_MARKS = 4

@component
export class LeftmarkMarkController extends BaseScriptComponent {
  @input markMaterial: Material
  @input @widget(new ColorWidget()) accentColor: vec4 = new vec4(0.2, 0.9, 1.0, 1.0)
  @input markAPosition: vec3 = new vec3(83, -94, -10)
  @input markAUpright: boolean = true
  @input markBPosition: vec3 = new vec3(-15, -141, -307)
  @input markBUpright: boolean = false
  @input spawnDistanceCm: number = 85
  @input glowBoost: number = 2
  @input idleIntensity: number = 0.45
  @input hoverIntensity: number = 0.75
  @input debugColliders: boolean = false

  private grabbedEvent = new Event<string>()
  onMarkGrabbed: PublicApi<string> = this.grabbedEvent.publicApi()
  private droppedEvent = new Event<string>()
  onMarkDropped: PublicApi<string> = this.droppedEvent.publicApi()

  private marks: MarkState[] = []
  private nextIndex = 3
  private activeId: string | null = null
  private meshCache: {[key: string]: RenderMesh} = {}

  onAwake(): void {
    if (!this.markMaterial) {
      print(LOG_TAG + " MarkController: markMaterial not wired")
    }
    this.createMark("A", this.markAPosition, this.markAUpright)
    this.createMark("B", this.markBPosition, this.markBUpright)
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  // ---------- public surface ----------

  getMarkSamples(): MarkSample[] {
    const out: MarkSample[] = []
    for (const m of this.marks) {
      const p = m.root.getTransform().getWorldPosition()
      out.push({id: m.id, pos: {x: p.x, y: p.y, z: p.z}})
    }
    return out
  }

  getMarkIds(): string[] {
    return this.marks.map((m) => m.id)
  }

  getMarkCentre(id: string): vec3 | null {
    const m = this.find(id)
    return m ? m.root.getTransform().getWorldPosition() : null
  }

  getMarkBase(id: string): vec3 | null {
    const m = this.find(id)
    if (!m) return null
    const c = m.root.getTransform().getWorldPosition()
    return new vec3(c.x, c.y - this.halfHeight(m.upright), c.z)
  }

  isUpright(id: string): boolean {
    const m = this.find(id)
    return m ? m.upright : false
  }

  /** At most MAX_MARKS marks. Returns "" (and logs one line) when the limit is reached. */
  addMarkInFront(headPos: vec3, headDir: vec3): string {
    if (this.getMarkIds().length >= MAX_MARKS) {
      print("[Leftmark] MarkController: Add mark ignored, " + MAX_MARKS + " marks already exist")
      return ""
    }
    let dx = headDir.x
    let dz = headDir.z
    const len = Math.sqrt(dx * dx + dz * dz)
    if (len < 1e-4) {
      dx = 0
      dz = -1
    } else {
      dx /= len
      dz /= len
    }
    const centre = new vec3(
      headPos.x + dx * this.spawnDistanceCm,
      headPos.y - SPAWN_DROP_CM,
      headPos.z + dz * this.spawnDistanceCm
    )
    const base = new vec3(centre.x, centre.y - this.halfHeight(true), centre.z)
    const id = "M" + this.nextIndex
    this.nextIndex++
    this.createMark(id, base, true)
    this.activeId = id
    return id
  }

  setMarkBase(id: string, base: vec3): boolean {
    const m = this.find(id)
    if (!m || !base) return false
    m.root.getTransform().setWorldPosition(new vec3(base.x, base.y + this.halfHeight(m.upright), base.z))
    return true
  }

  setCueGlow(id: string, on: boolean, fadeS: number): void {
    const m = this.find(id)
    if (!m) return
    m.glowTarget = on ? 1 : 0
    if (!on) m.rippleT = -1 // cancel a running ripple with the glow
    const dur = on ? GLOW_ON_RAMP_S : Math.max(0.01, fadeS || 0)
    m.glowRate = 1 / dur
  }

  playRipple(id: string): void {
    const m = this.find(id)
    if (!m || !m.glow2) return
    m.rippleT = 0
  }

  /** Called by Main every frame while a cue is active; null on cue end. */
  setCueProximity(id: string, lookAngleDeg: number | null): void {
    const m = this.find(id)
    if (!m) return
    if (lookAngleDeg === null || lookAngleDeg === undefined || !isFinite(lookAngleDeg)) {
      m.proximity = null
      this.updateCore(m)
      return
    }
    m.proximity = clamp01((60 - lookAngleDeg) / 50)
  }

  /** One short brightness pulse on Core + Glow1 that finishes within durationS. */
  playAckPulse(id: string, durationS: number): void {
    const m = this.find(id)
    if (!m) return
    m.ackDur = Math.max(0.02, durationS || 0) * 0.95
    m.ackT = 0
  }

  isDragging(): boolean {
    for (const m of this.marks) {
      if (m.manip && m.manip.isManipulating()) return true
    }
    return false
  }

  getActiveMarkId(): string | null {
    return this.activeId
  }

  // ---------- construction ----------

  private createMark(id: string, base: vec3, upright: boolean): void {
    const root = global.scene.createSceneObject("Mark_" + id)
    root.setParent(this.getSceneObject())
    const tr = root.getTransform()
    tr.setWorldRotation(quat.quatIdentity())
    tr.setLocalScale(vec3.one())
    tr.setWorldPosition(new vec3(base.x, base.y + this.halfHeight(upright), base.z))

    const col = root.createComponent("Physics.ColliderComponent") as ColliderComponent
    const box = Shape.createBoxShape()
    const c = upright ? MARK_UPRIGHT_COLLIDER_CM : MARK_LYING_COLLIDER_CM
    box.size = new vec3(c.x, c.y, c.z)
    col.shape = box
    col.fitVisual = false
    col.debugDrawEnabled = this.debugColliders

    const len = upright ? UPRIGHT_LEN_CM : LYING_LEN_CM
    const core = this.makeLayer(root, "Core", CORE_D_CM, len, upright)
    const shell = this.makeLayer(root, "Shell", SHELL_D_CM, len + LEN_PAD_CM, upright)
    const glow1 = this.makeLayer(root, "Glow1", GLOW1_D_CM, len + 2 * LEN_PAD_CM, upright)
    const glow2 = this.makeLayer(root, "Glow2", GLOW2_D_CM, len + 3 * LEN_PAD_CM, upright)
    if (glow1) glow1.obj.enabled = false
    if (glow2) glow2.obj.enabled = false

    const interactable = root.createComponent(Interactable.getTypeName()) as Interactable
    const manip = root.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation
    manip.setCanRotate(false)
    manip.setCanScale(false)
    manip.setCanTranslate(true)
    manip.setNewInteractable(interactable)

    const state: MarkState = {
      id: id,
      upright: upright,
      root: root,
      core: core,
      shell: shell,
      glow1: glow1,
      glow2: glow2,
      manip: manip,
      shellLevel: this.shellIdle(),
      hovered: false,
      glowLevel: 0,
      glowTarget: 0,
      glowRate: 1 / GLOW_ON_RAMP_S,
      rippleT: -1,
      proximity: null,
      ackT: -1,
      ackDur: 0.15
    }
    this.updateCore(state)
    if (shell) this.setAccent(shell.mat, state.shellLevel)
    this.marks.push(state)

    interactable.onHoverEnter.add(() => {
      state.hovered = true
    })
    interactable.onHoverExit.add(() => {
      state.hovered = false
    })
    manip.onManipulationStart.add(() => {
      this.activeId = state.id
      this.grabbedEvent.invoke(state.id)
    })
    manip.onManipulationEnd.add(() => {
      root.getTransform().setWorldRotation(quat.quatIdentity())
      this.droppedEvent.invoke(state.id)
    })
  }

  private makeLayer(root: SceneObject, name: string, diameter: number, length: number, upright: boolean): Layer | null {
    if (!this.markMaterial) return null
    const obj = global.scene.createSceneObject(name)
    obj.setParent(root)
    const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = this.getCylinder(diameter / 2, length, upright)
    const mat = this.markMaterial.clone()
    rmv.mainMaterial = mat
    return {obj: obj, mat: mat}
  }

  private getCylinder(radius: number, length: number, upright: boolean): RenderMesh {
    const key = radius + "_" + length + "_" + (upright ? "y" : "z")
    if (!this.meshCache[key]) {
      this.meshCache[key] = this.buildCylinder(radius, length, upright)
    }
    return this.meshCache[key]
  }

  /**
   * Capped cylinder centred at origin, SEGMENTS radial segments, outward normals,
   * CCW from outside. Built along +Y; lying variant rotated +90 deg about X (axis -> Z).
   */
  private buildCylinder(r: number, length: number, axisY: boolean): RenderMesh {
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3, normalized: true},
      {name: "texture0", components: 2}
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const h = length / 2
    const verts: number[] = []
    const idx: number[] = []
    let count = 0
    const push = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number): number => {
      if (axisY) {
        verts.push(px, py, pz, nx, ny, nz, u, v)
      } else {
        // rotation +90 deg about X: (x, y, z) -> (x, -z, y)
        verts.push(px, -pz, py, nx, -nz, ny, u, v)
      }
      return count++
    }
    // side
    const bot: number[] = []
    const top: number[] = []
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (2 * Math.PI * i) / SEGMENTS
      const cx = Math.cos(a)
      const sz = Math.sin(a)
      bot.push(push(r * cx, -h, r * sz, cx, 0, sz, i / SEGMENTS, 0))
      top.push(push(r * cx, h, r * sz, cx, 0, sz, i / SEGMENTS, 1))
    }
    for (let i = 0; i < SEGMENTS; i++) {
      idx.push(bot[i], top[i], top[i + 1], bot[i], top[i + 1], bot[i + 1])
    }
    // caps
    const ct = push(0, h, 0, 0, 1, 0, 0.5, 0.5)
    const cb = push(0, -h, 0, 0, -1, 0, 0.5, 0.5)
    const capT: number[] = []
    const capB: number[] = []
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (2 * Math.PI * i) / SEGMENTS
      const cx = Math.cos(a)
      const sz = Math.sin(a)
      capT.push(push(r * cx, h, r * sz, 0, 1, 0, 0.5 + 0.5 * cx, 0.5 + 0.5 * sz))
      capB.push(push(r * cx, -h, r * sz, 0, -1, 0, 0.5 + 0.5 * cx, 0.5 + 0.5 * sz))
    }
    for (let i = 0; i < SEGMENTS; i++) {
      idx.push(ct, capT[i + 1], capT[i])
      idx.push(cb, capB[i], capB[i + 1])
    }
    mb.appendVerticesInterleaved(verts)
    mb.appendIndices(idx)
    mb.updateMesh()
    return mb.getMesh()
  }

  // ---------- animation ----------

  private onUpdate(): void {
    const dt = getDeltaTime()
    for (const m of this.marks) {
      // cue glow level
      m.glowLevel = approach(m.glowLevel, m.glowTarget, m.glowRate * dt)

      // ack pulse (sin bump, ends at the cleared level)
      let ack = 0
      if (m.ackT >= 0) {
        m.ackT += dt
        const p = m.ackT / m.ackDur
        if (p >= 1) {
          m.ackT = -1
        } else {
          ack = Math.sin(Math.PI * p)
        }
      }

      // shell: idle / hover, boosted by cue glow
      const base = m.hovered ? this.hoverIntensity : this.shellIdle()
      m.shellLevel = approach(m.shellLevel, base, HOVER_RATE_PER_S * dt)
      const boosted = Math.max(m.shellLevel, Math.min(1, this.shellIdle() * this.glowBoost))
      const shellI = m.shellLevel + (boosted - m.shellLevel) * m.glowLevel
      if (m.shell) this.setAccent(m.shell.mat, shellI)

      // core: idle base + cue proximity + ack
      this.updateCore(m, ack * ACK_CORE_GAIN)

      // glow1
      if (m.glow1) {
        const g1 = GLOW1_GAIN * m.glowLevel + ACK_GLOW1_GAIN * ack
        this.showLevel(m.glow1, g1)
      }

      // glow2 + ripple
      if (m.glow2) {
        let g2 = GLOW2_GAIN * m.glowLevel
        let s = 1
        if (m.rippleT >= 0) {
          m.rippleT += dt
          const p = Math.min(1, m.rippleT / RIPPLE_DURATION_S)
          s = 1 + (RIPPLE_END_SCALE - 1) * p
          g2 = Math.max(g2, RIPPLE_GAIN * (1 - p))
          if (p >= 1) {
            m.rippleT = -1
            s = 1
          }
        }
        m.glow2.obj.getTransform().setLocalScale(m.upright ? new vec3(s, 1, s) : new vec3(s, s, 1))
        this.showLevel(m.glow2, g2)
      }
    }
  }

  // ---------- helpers ----------

  private updateCore(m: MarkState, extra: number = 0): void {
    if (!m.core) return
    const p = m.proximity === null ? 0 : m.proximity
    const i = CORE_BASE + p * (1 - CORE_BASE) + extra
    this.setRgb(m.core.mat, CORE_RGB.x * i, CORE_RGB.y * i, CORE_RGB.z * i)
  }

  private showLevel(layer: Layer, level: number): void {
    if (level <= 0.001) {
      if (layer.obj.enabled) layer.obj.enabled = false
      return
    }
    this.setAccent(layer.mat, level)
    if (!layer.obj.enabled) layer.obj.enabled = true
  }

  private shellIdle(): number {
    return SHELL_IDLE * (this.idleIntensity / 0.45)
  }

  private setAccent(mat: Material, intensity: number): void {
    const i = Math.max(0, intensity)
    const col = this.accentColor
    this.setRgb(mat, col.x * i, col.y * i, col.z * i)
  }

  private setRgb(mat: Material | null, r: number, g: number, b: number): void {
    if (!mat) return
    mat.mainPass.baseColor = new vec4(clamp01(r), clamp01(g), clamp01(b), 1)
  }

  private halfHeight(upright: boolean): number {
    return upright ? UPRIGHT_LEN_CM / 2 : SHELL_D_CM / 2
  }

  private find(id: string): MarkState | null {
    for (const m of this.marks) {
      if (m.id === id) return m
    }
    return null
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function approach(cur: number, target: number, step: number): number {
  if (Math.abs(target - cur) <= step) return target
  return cur + (target > cur ? step : -step)
}
