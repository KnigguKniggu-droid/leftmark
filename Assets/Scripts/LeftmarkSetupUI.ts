// LeftmarkSetupUI.ts - carer setup controls: Show me (the labelled demonstration), Add mark,
// Done, Wait ("Wait 10 s"; each pinch asks for the next wait), Remove (the mark being set up;
// not beside Done on purpose).
// Passive view: no domain state. LeftmarkMain drives it through the public API below and
// listens to onShowMe / onAddMark / onDone / onNextWait / onRemoveMark.
//
// Placement convention (ui_api): `anchorWorldPos` is the ACTIVE MARK's world position
// (its base). This module applies the offset itself: wearer-right `refRightCm`,
// `refTowardCm` toward `faceTowardWorldPos` (the wearer's head), both scaled by
// k = clamp(head-to-mark distance, 40..200 cm) / 100 (the panel scale is k too), and up
// `panelUpCm` (NOT scaled: a little above the middle of the mark) plus the extra height of a
// column taller than four buttons, so that the lowest button keeps its place,
// and turns (yaw and pitch, no roll) so the content faces the head.
//
// Structure: the script's own SceneObject (authored root "LeftmarkSetupUI") must stay
// ENABLED. All visible content lives under one child "SetupContent", which hideSetup()
// and showSetup() toggle (UIKit rule 7). UIKit Buttons are created at runtime on child
// hosts of that content node (UIKit widgets are runtime-created by design).
//
// First-run setup (no marks yet, e.g. a start on glasses): showFirstRun(panelCentre, head)
// places the panel centre at a given point (no mark offsets), with the same distance scale
// and the same facing, and shows one hint line above the buttons: FIRST_RUN_HINT. The hint
// is the first item of the column; it is disabled (and left out of the layout) at all other
// times. Wait and Remove are the reverse: off while the hint is on. The hint
// turns off with setHintVisible(false) (LeftmarkMain, after the first mark) and with
// hideSetup().
//
// Start card (Lens Studio preview): showStart(panelCentre, head) is the same panel with the
// line START_HINT and only Show me and Done. It is not setup: LeftmarkMain owns that flag.

import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {ElementContent, TextAlignment} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {FlexLayout} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout"
import {FlexItem} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem"
import {FlexDirection, FlexJustify, FlexAlign} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes"
import {RoundedRectangleVisual} from "UIKit.lspkg/Scripts/Visuals/RoundedRectangle/RoundedRectangleVisual"
import {GradientParameters} from "UIKit.lspkg/Scripts/Visuals/RoundedRectangle/RoundedRectangleTypes"
import {CanvasController} from "UIKit.lspkg/Scripts/Utility/CanvasController"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"

/** First-run hint text (plain words; shown only while no mark exists). */
export const FIRST_RUN_HINT = "Look at the left edge of the task, then Add mark."
/** Start card text (preview only). */
export const START_HINT = "Leftmark: a cue to look left. Press Show me."

/** Which rows the panel shows: all five buttons; hint, Show me, Add mark, Done; hint, Show me, Done. */
type PanelMode = "normal" | "firstRun" | "start"
/** panelUpCm was set for a column of this many buttons. */
const BASE_ROWS = 4

@component
export class LeftmarkSetupUI extends BaseScriptComponent {
  @ui.label("Targets (cm). Minimums are enforced: 8 x 6.5 cm, centres 8.5 cm apart. The panel scale follows the distance.")
  @input
  @hint("Button width in cm (min 8)")
  buttonWidthCm: number = 16

  @input
  @hint("Button height in cm (min 6.5)")
  buttonHeightCm: number = 6.5

  @ui.label("Placement relative to the active mark, defined at the reference distance (cm). Offsets and scale grow in proportion to the head-to-mark distance, so the panel keeps the same visual angle.")
  @input
  @hint("Head-to-mark distance at which the offsets below apply (scale = distance / this)")
  refDistanceCm: number = 100

