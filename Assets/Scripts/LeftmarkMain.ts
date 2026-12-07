/**
 * LeftmarkMain.ts — entry script, on authored root "Leftmark".
 * Owns: the per-frame orchestration table only:
 *   frame time -> HeadSource sample ->
 *   MarkController mark samples -> CueEngine.update -> route events to
 *   CueView / Audio / MarkController; drives LeftmarkSetupUI; owns setup mode.
 * @inputs: cameraObject, markController, cueView, audio, setupUI, testHooks,
 *   plus the brief's tunables (all placeholders, N is a demo value),
 *   firstRunDistanceCm, firstRunDropCm.
 * First-run setup (device start): when no mark exists after start (glasses, or
 *   MarkController.simulateDevice in Lens Studio), setup opens on the first frame:
 *   panel centre firstRunDistanceCm ahead of the head (horizontal look direction) and
 *   firstRunDropCm below eye level, facing the wearer, hint line on, Add mark active.
 *   The idle timeout never closes setup while there are zero marks, unless saved marks stand
 *   in another room (LeftmarkRemember): then the panel must not stay with the wearer. After the first
 *   Add mark the hint goes and the normal flow runs (panel follows the mark, Done, idle
 *   timeout). Done with zero marks keeps setup open with the hint (one log line): with no
 *   mark there is nothing to grab to reopen setup, so closing would leave an empty Lens.
 * Show me (LeftmarkShowMe): a labelled demonstration with a 1 s wait in a second CueEngine.
 *   Its events go through the same route(), tagged "demo:". The wearer's engine is paused
 *   meanwhile, as in setup: wait and history stay, the count of seconds starts again. Target:
 *   the mark being set up, or a stand-in bar (DEMO_ID) from the start card and the first-run panel.
 * Start card (preview with preset marks only): its own flag (startCardAt), NOT setupActive.
 *   It closes by itself like setup, because no cue runs while it shows.
 * LEAF hooks (test only): LeftmarkTestHooks owns global.leftmark and its LeftmarkActions;
 *   this script adds extra functions to that object in onStart (only when it
 *   exists): showMe(): boolean, getDemoInfo(), removeAllMarks(): number, openFirstRunSetup(): boolean (the SAME path as the
 *   device start, refused while a mark exists), getSetupInfo(). A LEAF scenario cannot
 *   change MarkController.simulateDevice (read once in onAwake), so c10 reaches the
 *   device-start state with removeAllMarks() + openFirstRunSetup().
 * Must not: do timer math (CueLogic owns it), build UI, touch siblings in onAwake.
 */

import {CursorControllerProvider} from "InteractionKit.lspkg/Providers/CursorControllerProvider/CursorControllerProvider"
import {CueEngine, DEFAULT_CUE_CONFIG, SetupIdleTimer, nextWait} from "./LeftmarkCueLogic"
import type {CueConfig, CueEvent, HeadSample} from "./LeftmarkCueLogic"
import {PanelRecall, angleBetweenDeg, setupPanelSide, sub} from "./LeftmarkGeometry"
import {HeadSource, toVec3} from "./LeftmarkHeadSource"
import {LitSide} from "./LeftmarkLitSide"
import {CueRing, DemoCaption, DemoMark, STAY, StayTimer} from "./LeftmarkCueRing"
import {DEMO_HALF_CM, DEMO_ID, ShowMe, standInCentre, startCardLeft} from "./LeftmarkShowMe"
import {LeftmarkMarkController, MAX_MARKS} from "./LeftmarkMarkController"
import {LeftmarkCueView} from "./LeftmarkCueView"
import {LeftmarkAudioController} from "./LeftmarkAudioController"
import {LeftmarkSetupUI} from "./LeftmarkSetupUI"
import {PointerGuard} from "./LeftmarkPointerGuard"
import {Remember} from "./LeftmarkRemember"
import {LeftmarkTestHooks} from "./LeftmarkTestHooks"
import type {LeftmarkReadout} from "./LeftmarkTestHooks"
import {LOG_TAG} from "./LeftmarkSceneContracts"

