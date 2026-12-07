/**
 * LeftmarkCueView — the bead: one small head-locked dot with a short trail of
 * 3 dimmer copies. It travels from the view centre toward the mark and ends
 * beadEndAngleDeg (12) off axis, inside the ~18 deg half-view (measured FOV about 37 deg).
 * The head bead swells once in the middle of each travel (beadSwell), for notice.
 * The trail copies follow the head bead by a fixed gap along the path, so the
 * tail points back to the view centre for the whole travel (also in a still).
 *
 * OWNS: the "BeadVisual" and "BeadTrail1..3" children of the authored
 *   "LeftmarkBead" SceneObject (child of the Camera at local (0,0,-100)); their
 *   sphere mesh, their cloned materials, their travel and fade animation.
 *   Visual only. Travel profile comes from beadTravel() in LeftmarkGeometry.
 *   Brightness is baseColor = accentColor.rgb * b (additive display, alpha 1).
 * @inputs: beadMaterial (required), cameraObject (optional, fallback = parent),
 *   accentColor, beadSizeCm, beadTravelS, beadEndAngleDeg.
 * PRODUCES: pulseToward(markWorldPos), stop(fadeS), isBeadVisible().
 * MUST NOT: decide when to cue (the controller does), play sound, touch any
 *   sibling component, or disable its own SceneObject. onAwake touches only
 *   this SceneObject, its children and its material clones.
 */
import { BEAD_DEPTH_CM } from "./LeftmarkSceneContracts";
import { beadSwell, beadTravel, beadTrailDistanceCm } from "./LeftmarkGeometry";

type BeadMode = "idle" | "travel" | "fading";

/** Gap between trail copies along the path, in bead diameters (0.9 = the copies just overlap). */
const TRAIL_GAP_DIAMETERS = 0.9;
const TRAIL_SCALE = [1.0, 0.85, 0.7, 0.55];
const TRAIL_GAIN = [1.0, 0.75, 0.52, 0.32];
const PART_NAMES = ["BeadVisual", "BeadTrail1", "BeadTrail2", "BeadTrail3"];

@component
export class LeftmarkCueView extends BaseScriptComponent {
  @input
  beadMaterial: Material;

  @input
  @allowUndefined
  cameraObject: SceneObject;

  /** The accent without its red part: light adds to the room, so red only makes the bead pale over a white plate. */
  @input
  @widget(new ColorWidget())
  accentColor: vec4 = new vec4(0.0, 0.9, 1.0, 1.0);

  @input
  beadSizeCm: number = 3.5;

  @input
  beadTravelS: number = 0.8;

  @input
  beadEndAngleDeg: number = 12;

  /** Index 0 = head bead, 1..3 = trail copies. */
  private parts: SceneObject[] = [];
  private mats: Material[] = [];
  private bright: number[] = [0, 0, 0, 0];
  private fadeFrom: number[] = [0, 0, 0, 0];
  private ready = false;

  private mode: BeadMode = "idle";
  private elapsed = 0;
  private dirX = -1;
  private dirY = 0;
  private fadeDuration = 0.15;

  onAwake(): void {
    if (!this.beadMaterial || isNull(this.beadMaterial)) {
      print("[Leftmark] CueView: beadMaterial not wired");
      return;
    }
    const mesh = this.buildSphere(Math.max(0.05, this.beadSizeCm * 0.5), 12, 8);
    for (let k = 0; k < PART_NAMES.length; k++) {
      const so = global.scene.createSceneObject(PART_NAMES[k]);
      so.setParent(this.getSceneObject());
      const t = so.getTransform();
      t.setLocalPosition(vec3.zero());
      const s = TRAIL_SCALE[k];
      t.setLocalScale(new vec3(s, s, s));
      const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      rmv.mesh = mesh;
      const mat = this.beadMaterial.clone();
      rmv.mainMaterial = mat;
      this.parts.push(so);
      this.mats.push(mat);
      this.applyBrightness(k, 0);
      so.enabled = false;
    }
    this.ready = true;

    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
  }

  /** Start (or restart) one travel from the view centre toward the mark. */
  pulseToward(markWorldPos: vec3): void {
    if (!this.ready || !markWorldPos) {
      return;
    }
    const camT = this.resolveCameraTransform();
    this.dirX = -1;
    this.dirY = 0;
    if (camT) {
      const local = camT.getInvertedWorldTransform().multiplyPoint(markWorldPos);
      const len = Math.sqrt(local.x * local.x + local.y * local.y);
      if (len >= 1e-3) {
        this.dirX = local.x / len;
        this.dirY = local.y / len;
      }
    }
    this.elapsed = 0;
    this.mode = "travel";
    this.layoutTravel(0);
  }