  @input
  @hint("Offset to the wearer's right of the mark, at the reference distance. Panel centre; far edge = this + half the button width")
  refRightCm: number = 14

  @input
  @hint("Height of the panel centre above the mark base. NOT scaled with distance. 24.5 keeps the lowest button above the table top")
  panelUpCm: number = 24.5

  @input
  @hint("Offset from the mark toward the wearer, at the reference distance")
  refTowardCm: number = 4

  @input
  @hint("Distance is clamped to this range before scaling (cm)")
  minDistanceCm: number = 40

  @input
  @hint("Distance is clamped to this range before scaling (cm)")
  maxDistanceCm: number = 200

  @input
  @hint("The one cool accent: button outline on hover and press")
  @widget(new ColorWidget())
  accentColor: vec4 = new vec4(0.2, 0.9, 1.0, 1)

  // Fixed look constants (not builder-facing).
  private readonly textColor: vec4 = new vec4(0.92, 0.95, 0.98, 1)
  private readonly idleBorderColor: vec4 = new vec4(0.62, 0.7, 0.74, 1)
  private readonly buttonTextSize: number = 62
  private readonly buttonIconCm: number = 2
  /** Largest tilt toward the head (rad, 45 degrees). */
  private readonly maxPitchRad: number = Math.PI / 4
  private readonly hintTextSize: number = 48
  /** Button fill: dark slate, but not black (black is transparent on an additive display). */
  private readonly buttonFillColor: vec4 = new vec4(0.1, 0.16, 0.19, 1)
  /** Room for the hint at its text size: up to three wrapped lines. */
  private readonly hintHeightCm: number = 6.5
  /** 2 cm between 6.5 cm buttons = 1.15 degrees at any distance (Snap asks for 1 degree). */
  private readonly minCentreSpacingCm: number = 8.5

  // ---- Public events (ui_api) ----
  private readonly addMarkEvent: Event<void> = new Event<void>()
  private readonly doneEvent: Event<void> = new Event<void>()
  public readonly onAddMark: PublicApi<void> = this.addMarkEvent.publicApi()
  public readonly onDone: PublicApi<void> = this.doneEvent.publicApi()
  private readonly nextWaitEvent: Event<void> = new Event<void>()
  public readonly onNextWait: PublicApi<void> = this.nextWaitEvent.publicApi()
  private readonly removeMarkEvent: Event<void> = new Event<void>()
  public readonly onRemoveMark: PublicApi<void> = this.removeMarkEvent.publicApi()
  private readonly showMeEvent: Event<void> = new Event<void>()
  public readonly onShowMe: PublicApi<void> = this.showMeEvent.publicApi()

  // ---- State ----
  private built: boolean = false
  private visible: boolean = false
  private contentRoot: SceneObject | null = null
  private showMeButton: Button | null = null
  private addButton: Button | null = null
  private doneButton: Button | null = null
  private waitButton: Button | null = null
  private waitContent: ElementContent | null = null
  private removeButton: Button | null = null
  private hintObject: SceneObject | null = null
  private hintContent: ElementContent | null = null
  private mode: PanelMode = "normal"
  private column: FlexLayout | null = null
  private canvas: CanvasController | null = null
  /** Column size in the present mode (cm, before the distance scale). */
  private panelWidthCm: number = 16
  private columnHeightCm: number = 40.5
  private buttonRowCm: number = 6.5
  private columnGapCm: number = 2
  private nSeconds: number = 10
  private nIsTest: boolean = false

  onAwake(): void {
    this.build()
    this.applyVisibility()
  }

  // ===================== Public API (ui_api, exact signatures) =====================

  /** side: 1 = panel on the wearer's right of the mark, -1 = on the left (setupPanelSide). */
  public showSetup(anchorWorldPos: vec3, faceTowardWorldPos: vec3, side: number = 1): void {
    if (!this.sceneObject.enabled) {
      print("LeftmarkSetupUI: root was disabled; enabling it (author the root enabled).")
      this.sceneObject.enabled = true
    }
    this.build()
    this.place(anchorWorldPos, faceTowardWorldPos, side)
    this.visible = true
    this.applyVisibility()
  }