/** A stalled frame counts as this long at most, so it cannot fire a whole cue at once. */
const MAX_FRAME_S = 0.1
/** Setup ends by itself this long after the last drop / button press while no mark is held. */
const SETUP_IDLE_TIMEOUT_S = 20
/** Centre of the start card below eye level, cm. Higher than the first-run panel: clear of the task. */
const START_CARD_DROP_CM = 3

@component
export class LeftmarkMain extends BaseScriptComponent {
  @input
  @hint("Main camera (Specs device-tracked camera). Head pose source.")
  cameraObject!: SceneObject

  @input
  markController!: LeftmarkMarkController

  @input
  cueView!: LeftmarkCueView

  @input
  audio!: LeftmarkAudioController

  @input
  setupUI!: LeftmarkSetupUI

  @input
  testHooks!: LeftmarkTestHooks

  @ui.group_start("Timer (N is a demo value, no published value)")
  @input
  @widget(new SliderWidget(5, 60, 1))
  baseNSeconds: number = 10
  @ui.group_end

  @ui.group_start("Gating")
  @input
  armRangeCm: number = 150
  @input
  stillSpeedCmS: number = 30
  @input
  stillHoldS: number = 1
  @input
  zoneLeftDeg: number = 5
  @input
  zoneRightDeg: number = 75
  @input
  @hint("Up/down limit relative to the mark bearing. 35: a level gaze from standing eye height stays inside.")
  zonePitchDeg: number = 35
  @ui.group_end

  @ui.group_start("Look rule")
  @input
  lookAngleDeg: number = 10
  @input
  lookHoldS: number = 0.25
  @ui.group_end

  @ui.group_start("Cue")
  @input
  chimeIntervalS: number = 3
  @input
  maxChimes: number = 3
  @input
  beadPeriodS: number = 2
  @input
  @hint("Visual fade on clear. Look dwell (0.25 s) + this must stay well under 0.5 s.")
  clearFadeS: number = 0.15
  @ui.group_end

  @ui.group_start("Fading")
  @input
  fadingEnabled: boolean = true
  @input
  nCapSeconds: number = 40
  @input
  unpromptedLooksToDouble: number = 3
  @ui.group_end

  @input
  logEvents: boolean = true

  @input
  @hint("First-run setup (no marks at start): panel centre distance ahead of the head, horizontal, cm")
  firstRunDistanceCm: number = 70

  @input
  @hint("First-run setup: panel centre below eye level, cm")
  firstRunDropCm: number = 9

  @input
  @hint("Lens Studio only: a card with Show me at the start")
  showStartCard: boolean = true

  @input
  @hint("After a look that a cue prompted, the ring at the foot of the mark stays for up to 3 s")
  keepRing: boolean = false

  private engine!: CueEngine
  private head!: HeadSource
  private started = false
  private ready = false
  private setupActive = false
  private pointerGuard = new PointerGuard(() => CursorControllerProvider.getInstance().getAllCursors())
  private activeMarkId: string | null = null
  private lastHead: HeadSample | null = null
  private frame = 0
  private setupIdle = new SetupIdleTimer(SETUP_IDLE_TIMEOUT_S)
  /** True between routed cueStart and cueEnd (looked is routed before cueEnd). */
  private cueOn = false
  private lastEvents: string[] = []
  /** No mark after start: open first-run setup on the first frame (real head sample). */
  private firstRunPending = false
  /** First-run setup is open and no mark has been added yet (hint shown). */
  private firstRun = false
  /** Centre of the first-run panel; it comes back to the wearer when it is left behind. */
  private firstRunCentre: vec3 = vec3.zero()
  private panelRecall = new PanelRecall()
  /** Only for a start as on glasses: the carer's wait and marks from the last session. */
  private remember: Remember | null = null
  /** During a cue: the part of the surface that the wearer has not looked at. */
  private litSide: LitSide | null = null
  /** During a cue: a small light at the foot of the mark; its ring closes as the head comes near. */
  private cueRing: CueRing | null = null
  private readonly stay = new StayTimer()
  /** The mark whose ring stays for a moment after a cued look. */
  private stayId: string | null = null
  /** Show me was pressed in the setup of this mark: its setup opens again afterwards. */
  private reopenSetupFor: string | null = null
  /** The wearer's settings at start; the demonstration uses them with a short wait. */
  private cfg: Partial<CueConfig> = {}
  private demo: ShowMe | null = null
  private demoMark: DemoMark | null = null
  private caption: DemoCaption | null = null
  /** Centre of the stand-in bar while the demonstration has no real mark. */
  private standIn: vec3 | null = null
  private startCardPending = false
  /** Where the head was when the start card opened; null = no card. */
  private startCardAt: vec3 | null = null
  private startCardIdle = new SetupIdleTimer(SETUP_IDLE_TIMEOUT_S)