  /** Fade the bead and all trail copies to 0 together over fadeS seconds, then hide them. */
  stop(fadeS: number): void {
    if (!this.ready || !this.isBeadVisible()) {
      this.mode = "idle";
      return;
    }
    if (!(fadeS > 0)) {
      this.hide();
      return;
    }
    for (let k = 0; k < this.parts.length; k++) {
      this.fadeFrom[k] = this.parts[k].enabled ? this.bright[k] : 0;
    }
    this.fadeDuration = fadeS;
    this.elapsed = 0;
    this.mode = "fading";
  }

  /** True while the head bead or any trail copy is enabled. */
  isBeadVisible(): boolean {
    if (!this.ready) {
      return false;
    }
    for (let k = 0; k < this.parts.length; k++) {
      const so = this.parts[k];
      if (so && !isNull(so) && so.enabled) {
        return true;
      }
    }
    return false;
  }

  private onUpdate(): void {
    if (this.mode === "idle" || !this.ready) {
      return;
    }
    this.elapsed += getDeltaTime();

    if (this.mode === "travel") {
      const dur = Math.max(0.05, this.beadTravelS);
      // Head bead and trail share one progress value: at u = 1 beadTravel()
      // brightness is exactly 0 for all of them.
      const u = this.elapsed / dur;
      this.layoutTravel(Math.min(u, 1));
      if (u >= 1) {
        this.hide();
      }
      return;
    }

    // fading: all parts fall to 0 together, then disable
    const f = Math.min(1, this.elapsed / this.fadeDuration);
    for (let k = 0; k < this.parts.length; k++) {
      this.applyBrightness(k, this.fadeFrom[k] * (1 - f));
    }
    if (f >= 1) {
      this.hide();
    }
  }

  /** Place and light the head bead and its trail for travel progress u (0..1). */
  private layoutTravel(u: number): void {
    const head = beadTravel(u, this.beadEndAngleDeg, BEAD_DEPTH_CM);
    const gapCm = TRAIL_GAP_DIAMETERS * Math.max(0.05, this.beadSizeCm);
    for (let k = 0; k < this.parts.length; k++) {
      const so = this.parts[k];
      const d = beadTrailDistanceCm(head.distanceCm, k, gapCm);
      if (u < 0 || u >= 1 || d < 0) {
        this.applyBrightness(k, 0);
        so.enabled = false;
        continue;
      }
      so.getTransform().setLocalPosition(new vec3(this.dirX * d, this.dirY * d, 0));
      if (k === 0) {
        const s = beadSwell(u);
        so.getTransform().setLocalScale(new vec3(s, s, s));
      }
      this.applyBrightness(k, head.brightness * TRAIL_GAIN[k]);
      so.enabled = true;
    }
  }

  private hide(): void {
    this.mode = "idle";
    for (let k = 0; k < this.parts.length; k++) {
      this.applyBrightness(k, 0);
      const so = this.parts[k];
      if (so && !isNull(so)) {
        so.enabled = false;
        so.getTransform().setLocalPosition(vec3.zero());
      }
    }
  }

  private applyBrightness(k: number, b: number): void {
    const v = Math.max(0, b);
    this.bright[k] = v;
    const mat = this.mats[k];
    if (!mat) {
      return;
    }
    const c = this.accentColor;
    this.mats[k].mainPass.baseColor = new vec4(
      Math.min(1, c.x * v),
      Math.min(1, c.y * v),
      Math.min(1, c.z * v),
      1.0
    );
  }

  private resolveCameraTransform(): Transform | null {
    if (this.cameraObject && !isNull(this.cameraObject)) {
      return this.cameraObject.getTransform();
    }
    const parent = this.getSceneObject().getParent();
    return parent && !isNull(parent) ? parent.getTransform() : null;
  }

  private buildSphere(radius: number, lonSegs: number, latSegs: number): RenderMesh {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "normal", components: 3, normalized: true },
      { name: "texture0", components: 2 },
    ]);
    mb.topology = MeshTopology.Triangles;
    mb.indexType = MeshIndexType.UInt16;
    const verts: number[] = [];
    for (let i = 0; i <= latSegs; i++) {
      const theta = (i / latSegs) * Math.PI;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      for (let j = 0; j <= lonSegs; j++) {
        const phi = (j / lonSegs) * Math.PI * 2;
        const nx = st * Math.cos(phi);
        const ny = ct;
        const nz = st * Math.sin(phi);
        verts.push(nx * radius, ny * radius, nz * radius, nx, ny, nz, j / lonSegs, i / latSegs);
      }
    }
    const idx: number[] = [];
    const row = lonSegs + 1;
    for (let i = 0; i < latSegs; i++) {
      for (let j = 0; j < lonSegs; j++) {
        const a = i * row + j;
        const b = a + row;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    mb.appendVerticesInterleaved(verts);
    mb.appendIndices(idx);
    mb.updateMesh();
    return mb.getMesh();
  }
}