  public moveTo(anchorWorldPos: vec3, faceTowardWorldPos: vec3, side: number = 1): void {
    this.place(anchorWorldPos, faceTowardWorldPos, side)
  }

  public hideSetup(): void {
    this.visible = false
    this.setHintVisible(false)
    this.applyVisibility()
  }

  public isSetupVisible(): boolean {
    return this.visible
  }

  /** The wait on the button: the carer's value, or the labelled test value. */
  public setNLabel(nSeconds: number, isTestSetting: boolean): void {
    this.nSeconds = nSeconds
    this.nIsTest = isTestSetting
    this.applyWaitText()
  }

  // ===================== Added API (extension, not in ui_api) =====================

  /** Current text of the Wait button, for tests/logs. */
  public getWaitText(): string {
    return this.formatWait()
  }

  /**
   * First-run setup: panel CENTRE at panelCentreWorldPos (no mark offsets), scaled by the
   * head distance like the normal panel, facing the head, hint line on.
   */
  public showFirstRun(panelCentreWorldPos: vec3, faceTowardWorldPos: vec3): void {
    this.showCentred("firstRun", panelCentreWorldPos, faceTowardWorldPos)
  }

  /** Start card: placed like the first-run panel, with START_HINT, Show me and Done. */
  public showStart(panelCentreWorldPos: vec3, faceTowardWorldPos: vec3): void {
    this.showCentred("start", panelCentreWorldPos, faceTowardWorldPos)
  }

  private showCentred(mode: PanelMode, panelCentreWorldPos: vec3, faceTowardWorldPos: vec3): void {
    if (!this.sceneObject.enabled) {
      print("LeftmarkSetupUI: root was disabled; enabling it (author the root enabled).")
      this.sceneObject.enabled = true
    }
    this.build()
    this.setMode(mode)
    this.placeCentre(panelCentreWorldPos, faceTowardWorldPos)
    this.visible = true
    this.applyVisibility()
  }

  /** Add mark is greyed out while the most marks exist. */
  public setAddEnabled(on: boolean): void {
    if (this.addButton) this.addButton.inactive = !on
  }

  /** Remove works only while a mark is being set up. */
  public setRemoveEnabled(on: boolean): void {
    if (this.removeButton) this.removeButton.inactive = !on
  }

  /** Shows or hides the first-run hint line; the column grows or shrinks to fit. */
  public setHintVisible(on: boolean): void {
    this.setMode(on ? "firstRun" : "normal")
  }

  private setMode(mode: PanelMode): void {
    if (mode === this.mode) return
    this.mode = mode
    if (this.hintObject && !isNull(this.hintObject)) {
      this.hintObject.enabled = mode !== "normal"
      if (this.hintContent && mode !== "normal") this.hintContent.text = this.hintTextFor(mode)
    }
    this.applyHintToButtons()
    this.applyColumnSize()
  }

  private hintTextFor(mode: PanelMode): string {
    return mode === "start" ? START_HINT : FIRST_RUN_HINT
  }

  /** True while the panel is shown with the first-run hint. */
  public isHintVisible(): boolean {
    return this.visible && this.mode === "firstRun" && !!this.hintObject && this.hintObject.enabled
  }

  /** The first-run hint text, for tests/logs. */
  public getHintText(): string {
    return FIRST_RUN_HINT
  }

  // ===================== Internals =====================

  private num(value: number, fallback: number): number {
    return value !== undefined && value !== null && value > 0 ? value : fallback
  }