  onAwake(): void {
    if (
      isNull(this.cameraObject) ||
      !this.markController ||
      !this.cueView ||
      !this.audio ||
      !this.setupUI ||
      !this.testHooks
    ) {
      print(
        LOG_TAG +
          " Main: required @input not wired (cameraObject / markController / cueView / audio / setupUI / testHooks). Check bootstrap wiring."
      )
      return
    }
    const cfg: Partial<CueConfig> = {
      baseNSeconds: this.baseNSeconds,
      nFloorSeconds: this.baseNSeconds,
      armRangeCm: this.armRangeCm,
      stillSpeedCmS: this.stillSpeedCmS,
      stillHoldS: this.stillHoldS,
      zoneLeftDeg: this.zoneLeftDeg,
      zoneRightDeg: this.zoneRightDeg,
      zonePitchDeg: this.zonePitchDeg,
      lookAngleDeg: this.lookAngleDeg,
      lookReleaseDeg: this.lookAngleDeg + (DEFAULT_CUE_CONFIG.lookReleaseDeg - DEFAULT_CUE_CONFIG.lookAngleDeg),
      lookHoldS: this.lookHoldS,
      chimeIntervalS: this.chimeIntervalS,
      maxChimes: this.maxChimes,
      beadPeriodS: this.beadPeriodS,
      clearFadeS: this.clearFadeS,
      fadingEnabled: this.fadingEnabled,
      nCapSeconds: this.nCapSeconds,
      unpromptedLooksToDouble: this.unpromptedLooksToDouble
    }
    this.cfg = cfg
    this.engine = new CueEngine(cfg)
    this.head = new HeadSource(this.cameraObject)
    this.ready = true
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    if (!this.ready) return
    this.audio.setListenerCamera(this.cameraObject)
    this.markController.isSetupOpen = () => this.setupActive
    this.markController.onMarkGrabbed.add((id: string) => this.enterSetup(id))
    this.markController.onMarkDropped.add((id: string) => this.onMarkDropped(id))
    // The mark moved onto a surface after the drop: the setup buttons follow it.
    this.markController.onMarkSettled.add((id: string) => {
      if (this.setupActive && this.activeMarkId === id && !this.markController.isDragging()) this.showSetupFor(id)
    })
    try {
      this.litSide = new LitSide(this.cueView.accentColor)
    } catch (e) {
      // The cue works without it.
      print(LOG_TAG + " no lit side: " + e)
    }
    // Each part alone: the cue works without all three, Show me works without the ring.
    try {
      this.cueRing = new CueRing(this.cueView.accentColor)
    } catch (e) {
      print(LOG_TAG + " no cue ring: " + e)
    }
    try {
      this.demoMark = new DemoMark()
    } catch (e) {
      print(LOG_TAG + " no stand-in bar: " + e)
    }
    try {
      this.caption = new DemoCaption(this.cameraObject)
    } catch (e) {
      print(LOG_TAG + " no demonstration caption: " + e)
    }
    this.setupUI.onShowMe.add(() => this.startDemo())
    this.setupUI.onAddMark.add(() => this.addMark())
    this.setupUI.onDone.add(() => this.endSetup())
    this.setupUI.onNextWait.add(() => this.nextWait())
    this.setupUI.onRemoveMark.add(() => this.removeActiveMark())
    this.testHooks.registerActions({
      addMark: () => this.addMark(),
      moveMark: (id: string, x: number, y: number, z: number) =>
        this.markController.setMarkBase(id, new vec3(x, y, z)),
      done: () => this.endSetup(),
      resetEngine: () => {
        this.stopDemo()
        this.endStay(0)
        const evs = this.engine.reset()
        for (let i = 0; i < evs.length; i++) this.route(evs[i])
      }
    })
    this.registerFirstRunHooks()
    this.engine.setTestN(this.testHooks.getTestN())
    this.showWait()
    this.head.logBasisOnce()
    // MarkController made (or skipped) the preset marks in its onAwake.
    if (this.markController.isDeviceStart()) {
      try {
        this.remember = new Remember(this.markController, () => this.setupActive || this.demo !== null, () => this.onSavedMarkFound(), () => this.openFirstRunIfEmpty())
        if (this.remember.waitS !== null) this.engine.setBaseN(this.remember.waitS)
      } catch (e) {
        // Without a memory the Lens still works: the carer sets it up at this start.
        this.remember = null
        print(LOG_TAG + " no memory: " + e)
      }
    }
    const searching = !!this.remember && this.remember.isSearching()
    this.firstRunPending = this.markController.getMarkIds().length === 0 && !searching
    this.startCardPending =
      this.showStartCard !== false && // a scene saved before this input may not hold a value
      this.demoMark !== null &&
      this.caption !== null &&
      !this.markController.isDeviceStart() &&
      this.markController.getMarkIds().length > 0
    this.showWait()
    print(LOG_TAG + " Main: started. N = " + this.engine.getEffectiveN() + " s (demo value).")
    this.started = true
  }

