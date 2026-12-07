/**
 * LeftmarkMarkController.ts
 * Owns: the list of marks (round bars of light). Builds each mark at runtime:
 *   root "Mark_<id>" (world position = bar CENTRE; inputs and setMarkBase use the BASE)
 *   with collider + Interactable + InteractableManipulation (translate only), and
 *   child layers "Core", "Shell", "Glow1", "Glow2" (MeshBuilder cylinders, 12 segments,
 *   each with its own clone of markMaterial). Upright = axis local Y; lying = axis local Z.
 *   Length is per mark (MarkState.lengthCm): mark A and added marks 30 cm upright,
 *   mark B markBLengthCm (24) upright; any lying mark 24 cm. Collider = length + 4 cm.
 *   Animates idle / hover / held / cue glow / ripple / cue proximity / ack pulse in one UpdateEvent.
 *   Touch feedback (Core + Shell only, cyan accent only): hover brighter, held brighter again.
 *   Ripple: at cue start (off-view, kept) and ONCE per cue when the mark first comes within
 *   arrivalRippleDeg of the look direction (setCueProximity), so the ripple is seen on arrival.
 * Public: onMarkGrabbed, onMarkDropped, getMarkSamples, getMarkIds, getMarkCentre,
 *   getMarkBase, isUpright, addMarkInFront, setMarkBase, setCueGlow, playRipple,
 *   setCueProximity, playAckPulse, isDragging, getActiveMarkId, onMarkSettled,
 *   isSetupOpen (set by Main), removeAllMarks (LEAF / reset path only).
 *   Accidental pinch: while setup is closed, LeftmarkGrabGuard decides when a pinch is a grab.
 *   Until then the mark follows the hand, but the rest of the Lens sees it at its start point.
 *   After a drop or an add, LeftmarkMarkSettler stands the mark on the surface under it.
 * Preset marks A and B: their positions are preview-room (Sunlit Room) world values. On
 *   glasses the world origin is the device start pose, so they would float at meaningless
 *   places. They are created ONLY in Lens Studio with simulateDevice off, or on a device
 *   (real or simulated) when presetMarksOnDevice is on. Otherwise the Lens starts with no
 *   marks and LeftmarkMain opens first-run setup. One log line says which.
 * @inputs: markMaterial, accentColor, markAPosition, markAUpright, markBPosition,
 *   markBUpright, markBLengthCm, spawnDistanceCm, glowBoost, idleIntensity, hoverIntensity,
 *   arrivalRippleDeg, debugColliders, settleOnSurface, standInFallback, simulateDevice,
 *   presetMarksOnDevice.
 * Must not: touch other ScriptComponents in onAwake; use alpha fades, textures or dark
 *   content (brightness only via mainPass.baseColor, alpha 1); throw on unknown ids.
 * Size reason (> 400 lines): mesh building, IK wiring and the per-mark light animation
 *   share one private MarkState record; splitting would expose that state across files.
 */
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import type {MarkSample} from "./LeftmarkCueLogic"
import type {PlacedMark} from "./LeftmarkMarkKeeper"
import {MARK_UPRIGHT_COLLIDER_CM, MARK_LYING_COLLIDER_CM, LOG_TAG, SCENE_NAMES} from "./LeftmarkSceneContracts"
import {MarkSettler} from "./LeftmarkMarkSettler"
import {GrabGuard} from "./LeftmarkGrabGuard"
import {freeSpot} from "./LeftmarkGeometry"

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
/** With the ripple the mark itself swells once: Shell and Glow1 up to 1.5 times as thick. */
const ARRIVAL_SWELL = 0.5
/** The look can end the ripple at full swell: the mark then eases back in this time, no jump. */
const SWELL_BACK_S = 0.15
const GLOW_ON_RAMP_S = 0.25
const HOVER_RATE_PER_S = 4
const ACK_CORE_GAIN = 0.4
const ACK_GLOW1_GAIN = 0.5
const SPAWN_DROP_CM = 15
/** Touch feedback levels (0..1, at most 1 so the clamp never shifts the hue). Core idle = CORE_BASE. */
const HOVER_CORE = 0.8
const HELD_CORE = 1.0
const HELD_SHELL = 1.0
/** A mark inside arrivalRippleDeg at cue start ripples after the head turns this much closer. */
const ARRIVAL_TURN_DEG = 5
/** Shortest usable bar, cm (markBLengthCm below this falls back to LYING_LEN_CM). */
const MIN_LEN_CM = 5