  private build(): void {
    if (this.built) {
      return
    }
    this.built = true

    const bw = Math.max(8, this.num(this.buttonWidthCm, 16))
    const bh = Math.max(6.5, this.num(this.buttonHeightCm, 6.5))
    // Button centres at least minCentreSpacingCm apart (gap = spacing - height).
    const gap = Math.max(2, this.minCentreSpacingCm - bh)

    const content = createChildSceneObjectWithParentLayer("SetupContent", this.sceneObject)
    this.contentRoot = content
    this.panelWidthCm = bw
    this.buttonRowCm = bh
    this.columnGapCm = gap
    this.columnHeightCm = this.heightFor(this.mode)

    // Canvas on the screen root (rule 2). There is no backing surface, so no stacked
    // coplanar layer needs an extra +Z offset; each Button manages its own content depth.
    this.canvas = new CanvasController(content)
    this.canvas.ensure(new vec2(bw, this.columnHeightCm))

    const col = content.createComponent(FlexLayout.getTypeName()) as FlexLayout
    col.direction = FlexDirection.Column
    col.width = bw
    col.height = this.columnHeightCm
    col.justifyContent = FlexJustify.Start
    col.alignItems = FlexAlign.Center
    col.rowGap = gap
    this.column = col

    // Hint line: FIRST child, so it sits above Show me when on. Built enabled (so its
    // ElementContent initialises), then disabled BEFORE the column discovers
    // its children: a disabled child is left out of the layout.
    const hint = createChildSceneObjectWithParentLayer("FirstRunHint", content)
    const hintItem = hint.createComponent(FlexItem.getTypeName()) as FlexItem
    hintItem.flexShrink = 0
    const hintContent = addContentToElement(hint, {
      text: this.hintTextFor(this.mode),
      textAlignment: TextAlignment.Center,
      textSize: this.hintTextSize,
      sizeOverride: new vec2(bw, this.hintHeightCm)
    })
    hintContent.useTextColorOverride = true
    hintContent.textColorOverride = this.textColor
    this.hintObject = hint
    this.hintContent = hintContent
    hint.enabled = this.mode !== "normal"

    this.showMeButton = this.createButton(content, "ShowMeButton", "Show me", null, bw, bh, () =>
      this.showMeEvent.invoke()
    )

    // Icons are loaded inside a lifecycle call, never at module top level.
    const addIcon = this.loadIcon("add_circle")
    const checkIcon = this.loadIcon("check")

    this.addButton = this.createButton(content, "AddMarkButton", "Add mark", addIcon, bw, bh, () =>
      this.addMarkEvent.invoke()
    )
    this.doneButton = this.createButton(content, "DoneButton", "Done", checkIcon, bw, bh, () =>
      this.doneEvent.invoke()
    )

    this.waitButton = this.createButton(content, "WaitButton", this.formatWait(), this.loadIcon("timer"), bw, bh, () =>
      this.nextWaitEvent.invoke()
    )
    this.waitContent = this.waitButton.getSceneObject().getComponent(ElementContent.getTypeName()) as ElementContent
    this.removeButton = this.createButton(content, "RemoveButton", "Remove", this.loadIcon("remove"), bw, bh, () =>
      this.removeMarkEvent.invoke()
    )
    this.applyHintToButtons()

    this.applyColumnSize()
  }

  /** Wait and Remove need a mark: normal panel only. The start card has no Add mark. Show me and Done always stay. */
  private applyHintToButtons(): void {
    if (this.waitButton) this.waitButton.getSceneObject().enabled = this.mode === "normal"
    if (this.removeButton) this.removeButton.getSceneObject().enabled = this.mode === "normal"
    if (this.addButton) this.addButton.getSceneObject().enabled = this.mode !== "start"
  }

  /** 5 rows (normal), hint + 3 rows (first run), hint + 2 rows (start card): 40.5, 32 and 23.5 cm. */
  private heightFor(mode: PanelMode): number {
    const rows = mode === "normal" ? 5 : mode === "firstRun" ? 3 : 2
    const hint = mode === "normal" ? 0 : this.columnGapCm + this.hintHeightCm
    return rows * this.buttonRowCm + (rows - 1) * this.columnGapCm + hint
  }