  private onUpdate(): void {
    if (!this.started) return
    this.frame++
    this.engine.setTestN(this.testHooks.getTestN())
    const head = this.head.sample(this.testHooks.getPoseOverride())
    this.lastHead = head
    if (this.firstRunPending) {
      this.firstRunPending = false
      this.openFirstRunSetup()
    } else if (this.firstRun && this.setupActive && this.panelRecall.update(getDeltaTime(), head.pos, head.dir, this.firstRunCentre)) {
      this.openFirstRunSetup()
    }
    // A LEAF pose or a test wait means a test runs: no card in its way.
    const testing = this.testHooks.getPoseOverride() !== null || this.testHooks.getTestN() !== null
    if (this.startCardPending) {
      this.startCardPending = false
      if (!testing && !this.setupActive && !this.demo) this.openStartCard()
    } else if (this.startCardAt) {
      const idle = this.startCardIdle.update(Math.min(getDeltaTime(), MAX_FRAME_S), false)
      if (idle || testing || startCardLeft(this.startCardAt, head.pos)) this.closeStartCard()
    }
    if (this.remember) this.remember.update(getDeltaTime())
    const marks = this.markController.getMarkSamples()
    const held = this.markController.isDragging()
    // An empty setup never closes by itself: with no mark there is nothing to grab to reopen it.
    const holdOpen = held || (marks.length === 0 && !this.hasMarksElsewhere())
    if (this.setupActive && this.setupIdle.update(getDeltaTime(), holdOpen)) this.endSetup(true)
    const buttonsOrDrag = this.setupActive || held || this.startCardAt !== null
    const paused = buttonsOrDrag || this.demo !== null
    this.pointerGuard.update(buttonsOrDrag)
    this.lastEvents = []
    // One update per head sample. Cut into pieces, a slow frame made a walking wearer look still.
    const events = this.engine.update(Math.min(getDeltaTime(), MAX_FRAME_S), head, marks, paused)
    for (let i = 0; i < events.length; i++) this.route(events[i])
    // Head-to-mark angle during an active cue ONLY (the demonstration's or the real one).
    let cueAngle: number | null = this.updateDemo(head)
    // The mark core brightens as the head turns toward it.
    const st = this.engine.getState()
    if (st.cueActive && st.armedMarkId) {
      this.markController.setCueProximity(st.armedMarkId, st.lookAngleDeg)
      cueAngle = st.lookAngleDeg
    }
    const frameS = Math.min(getDeltaTime(), MAX_FRAME_S)
    if (this.litSide) this.litSide.update(frameS)
    this.updateStay(frameS, head)
    if (this.cueRing) this.cueRing.update(frameS, cueAngle)
    if (this.demoMark) this.demoMark.update(frameS)
    this.publish()
  }