interface Layer {
  obj: SceneObject
  mat: Material
}

interface MarkState {
  id: string
  upright: boolean
  /** Bar length along its axis, cm. */
  lengthCm: number
  root: SceneObject
  core: Layer | null
  shell: Layer | null
  glow1: Layer | null
  glow2: Layer | null
  manip: InteractableManipulation
  shellLevel: number
  /** Core level from touch (idle CORE_BASE / hover / held), smoothed. */
  coreTouch: number
  hovered: boolean
  /** Between onManipulationStart and onManipulationEnd. */
  held: boolean
  /** Tells a grab from an accidental pinch; one per mark. */
  guard: GrabGuard
  /** The pinch interrupted a settle: an accidental pinch must start it again. */
  settleOwed: boolean
  /** Arrival ripple already played in this cue. */
  arrivalDone: boolean
  /** Arrival angle for this cue, fixed at its first proximity sample; null = not yet. */
  arrivalDeg: number | null
  glowLevel: number
  glowTarget: number
  glowRate: number
  rippleT: number // < 0 when inactive
  swell: number // 0..1
  proximity: number | null
  ackT: number // < 0 when inactive
  ackDur: number
}

/** Most marks a carer can place (default two + two added). */
export const MAX_MARKS = 4
/** Add mark: a spot within NEW_MARK_GAP_CM of another mark is taken; the new one goes NEW_MARK_STEP_CM to the left. */
const NEW_MARK_GAP_CM = 12
const NEW_MARK_STEP_CM = 14

@component
export class LeftmarkMarkController extends BaseScriptComponent {
  @input markMaterial: Material
  @input @widget(new ColorWidget()) accentColor: vec4 = new vec4(0.2, 0.9, 1.0, 1.0)
  @input markAPosition: vec3 = new vec3(83, -96, -10)
  @input markAUpright: boolean = true
  @input markBPosition: vec3 = new vec3(-22, -144.4, -290)
  @input markBUpright: boolean = true
  @input
  @hint("Height of mark B when upright, cm (base stays at markBPosition). Mark A and added marks: 30 cm.")
  markBLengthCm: number = 24
  @input spawnDistanceCm: number = 85
  @input glowBoost: number = 2
  @input idleIntensity: number = 0.45
  @input hoverIntensity: number = 0.75
  @input
  @hint("During a cue the ripple plays once when the mark first comes within this angle of the look (deg).")
  arrivalRippleDeg: number = 20
  @input debugColliders: boolean = false
  @input
  @hint("A dropped or added mark settles onto the real surface under it (world hit test).")
  settleOnSurface: boolean = true
  @input
  @hint("Lens Studio only, Sunlit Room only: stand-in furniture list when the hit test finds nothing.")
  standInFallback: boolean = true
  @input
  @hint("Lens Studio only: start as on glasses (no preset marks, first-run setup). Read once at start.")
  simulateDevice: boolean = false
  @input
  @hint("Developer only: create preset marks A and B on a device start too (their positions are preview-room values).")
  presetMarksOnDevice: boolean = false

  private grabbedEvent = new Event<string>()
  onMarkGrabbed: PublicApi<string> = this.grabbedEvent.publicApi()
  private droppedEvent = new Event<string>()
  onMarkDropped: PublicApi<string> = this.droppedEvent.publicApi()
  /** Fires when a dropped or added mark starts its short move onto a surface. */
  private settledEvent = new Event<string>()
  onMarkSettled: PublicApi<string> = this.settledEvent.publicApi()

  /** Set by Main. Setup open: a pinch on a mark is a grab at once. */
  isSetupOpen: () => boolean = () => false

  private marks: MarkState[] = []
  private nextIndex = 3
  private activeId: string | null = null
  private meshCache: {[key: string]: RenderMesh} = {}
  private settler: MarkSettler | null = null

