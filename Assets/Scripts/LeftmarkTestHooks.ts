/**
 * LeftmarkTestHooks.ts — test-only surface for LEAF. Never active by default.
 *
 * Contract:
 *  - Holds no game logic. Main publishes a readout each frame (publish), reads the
 *    test N (getTestN), the head pose override (getPoseOverride) and the clock
 *    (consumeDt), and registers action passthroughs (registerActions).
 *  - When publishGlobal, exposes `global.leftmark` with arrow functions for LEAF.
 *  - onAwake touches only own fields. Prints one status line at start.
 *  - No Lens scene changes.
 */
import type { HeadSample } from "./LeftmarkCueLogic";

export interface LeftmarkMarkReadout { id: string; x: number; y: number; z: number; upright: boolean }
export interface LeftmarkReadout {
  armedMarkId: string | null; secondsSinceLook: number; secondsSinceLastLook: number; cueActive: boolean;
  currentN: number; fadedN: number; testNActive: boolean; chimesPlayed: number; chimeCount: number; totalChimes: number;
  lookStreak: number; timerRunning: boolean; reasonPaused: string | null; gateState: string; lookingAtMark: boolean;
  setupActive: boolean; beadVisible: boolean; marks: LeftmarkMarkReadout[]; frame: number; lastEvents: string[]
}
export interface LeftmarkActions { addMark(): string; moveMark(id: string, x: number, y: number, z: number): boolean; done(): void; resetEngine(): void }

type V3 = { x: number; y: number; z: number };

function norm(x: number, y: number, z: number): V3 | null {
  const l = Math.sqrt(x * x + y * y + z * z);
  if (!isFinite(l) || l < 1e-6) return null;
  return { x: x / l, y: y / l, z: z / l };
}

function copyReadout(r: LeftmarkReadout): LeftmarkReadout {
  const c = Object.assign({}, r) as LeftmarkReadout;
  c.marks = (r.marks || []).map((m) => Object.assign({}, m));
  c.lastEvents = (r.lastEvents || []).slice();
  return c;
}

@component
export class LeftmarkTestHooks extends BaseScriptComponent {
  @ui.group_start("TEST SETTINGS - not for demo")
  @input
  testSettingEnabled: boolean = false;

  @input
  testNSeconds: number = 3;

  @input
  @ui.group_end
  publishGlobal: boolean = true;

  private pose: HeadSample | null = null;
  private stepped: boolean = false;
  private pendingDt: number = 0;
  private actions: LeftmarkActions | null = null;
  private last: LeftmarkReadout | null = null;

  onAwake(): void {
    if (!isFinite(this.testNSeconds)) this.testNSeconds = 3;
    if (this.publishGlobal) {
      (global as any).leftmark = {
        getState: () => this.getState(),
        setPoseOverride: (px: number, py: number, pz: number, dx: number, dy: number, dz: number, rx?: number, ry?: number, rz?: number) =>
          this.setPoseOverride(px, py, pz, dx, dy, dz, rx, ry, rz),
        setPoseOverrideLookAt: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) =>
          this.setPoseOverrideLookAt(px, py, pz, tx, ty, tz),
        clearPoseOverride: () => this.clearPoseOverride(),
        setSteppedClock: (on: boolean) => this.setSteppedClock(on),
        step: (seconds: number) => this.step(seconds),
        setTestSetting: (enabled: boolean, seconds?: number) => this.setTestSetting(enabled, seconds),
        addMark: (): string => (this.need("addMark") ? this.actions!.addMark() : ""),
        moveMark: (id: string, x: number, y: number, z: number): boolean =>
          this.need("moveMark") ? this.actions!.moveMark(id, x, y, z) : false,
        done: (): void => { if (this.need("done")) this.actions!.done(); },
        resetEngine: (): void => { if (this.need("resetEngine")) this.actions!.resetEngine(); },
      };
    }
    this.createEvent("OnStartEvent").bind(() => this.printStatus());
  }

  private need(name: string): boolean {
    if (this.actions) return true;
    print("[Leftmark] WARNING: test action '" + name + "' called before Main registered actions");
    return false;
  }

  private printStatus(): void {
    const n = this.getTestN();
    if (n !== null) print("[Leftmark] TEST SETTING ACTIVE: N = " + n + " s (not the demo value)");
    else print("[Leftmark] test setting off");
  }

  getTestN(): number | null {
    if (this.testSettingEnabled && isFinite(this.testNSeconds) && this.testNSeconds > 0) return this.testNSeconds;
    return null;
  }

  setTestSetting(enabled: boolean, seconds?: number): void {
    this.testSettingEnabled = !!enabled;
    if (seconds !== undefined && isFinite(seconds) && seconds > 0) this.testNSeconds = seconds;
    this.printStatus();
  }

  setPoseOverride(px: number, py: number, pz: number, dx: number, dy: number, dz: number, rx?: number, ry?: number, rz?: number): void {
    const dir = norm(dx, dy, dz) || { x: 0, y: 0, z: -1 };
    let right: V3 | null = null;
    if (rx !== undefined && ry !== undefined && rz !== undefined) right = norm(rx, ry, rz);
    // cross(dir, up(0,1,0)) = (-dir.z, 0, dir.x); forward -Z x up +Y = +X right
    if (!right) right = norm(-dir.z, 0, dir.x);
    if (!right) right = { x: 1, y: 0, z: 0 };
    this.pose = { pos: { x: px, y: py, z: pz }, dir: dir, right: right };
  }

  setPoseOverrideLookAt(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void {
    this.setPoseOverride(px, py, pz, tx - px, ty - py, tz - pz);
  }

  clearPoseOverride(): void {
    this.pose = null;
  }

  getPoseOverride(): HeadSample | null {
    const p = this.pose;
    if (!p) return null;
    return {
      pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
      dir: { x: p.dir.x, y: p.dir.y, z: p.dir.z },
      right: { x: p.right.x, y: p.right.y, z: p.right.z },
    };
  }

  setSteppedClock(on: boolean): void {
    this.stepped = !!on;
    this.pendingDt = 0;
  }

  isSteppedClock(): boolean {
    return this.stepped;
  }

  step(seconds: number): void {
    if (typeof seconds !== "number" || !isFinite(seconds) || seconds <= 0) return;
    this.pendingDt += seconds;
  }

  consumeDt(realDt: number): number {
    if (!this.stepped) return realDt;
    const dt = this.pendingDt;
    this.pendingDt = 0;
    return dt;
  }

  registerActions(actions: LeftmarkActions): void {
    this.actions = actions;
  }

  publish(readout: LeftmarkReadout): void {
    this.last = readout ? copyReadout(readout) : null;
  }

  getState(): LeftmarkReadout | null {
    return this.last ? copyReadout(this.last) : null;
  }
}