  /** fromDemo: the event of a demonstration, which may use a REAL mark id. Its tag must not count as a real cue. */
  private route(e: CueEvent, fromDemo: boolean = false): void {
    const id = e.markId
    const tag = (fromDemo ? "demo:" : "") + e.type + (id ? ":" + id : "") + (e.reason ? ":" + e.reason : "") + (e.n !== undefined ? ":" + e.n : "")
    this.lastEvents.push(tag)
    if (this.logEvents && e.type !== "beadPulse") print(LOG_TAG + " event " + tag)
    // MarkController ignores an unknown id, so DEMO_ID is safe in its cue calls.
    const centre = id === DEMO_ID ? this.standIn : id ? this.markController.getMarkCentre(id) : null
    switch (e.type) {
      case "cueStart":
        this.cueOn = true
        this.endStay(0)
        if (id) {
          this.markController.setCueGlow(id, true, 0)
          this.markController.playRipple(id)
          const base = this.cueBase(id)
          // No table belongs to the stand-in, so no guiding light there.
          if (this.litSide && this.lastHead && base && id !== DEMO_ID) this.litSide.show(this.lastHead, base)
          const stands = id === DEMO_ID || this.markController.isUpright(id)
          if (this.cueRing && this.lastHead && base && stands) this.cueRing.show(base, this.lastHead.right)
          if (id === DEMO_ID && this.demoMark) this.demoMark.setGlow(true)
        }
        break
      case "chime":
        if (centre) this.audio.playChimeAt(centre)
        break
      case "beadPulse":
        if (centre) this.cueView.pulseToward(centre)
        break
      case "looked":
        // Acknowledge only a look that a cue prompted; finishes inside the clear fade.
        if (id && e.prompted && this.cueOn) this.markController.playAckPulse(id, this.clearFadeS)
        break
      case "cueEnd":
        this.cueOn = false
        if (id) {
          this.markController.setCueProximity(id, null)
          this.markController.setCueGlow(id, false, this.clearFadeS)
        }
        this.cueView.stop(this.clearFadeS)
        if (this.litSide) this.litSide.hide(this.clearFadeS)
        if (this.keepRing === true && e.reason === "look" && !fromDemo && id && this.cueRing && this.cueRing.isVisible()) {
          this.stayId = id
          this.stay.start()
        } else if (this.cueRing) this.cueRing.hide(this.clearFadeS)
        // Like a real mark: the cue goes, the mark stays. stopDemo() hides the stand-in.
        if (id === DEMO_ID && this.demoMark) this.demoMark.setGlow(false, this.clearFadeS)
        this.audio.stopChime()
        break
      case "nChanged":
        this.showWait()
        break
      default:
        break
    }
  }

  /** keepRing: the ring goes after 3 s, when the head leaves, or at once when setup or a demonstration opens or the mark goes. */
  private updateStay(dt: number, head: HeadSample): void {
    const id = this.stayId
    if (!id) return
    const c = this.markController.getMarkCentre(id)
    if (!c || this.setupActive || this.demo || this.keepRing !== true) this.endStay(this.clearFadeS)
    else if (this.stay.update(dt, angleBetweenDeg(head.dir, sub(c, head.pos)))) this.endStay(STAY.fadeS)
  }

  private endStay(fadeS: number): void {
    if (!this.stayId) return
    this.stayId = null
    this.stay.stop()
    if (this.cueRing) this.cueRing.hide(fadeS)
  }

  /** Foot of the mark that a cue belongs to (the stand-in bar has its own). */
  private cueBase(id: string): vec3 | null {
    if (id !== DEMO_ID) return this.markController.getMarkBase(id)
    return this.standIn ? new vec3(this.standIn.x, this.standIn.y - DEMO_HALF_CM, this.standIn.z) : null
  }

  // ---- Show me: the labelled demonstration, and the start card of the preview. ----
  private openStartCard(): void {
    this.startCardAt = this.headWorldPos()
    this.startCardIdle.touch()
    this.setupUI.showStart(this.panelCentreAhead(START_CARD_DROP_CM), this.startCardAt)
    print(LOG_TAG + " start card opened (Lens Studio only)")
  }

  private closeStartCard(): void {
    if (!this.startCardAt) return
    this.startCardAt = null
    this.setupUI.hideSetup()
  }