  onAwake(): void {
    if (!this.markMaterial) {
      print(LOG_TAG + " MarkController: markMaterial not wired")
    }
    if (this.settleOnSurface) {
      // The stand-in list describes the preview room. It must never act on glasses.
      const standIns = this.standInFallback && global.deviceInfoSystem.isEditor()
      this.settler = new MarkSettler(standIns, (id: string) => this.settledEvent.invoke(id))
    }
    this.createPresetMarksIfWanted()
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  /** True on glasses, and in Lens Studio with simulateDevice on. */
  isDeviceStart(): boolean {
    return !global.deviceInfoSystem.isEditor() || this.simulateDevice
  }

  /** Preset marks A and B only in Lens Studio (simulateDevice off), or when forced on a device. One log line. */
  private createPresetMarksIfWanted(): void {
    const editor = global.deviceInfoSystem.isEditor()
    const deviceStart = this.isDeviceStart()
    const where = editor ? "simulateDevice on" : "glasses"
    if (deviceStart) this.hideStandIns(where)
    if (deviceStart && !this.presetMarksOnDevice) {
      print(LOG_TAG + " MarkController: no presets: device start (" + where + "), first-run setup places the marks")
      return
    }
    this.createMark("A", this.markAPosition, this.markAUpright, lengthFor(this.markAUpright, UPRIGHT_LEN_CM))
    this.createMark("B", this.markBPosition, this.markBUpright, this.markBUpright ? this.markBUprightLength() : LYING_LEN_CM)
    if (deviceStart) {
      print(LOG_TAG + " MarkController: presets created on a device start (" + where + ", presetMarksOnDevice on; preview-room positions)")
    } else {
      print(LOG_TAG + " MarkController: presets created (Lens Studio): marks A and B")
    }
  }

  /**
   * Device start: the preview-room stand-in props (mug, place setting) must not show in a real room.
   * Switched off by name; in Lens Studio this runs only with simulateDevice on. One log line.
   */
  private hideStandIns(where: string): void {
    const names = [SCENE_NAMES.standInBelonging, SCENE_NAMES.standInPlaceSetting]
    let hidden = 0
    const visit = (o: SceneObject): void => {
      if (names.indexOf(o.name) >= 0 && o.enabled) {
        o.enabled = false
        hidden++
      }
      for (let i = 0; i < o.getChildrenCount(); i++) visit(o.getChild(i))
    }
    for (let i = 0; i < global.scene.getRootObjectsCount(); i++) visit(global.scene.getRootObject(i))
    print(LOG_TAG + " MarkController: device start (" + where + "): stand-in props hidden: " + hidden)
  }

  // ---------- public surface ----------

  getMarkSamples(): MarkSample[] {
    const out: MarkSample[] = []
    for (const m of this.marks) {
      const p = centreOf(m)
      out.push({id: m.id, pos: {x: p.x, y: p.y, z: p.z}})
    }
    return out
  }

  getMarkIds(): string[] {
    return this.marks.map((m) => m.id)
  }

  getMarkCentre(id: string): vec3 | null {
    const m = this.find(id)
    return m ? centreOf(m) : null
  }

  getMarkBase(id: string): vec3 | null {
    const m = this.find(id)
    if (!m) return null
    // While a mark moves to its surface, report where it WILL stand.
    const pending = this.settler ? this.settler.pendingCentre(id) : null
    const c = pending ? pending : centreOf(m)
    return new vec3(c.x, c.y - halfHeightOf(m), c.z)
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
    const ahead = {x: headPos.x + dx * this.spawnDistanceCm, y: headPos.y - SPAWN_DROP_CM, z: headPos.z + dz * this.spawnDistanceCm}
    const taken = this.marks.map((m) => m.root.getTransform().getWorldPosition())
    const centre = freeSpot(ahead, {x: dz, y: 0, z: -dx}, taken, NEW_MARK_GAP_CM, NEW_MARK_STEP_CM)
    const base = new vec3(centre.x, centre.y - halfHeightFor(true, UPRIGHT_LEN_CM), centre.z)
    const id = "M" + this.nextIndex
    this.nextIndex++
    this.createMark(id, base, true, UPRIGHT_LEN_CM)
    this.activeId = id
    this.requestSettle(id)
    return id
  }

  setMarkBase(id: string, base: vec3): boolean {
    const m = this.find(id)
    if (!m || !base) return false
    if (this.settler) this.settler.cancel(id) // a test move is exact: no settle
    m.root.getTransform().setWorldPosition(new vec3(base.x, base.y + halfHeightOf(m), base.z))
    return true
  }

  setCueGlow(id: string, on: boolean, fadeS: number): void {
    const m = this.find(id)
    if (!m) return
    m.glowTarget = on ? 1 : 0
    if (!on) {
      m.rippleT = -1 // cancel a running ripple with the glow
      m.arrivalDone = false
      m.arrivalDeg = null
    }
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
      m.arrivalDone = false
      m.arrivalDeg = null
      this.updateCore(m)
      return
    }
    m.proximity = clamp01((60 - lookAngleDeg) / 50)
    this.checkArrival(m, lookAngleDeg)
  }