  /** Column height (and canvas) for the present mode. The column is centred on the panel position. */
  private applyColumnSize(): void {
    if (!this.column) return
    const h = this.heightFor(this.mode)
    this.columnHeightCm = h
    this.column.height = h
    if (this.canvas) this.canvas.setSize(new vec2(this.panelWidthCm, h))
    this.column.refreshChildren()
  }

  private loadIcon(name: string): Texture | null {
    try {
      if (name === "add_circle") {
        return requireAsset("../Icons/add_circle.png") as Texture
      }
      if (name === "timer") {
        return requireAsset("../Icons/timer.png") as Texture
      }
      if (name === "remove") {
        return requireAsset("../Icons/do_not_disturb_on.png") as Texture
      }
      return requireAsset("../Icons/check.png") as Texture
    } catch (e) {
      print("LeftmarkSetupUI: icon '" + name + "' not found; using text only. " + e)
      return null
    }
  }

  private createButton(
    parent: SceneObject,
    name: string,
    label: string,
    icon: Texture | null,
    w: number,
    h: number,
    onTrigger: () => void
  ): Button {
    const obj = createChildSceneObjectWithParentLayer(name, parent)
    const item = obj.createComponent(FlexItem.getTypeName()) as FlexItem
    item.flexShrink = 0
    const button = obj.createComponent(Button.getTypeName()) as Button
    // Secondary = outline; applyLook() adds the slate fill and the cyan outline states.
    button.setVariant({theme: "System3", shape: "Capsule", style: "Secondary"})
    button.size = new vec3(w, h, 1)
    button.initialize()
    this.applyLook(button)
    const content = icon
      ? addContentToElement(obj, {text: label, leadingIcon: icon, textSize: this.buttonTextSize})
      : addContentToElement(obj, {text: label, textSize: this.buttonTextSize})
    content.leadingIconSize = this.buttonIconCm
    content.useTextColorOverride = true
    content.textColorOverride = this.textColor
    button.onTriggerUp.add(() => {
      if (!this.visible) {
        return
      }
      onTrigger()
    })
    return button
  }

  /** Slate fill behind the label, and neutral idle + cyan hover/press outlines instead of the theme's purple-blue-teal. */
  private applyLook(button: Button): void {
    const visual = button.visual
    if (!(visual instanceof RoundedRectangleVisual)) {
      print("LeftmarkSetupUI: button visual is not a RoundedRectangleVisual; colours not overridden.")
      return
    }
    const a = this.accentColor ? this.accentColor : new vec4(0.2, 0.9, 1.0, 1)
    const pressed = new vec4(Math.min(1, a.x + 0.4), Math.min(1, a.y + 0.1), 1, 1)
    const fill = this.flatGradient(this.buttonFillColor)
    visual.defaultBaseType = "Gradient"
    visual.hoveredBaseType = "Gradient"
    visual.triggeredBaseType = "Gradient"
    visual.defaultGradient = fill
    visual.hoveredGradient = fill
    visual.triggeredGradient = fill
    visual.borderDefaultGradient = this.flatGradient(this.idleBorderColor)
    visual.borderHoveredGradient = this.flatGradient(a)
    visual.borderTriggeredGradient = this.flatGradient(pressed)
    visual.borderInactiveGradient = this.flatGradient(new vec4(0.35, 0.38, 0.4, 1))
  }

  private flatGradient(c: vec4): GradientParameters {
    return {
      type: "Linear",
      start: new vec2(-1, 0.2),
      end: new vec2(1, -0.2),
      stop0: {enabled: true, color: c, percent: 0},
      stop1: {enabled: true, color: c, percent: 0.5},
      stop2: {enabled: true, color: c, percent: 1}
    }
  }

  private formatWait(): string {
    const n = Math.round(this.nSeconds * 10) / 10
    return (this.nIsTest ? "TEST " : "Wait ") + n + " s"
  }

  private applyWaitText(): void {
    if (this.waitContent) {
      this.waitContent.text = this.formatWait()
    }
  }