  /** Show me button or LEAF showMe(). False when it runs already or could not be built. */
  private startDemo(): boolean {
    if (this.demo || !this.lastHead || !this.demoMark || !this.caption) {
      const why = this.demo ? "it runs already" : !this.lastHead ? "no head pose yet" : "its parts could not be built"
      print(LOG_TAG + " Show me refused: " + why)
      return false
    }
    this.audio.playClick()
    const id = this.startCardAt || this.firstRun || !this.activeMarkId ? DEMO_ID : this.activeMarkId
    this.closeStartCard()
    if (this.setupActive && this.markController.getMarkIds().length > 0) {
      const id0 = this.activeMarkId
      this.endSetup(true, "by Show me")
      this.reopenSetupFor = id0
    } else if (this.setupActive) {
      // First-run panel: finishDemo() brings it back.
      this.setupIdle.stop()
      this.setupUI.hideSetup()
      this.setupActive = false
      this.firstRun = false
    }
    this.standIn = id === DEMO_ID ? toVec3(standInCentre(this.lastHead)) : null
    if (this.standIn) this.demoMark.show(this.standIn)
    this.demo = new ShowMe(this.cfg, id)
    print(LOG_TAG + " DEMONSTRATION started, short wait, target " + id)
    return true
  }

  /** Returns the head-to-target angle while the demonstration's cue is on, otherwise null. */
  private updateDemo(head: HeadSample): number | null {
    const d = this.demo
    if (!d) return null
    const id = d.getTargetId()
    const pos = id === DEMO_ID ? this.standIn : this.markController.getMarkCentre(id)
    if (!pos) {
      this.finishDemo()
      return null
    }
    const s = d.update(Math.min(getDeltaTime(), MAX_FRAME_S), head, pos)
    for (let i = 0; i < s.events.length; i++) this.route(s.events[i], true)
    if (this.caption) this.caption.setText(s.text)
    if (s.lookAngleDeg !== null) this.markController.setCueProximity(id, s.lookAngleDeg)
    if (s.done) this.finishDemo()
    return s.lookAngleDeg
  }

  private stopDemo(): void {
    const d = this.demo
    if (!d) return
    this.demo = null
    this.reopenSetupFor = null
    const evs = d.stop()
    for (let i = 0; i < evs.length; i++) this.route(evs[i], true)
    if (this.caption) this.caption.setText("")
    if (this.demoMark) this.demoMark.hide(this.clearFadeS)
    print(LOG_TAG + " DEMONSTRATION ended")
  }

  private finishDemo(): void {
    const back = this.reopenSetupFor
    this.stopDemo()
    if (back && this.markController.getMarkBase(back)) this.enterSetup(back)
    else if (this.markController.getMarkIds().length === 0 && !this.hasMarksElsewhere()) this.openFirstRunSetup()
  }

  // ---- Setup mode (carer): grab a mark, Add mark, Done. ------------------
  private headWorldPos(): vec3 {
    return this.lastHead ? toVec3(this.lastHead.pos) : this.head.getWorldPosition()
  }

  private showSetupFor(id: string): void {
    const base = this.markController.getMarkBase(id)
    if (!base) return
    this.activeMarkId = id
    const side = this.lastHead ? setupPanelSide(this.lastHead.pos, this.lastHead.right, base) : 1
    if (this.setupUI.isSetupVisible()) this.setupUI.moveTo(base, this.headWorldPos(), side)
    else this.setupUI.showSetup(base, this.headWorldPos(), side)
    this.setupUI.setRemoveEnabled(true)
    this.setupUI.setAddEnabled(this.markController.getMarkIds().length < MAX_MARKS)
    this.showWait()
  }

  /** The button shows the carer's wait, not the longer wait that fading may have reached. */
  private showWait(): void {
    const testN = this.testHooks.getTestN()
    this.setupUI.setNLabel(testN !== null ? this.engine.getEffectiveN() : this.engine.getState().baseN, testN !== null)
  }

  /** Wait button: one wait for the wearer (not one per mark). */
  private nextWait(): void {
    this.audio.playClick()
    this.setupIdle.touch()
    const n = nextWait(this.engine.getState().baseN)
    const evs = this.engine.setBaseN(n)
    for (let i = 0; i < evs.length; i++) this.route(evs[i])
    if (this.remember) this.remember.saveWait(n)
    print(LOG_TAG + " wait set by the carer: " + n + " s")
  }

  private enterSetup(id: string): void {
    this.stopDemo()
    this.closeStartCard()
    this.setupActive = true
    this.setupIdle.touch()
    this.showSetupFor(id)
  }