  /** One short brightness pulse on Core + Glow1 that finishes within durationS. */
  playAckPulse(id: string, durationS: number): void {
    const m = this.find(id)
    if (!m) return
    m.ackDur = Math.max(0.02, durationS || 0) * 0.95
    m.ackT = 0
  }

  /** True while a mark is grabbed; a pinch that is not (yet) a grab does not count. */
  isDragging(): boolean {
    for (const m of this.marks) {
      if (m.guard.isGrabbed() && m.manip && m.manip.isManipulating()) return true
    }
    return false
  }

  getActiveMarkId(): string | null {
    return this.activeId
  }

  /** A mark from an earlier session is back at its place. False when the limit is reached. */
  restoreMark(id: string, base: vec3, upright: boolean, lengthCm: number): boolean {
    if (this.find(id) || this.marks.length >= MAX_MARKS) return false
    this.createMark(id, base, upright, lengthCm)
    return true
  }

  /** Every mark with the place where it stands (or will stand after settling), for saving. */
  getPlacedMarks(): PlacedMark[] {
    return this.marks.map((m) => {
      const b = this.getMarkBase(m.id) as vec3
      return {id: m.id, pos: {x: b.x, y: b.y, z: b.z}, lengthCm: m.lengthCm, upright: m.upright}
    })
  }

  /** Carer's Remove button. False when there is no such mark or a hand still holds it. */
  removeMark(id: string): boolean {
    const m = this.find(id)
    if (!m || m.held) return false
    if (this.settler) this.settler.cancel(id)
    this.marks = this.marks.filter((x) => x !== m)
    if (this.activeId === id) this.activeId = null
    if (m.root && !isNull(m.root)) m.root.destroy()
    return true
  }

  /**
   * LEAF / reset path only: destroys every mark (presets included), so a test can start
   * from the device-start state. Ids keep counting (the next added mark is not "A").
   * Returns how many marks were removed. Call from outside this script's UpdateEvent.
   */
  removeAllMarks(): number {
    const n = this.marks.length
    for (const m of this.marks) {
      if (this.settler) this.settler.cancel(m.id)
      if (m.root && !isNull(m.root)) m.root.destroy()
    }
    this.marks = []
    this.activeId = null
    print(LOG_TAG + " MarkController: removed all marks (" + n + ")")
    return n
  }

  // ---------- construction ----------