  private applyVisibility(): void {
    if (this.contentRoot) {
      this.contentRoot.enabled = this.visible
    }
  }

  private place(markWorldPos: vec3, faceTowardWorldPos: vec3, side: number): void {
    // Horizontal direction from the mark toward the wearer.
    let toWearer = new vec3(faceTowardWorldPos.x - markWorldPos.x, 0, faceTowardWorldPos.z - markWorldPos.z)
    if (toWearer.length < 0.001) {
      toWearer = new vec3(0, 0, 1)
    }
    toWearer = toWearer.normalize()
    // Wearer looks along -toWearer; wearer-right = lookDir x up.
    const lookDir = toWearer.uniformScale(-1)
    const right = lookDir.cross(vec3.up())

    // Distance-scaled placement. k = clamp(|head - mark|, min, max) / refDistance.
    // Scale, right and toward are multiplied by k, so the panel width and its sideways
    // angle from the head-to-mark line are the same at any distance. The up offset is
    // fixed (the mark is a fixed-size object): the panel centre stands high enough that the
    // lowest button clears the table. A fifth row grows upward only (the second term).
    // Half height of five rows: atan(20.25 k / d) = 11.4 deg.
    const k = this.scaleFor(faceTowardWorldPos.sub(markWorldPos).length)
    const baseColumnCm = BASE_ROWS * this.buttonRowCm + (BASE_ROWS - 1) * this.columnGapCm

    const pos = markWorldPos
      .add(right.uniformScale(this.num(this.refRightCm, 14) * k * side))
      .add(vec3.up().uniformScale(this.num(this.panelUpCm, 24.5) + ((this.columnHeightCm - baseColumnCm) / 2) * k))
      .add(toWearer.uniformScale(this.num(this.refTowardCm, 4) * k))

    this.applyPose(pos, faceTowardWorldPos, toWearer, k)
  }

  /** First-run placement: the panel centre IS the given point; scale k from the head distance. */
  private placeCentre(centreWorldPos: vec3, faceTowardWorldPos: vec3): void {
    let toWearer = new vec3(faceTowardWorldPos.x - centreWorldPos.x, 0, faceTowardWorldPos.z - centreWorldPos.z)
    if (toWearer.length < 0.001) {
      toWearer = new vec3(0, 0, 1)
    }
    toWearer = toWearer.normalize()
    const k = this.scaleFor(faceTowardWorldPos.sub(centreWorldPos).length)
    this.applyPose(centreWorldPos, faceTowardWorldPos, toWearer, k)
  }

  /** k = clamp(distance, minDistanceCm..maxDistanceCm) / refDistanceCm. */
  private scaleFor(distCm: number): number {
    const refD = this.num(this.refDistanceCm, 100)
    const dMin = this.num(this.minDistanceCm, 40)
    const dMax = Math.max(dMin, this.num(this.maxDistanceCm, 200))
    return Math.min(dMax, Math.max(dMin, distCm)) / refD
  }

  private applyPose(pos: vec3, faceTowardWorldPos: vec3, toWearer: vec3, k: number): void {
    const t = this.sceneObject.getTransform()
    t.setWorldPosition(pos)
    t.setWorldScale(new vec3(k, k, k))

    // Turn local +Z (UI front) to the wearer: yaw, then pitch, so that a panel on a low table
    // leans back and its lower buttons are not squashed. No roll.
    const face = new vec3(faceTowardWorldPos.x - pos.x, 0, faceTowardWorldPos.z - pos.z)
    const yaw = face.length < 0.001 ? Math.atan2(toWearer.x, toWearer.z) : Math.atan2(face.x, face.z)
    const up = Math.atan2(faceTowardWorldPos.y - pos.y, Math.max(1, face.length))
    const pitch = Math.max(-this.maxPitchRad, Math.min(this.maxPitchRad, up))
    t.setWorldRotation(quat.fromEulerAngles(0, yaw, 0).multiply(quat.fromEulerAngles(-pitch, 0, 0)))
  }
}