  private onMarkDropped(id: string): void {
    this.audio.playPlaced()
    if (this.setupActive) {
      this.setupIdle.touch()
      this.showSetupFor(id)
    }
  }

  private addMark(): string {
    const h = this.lastHead
    const pos = h ? toVec3(h.pos) : this.head.getWorldPosition()
    const dir = h ? toVec3(h.dir) : this.head.getLookDirection()
    const id = this.markController.addMarkInFront(pos, dir)
    if (!id) {
      // No sound: a click would say that something happened.
      print(LOG_TAG + " Add mark: limit of 4 marks reached, nothing added")
      return ""
    }
    this.stopDemo()
    this.closeStartCard()
    this.audio.playClick()
    this.audio.playPlaced()
    if (this.firstRun) {
      // First mark placed: the hint goes; from here the normal setup flow runs.
      this.firstRun = false
      this.setupUI.setHintVisible(false)
      print(LOG_TAG + " first-run setup: first mark " + id + " added, hint hidden, normal setup flow")
    }
    this.setupActive = true
    this.setupIdle.touch()
    this.showSetupFor(id)
    return id
  }

  /**
   * Remove button: the mark that is being set up goes away. The panel stays where it is, so a
   * slip of the hand is seen at once; Add mark brings a new one. No mark left: first-run setup.
   */
  private removeActiveMark(): void {
    const id = this.activeMarkId
    if (!id || !this.markController.removeMark(id)) return
    this.audio.playClick()
    this.setupIdle.touch()
    this.activeMarkId = null
    this.setupUI.setRemoveEnabled(false)
    this.setupUI.setAddEnabled(true)
    print(LOG_TAG + " mark " + id + " removed by the carer, marks left: " + this.markController.getMarkIds().length)
    if (this.markController.getMarkIds().length === 0) {
      if (this.remember) this.remember.saveMarksSoon()
      this.openFirstRunSetup()
    }
  }

  /** Saved marks that stand in another room: an empty setup panel may close here. */
  private hasMarksElsewhere(): boolean {
    return !!this.remember && this.remember.hasMarksElsewhere()
  }

  private onSavedMarkFound(): void {
    if (this.firstRun) this.endSetup(true)
  }

  private openFirstRunIfEmpty(): void {
    this.firstRunPending = this.markController.getMarkIds().length === 0
  }

  /** Done button, LEAF done(), the idle timeout or Show me (auto = true, no click sound). Same path. */
  private endSetup(auto: boolean = false, why: string = "by itself after " + SETUP_IDLE_TIMEOUT_S + " s idle"): void {
    if (this.startCardAt) {
      // Done on the start card: no setup was open.
      if (!auto) this.audio.playClick()
      this.closeStartCard()
      return
    }
    if (this.markController.getMarkIds().length === 0 && !this.hasMarksElsewhere()) {
      // With no mark no cue can run and nothing exists to grab to reopen setup, so setup
      // stays open with the hint (closing it would leave an empty Lens until a restart).
      if (!auto) this.audio.playClick()
      if (!this.setupActive || !this.firstRun) this.openFirstRunSetup()
      this.setupIdle.touch()
      print(LOG_TAG + " setup kept open: no marks yet; Add mark places the first one")
      return
    }
    if (!auto) this.audio.playClick()
    else print(LOG_TAG + " setup ended " + why)
    this.firstRun = false
    if (this.remember) this.remember.saveMarksSoon()
    this.setupIdle.stop()
    this.setupUI.hideSetup()
    this.setupActive = false
    this.activeMarkId = null
  }

  /** Panel centre ahead of the head (horizontal look direction) and a little below eye level. */
  private panelCentreAhead(dropCm: number = finiteOr(this.firstRunDropCm, 9)): vec3 {
    const headPos = this.headWorldPos()
    const look = this.lastHead ? toVec3(this.lastHead.dir) : this.head.getLookDirection()
    let fx = look.x
    let fz = look.z
    const len = Math.sqrt(fx * fx + fz * fz)
    if (len < 1e-4) {
      fx = 0
      fz = -1
    } else {
      fx /= len
      fz /= len
    }
    const ahead = positiveOr(this.firstRunDistanceCm, 70)
    return new vec3(headPos.x + fx * ahead, headPos.y - dropCm, headPos.z + fz * ahead)
  }