  private createMark(id: string, base: vec3, upright: boolean, len: number): void {
    const root = global.scene.createSceneObject("Mark_" + id)
    root.setParent(this.getSceneObject())
    const tr = root.getTransform()
    tr.setWorldRotation(quat.quatIdentity())
    tr.setLocalScale(vec3.one())
    tr.setWorldPosition(new vec3(base.x, base.y + halfHeightFor(upright, len), base.z))

    const col = root.createComponent("Physics.ColliderComponent") as ColliderComponent
    const box = Shape.createBoxShape()
    // Contract boxes are for 30 cm upright / 24 cm lying; keep their padding for any length.
    if (upright) {
      const c = MARK_UPRIGHT_COLLIDER_CM
      box.size = new vec3(c.x, c.y - UPRIGHT_LEN_CM + len, c.z)
    } else {
      const c = MARK_LYING_COLLIDER_CM
      box.size = new vec3(c.x, c.y, c.z - LYING_LEN_CM + len)
    }
    col.shape = box
    col.fitVisual = false
    col.debugDrawEnabled = this.debugColliders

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
    // Far pinch: no distance multiplier on depth moves, so a small hand move cannot fling the mark.
    manip.enableStretchZ = false
    manip.setNewInteractable(interactable)

    const state: MarkState = {
      id: id,
      upright: upright,
      lengthCm: len,
      root: root,
      core: core,
      shell: shell,
      glow1: glow1,
      glow2: glow2,
      manip: manip,
      shellLevel: this.shellIdle(),
      coreTouch: CORE_BASE,
      hovered: false,
      held: false,
      guard: new GrabGuard(),
      settleOwed: false,
      arrivalDone: false,
      arrivalDeg: null,
      glowLevel: 0,
      glowTarget: 0,
      glowRate: 1 / GLOW_ON_RAMP_S,
      rippleT: -1,
      swell: 0,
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
      state.held = true
      state.settleOwed = !!this.settler && this.settler.isBusy(state.id)
      if (state.guard.start(getTime(), root.getTransform().getWorldPosition(), this.isSetupOpen())) this.grab(state)
    })
    manip.onManipulationEnd.add(() => this.endPinch(state))
  }

  /** The pinch is a grab: from here the rest of the Lens knows about it. */
  private grab(m: MarkState): void {
    this.activeId = m.id
    if (this.settler) {
      this.settler.cancel(m.id)
      this.settler.noteGrab()
    }
    this.grabbedEvent.invoke(m.id)
  }

  /** End of a pinch: a grabbed mark is dropped; after an accidental pinch the mark goes back, no event. */
  private endPinch(m: MarkState): void {
    m.held = false
    const end = m.guard.end()
    if (end === "back") {
      const h = m.guard.getHome()
      m.root.getTransform().setWorldPosition(new vec3(h.x, h.y, h.z))
      if (m.settleOwed) this.requestSettle(m.id)
    } else if (end === "drop") {
      m.root.getTransform().setWorldRotation(quat.quatIdentity())
      this.requestSettle(m.id)
      this.droppedEvent.invoke(m.id)
    }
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
    if (this.settler) this.settler.update(dt, this.isDragging())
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

      // touch: idle / hover / held (held wins), Core + Shell only.
      // Held comes from the live manipulation state, so a missed onManipulationEnd
      // (interactable disabled or interaction cancelled while held) cannot leave it bright.
      m.held = !!m.manip && m.manip.isManipulating()
      if (m.guard.isPending()) {
        // Not (yet) a grab. A pinch lost without an end event counts as a release.
        if (!m.held) this.endPinch(m)
        else if (m.guard.update(getTime(), m.root.getTransform().getWorldPosition())) this.grab(m)
      }
      const shellTarget = m.held ? HELD_SHELL : m.hovered ? this.hoverIntensity : this.shellIdle()
      const coreTarget = m.held ? HELD_CORE : m.hovered ? HOVER_CORE : CORE_BASE
      m.coreTouch = approach(m.coreTouch, coreTarget, HOVER_RATE_PER_S * dt)

      // shell: touch level, boosted by cue glow
      m.shellLevel = approach(m.shellLevel, shellTarget, HOVER_RATE_PER_S * dt)
      const boosted = Math.max(m.shellLevel, Math.min(1, this.shellIdle() * this.glowBoost))
      const shellI = m.shellLevel + (boosted - m.shellLevel) * m.glowLevel
      if (m.shell) this.setAccent(m.shell.mat, shellI)

      // core: max(touch, cue proximity) + ack
      this.updateCore(m, ack * ACK_CORE_GAIN)

      // ripple time: 0..1, then off (-1 is idle)
      let ripple = -1
      if (m.rippleT >= 0) {
        m.rippleT += dt
        ripple = Math.min(1, m.rippleT / RIPPLE_DURATION_S)
        if (ripple >= 1) m.rippleT = -1
      }
      m.swell = ripple >= 0 ? Math.sin(Math.PI * ripple) : approach(m.swell, 0, dt / SWELL_BACK_S)
      this.setThickness(m, m.shell, 1 + ARRIVAL_SWELL * m.swell)
      this.setThickness(m, m.glow1, 1 + ARRIVAL_SWELL * m.swell)

      // glow1
      if (m.glow1) {
        const g1 = GLOW1_GAIN * m.glowLevel + ACK_GLOW1_GAIN * ack
        this.showLevel(m.glow1, g1)
      }

      // glow2 + ripple
      if (m.glow2) {
        let g2 = GLOW2_GAIN * m.glowLevel
        let s = 1
        if (ripple >= 0 && ripple < 1) {
          s = 1 + (RIPPLE_END_SCALE - 1) * ripple
          g2 = Math.max(g2, RIPPLE_GAIN * (1 - ripple))
        }
        this.setThickness(m, m.glow2, s)
        this.showLevel(m.glow2, g2)
      }
    }
  }

  // ---------- helpers ----------

  private updateCore(m: MarkState, extra: number = 0): void {
    if (!m.core) return
    const p = m.proximity === null ? 0 : m.proximity
    const i = Math.max(m.coreTouch, CORE_BASE + p * (1 - CORE_BASE)) + extra
    this.setRgb(m.core.mat, CORE_RGB.x * i, CORE_RGB.y * i, CORE_RGB.z * i)
  }

  /**
   * Arrival ripple, ONCE per cue, only while the cue glow is on. The angle is fixed at the cue's
   * first proximity sample: arrivalRippleDeg, or (when the mark already starts inside it, e.g. the
   * table mark at about 23 deg) ARRIVAL_TURN_DEG closer than the start angle, so the ripple still
   * plays as the mark comes toward the view instead of at cue start. setCueGlow(off) cancels it.
   */
  private checkArrival(m: MarkState, angleDeg: number): void {
    if (m.arrivalDone || m.glowTarget <= 0 || !m.glow2) return
    if (m.arrivalDeg === null) {
      const cap = isFinite(this.arrivalRippleDeg) && this.arrivalRippleDeg > 0 ? this.arrivalRippleDeg : 30
      m.arrivalDeg = Math.min(cap, angleDeg - ARRIVAL_TURN_DEG)
    }
    if (angleDeg <= m.arrivalDeg) {
      m.arrivalDone = true
      m.rippleT = 0
    }
  }

  /** Scales a layer across the bar, not along it. */
  private setThickness(m: MarkState, layer: Layer | null | undefined, s: number): void {
    if (layer) layer.obj.getTransform().setLocalScale(m.upright ? new vec3(s, 1, s) : new vec3(s, s, 1))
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

  /** Ask the settler to stand this mark on the surface under it (after a drop or an add). */
  private requestSettle(id: string): void {
    const m = this.find(id)
    if (!m || !this.settler) return
    const footprint = m.upright
      ? {halfX: SHELL_D_CM / 2, halfZ: SHELL_D_CM / 2}
      : {halfX: SHELL_D_CM / 2, halfZ: m.lengthCm / 2}
    this.settler.request(id, {
      root: m.root,
      halfHeight: halfHeightOf(m),
      footprint: footprint,
      isHeld: () => !!m.manip && m.manip.isManipulating()
    })
  }

  /** markBLengthCm, or LYING_LEN_CM (24) when it is not a usable number. */
  private markBUprightLength(): number {
    const v = this.markBLengthCm
    if (typeof v === "number" && isFinite(v) && v >= MIN_LEN_CM) return v
    print(LOG_TAG + " MarkController: markBLengthCm " + v + " not usable (< " + MIN_LEN_CM + " cm), using " + LYING_LEN_CM)
    return LYING_LEN_CM
  }

  private find(id: string): MarkState | null {
    for (const m of this.marks) {
      if (m.id === id) return m
    }
    return null
  }
}

/** Bar length: the given upright length, or the fixed lying length. */
function lengthFor(upright: boolean, uprightLenCm: number): number {
  return upright ? uprightLenCm : LYING_LEN_CM
}

/** Centre height above the base, cm: half the length upright, the shell radius lying. */
function halfHeightFor(upright: boolean, lenCm: number): number {
  return upright ? lenCm / 2 : SHELL_D_CM / 2
}

function halfHeightOf(m: MarkState): number {
  return halfHeightFor(m.upright, m.lengthCm)
}

/** World centre of the mark; its start point while a pinch on it is not (yet) a grab. */
function centreOf(m: MarkState): vec3 {
  if (!m.guard.isPending()) return m.root.getTransform().getWorldPosition()
  const h = m.guard.getHome()
  return new vec3(h.x, h.y, h.z)
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function approach(cur: number, target: number, step: number): number {
  if (Math.abs(target - cur) <= step) return target
  return cur + (target > cur ? step : -step)
}