  /**
   * First-run setup: opens setup with no mark (device start). The SAME path serves the
   * start (first frame) and the LEAF hook. Refused (false, one log line) while a mark exists.
   */
  private openFirstRunSetup(): boolean {
    if (this.markController.getMarkIds().length > 0) {
      print(LOG_TAG + " first-run setup not opened: marks exist")
      return false
    }
    this.stopDemo()
    this.closeStartCard()
    const centre = this.panelCentreAhead()
    this.firstRunCentre = centre
    this.panelRecall.reset()
    this.setupActive = true
    this.firstRun = true
    this.activeMarkId = null
    this.setupIdle.touch()
    this.setupUI.showFirstRun(centre, this.headWorldPos())
    this.showWait()
    print(LOG_TAG + " first-run setup: no marks, setup opened " + positiveOr(this.firstRunDistanceCm, 70) + " cm ahead, " + finiteOr(this.firstRunDropCm, 9) + " cm below eye level")
    return true
  }

  /** Adds the first-run LEAF hooks to global.leftmark (owned by LeftmarkTestHooks), when it exists. */
  private registerFirstRunHooks(): void {
    const g = (global as any).leftmark
    if (!g) return
    g.showMe = (): boolean => this.startDemo()
    g.getDemoInfo = () => ({
      phase: this.demo ? this.demo.getPhase() : null,
      startCard: this.startCardAt !== null,
      ringVisible: !!this.cueRing && this.cueRing.isVisible(),
      ringStays: this.stayId !== null,
      ringFraction: this.cueRing ? this.cueRing.fraction() : 0,
      standInVisible: !!this.demoMark && this.demoMark.isVisible(),
      caption: this.caption ? this.caption.getText() : ""
    })
    g.setKeepRing = (on: boolean): void => {
      this.keepRing = on === true
    }
    g.removeAllMarks = (): number => {
      this.stopDemo()
      this.endStay(0)
      const n = this.markController.removeAllMarks()
      this.activeMarkId = null
      const evs = this.engine.reset()
      for (let i = 0; i < evs.length; i++) this.route(evs[i])
      return n
    }
    g.openFirstRunSetup = (): boolean => this.openFirstRunSetup()
    g.getSetupInfo = () => ({
      visible: this.setupUI.isSetupVisible(),
      hintVisible: this.setupUI.isHintVisible(),
      hintText: this.setupUI.getHintText(),
      waitText: this.setupUI.getWaitText(),
      baseN: this.engine.getState().baseN,
      firstRun: this.firstRun,
      markCount: this.markController.getMarkIds().length
    })
  }

  private publish(): void {
    const s = this.engine.getState()
    const marks = this.markController.getMarkSamples()
    const readout: LeftmarkReadout = {
      armedMarkId: s.armedMarkId,
      secondsSinceLook: s.secondsSinceLook,
      secondsSinceLastLook: s.secondsSinceLook,
      cueActive: s.cueActive,
      currentN: s.currentN,
      fadedN: s.fadedN,
      testNActive: s.testN !== null,
      chimesPlayed: s.chimesPlayed,
      chimeCount: s.chimesPlayed,
      totalChimes: s.totalChimes,
      lookStreak: s.lookStreak,
      timerRunning: s.timerRunning,
      reasonPaused: s.reasonPaused,
      gateState: s.timerRunning ? "running" : s.reasonPaused || "paused",
      lookingAtMark: s.lookingAtMark,
      setupActive: this.setupActive,
      beadVisible: this.cueView.isBeadVisible(),
      litSideCm: this.litSide ? this.litSide.lengthCm() : 0,
      marks: marks.map((m) => ({
        id: m.id,
        x: m.pos.x,
        y: m.pos.y,
        z: m.pos.z,
        upright: this.markController.isUpright(m.id)
      })),
      frame: this.frame,
      lastEvents: this.lastEvents.slice()
    }
    this.testHooks.publish(readout)
  }
}

function positiveOr(v: number, fallback: number): number {
  return typeof v === "number" && isFinite(v) && v > 0 ? v : fallback
}

function finiteOr(v: number, fallback: number): number {
  return typeof v === "number" && isFinite(v) ? v : fallback
}
