/**
 * LeftmarkAnchorPort.ts — the Lens Studio side of AnchorPort (LeftmarkMarkKeeper.ts).
 * Written from the API reference. Not run on glasses.
 * Owns: one AnchorSession, and one separate SceneObject with an AnchorComponent per anchor.
 * Inputs: the AnchorPort calls from MarkKeeper; update() each frame from the main script.
 * Facts from the reference: anchors work on glasses only; the AnchorComponent drives the
 *   transform of its own SceneObject; an anchor cannot be moved; saveAnchor resolves only after
 *   the glasses have mapped enough of the room.
 * Must not: parent a mark to an anchor object; disable an anchor object (tracking can stop);
 *   load the AnchorModule in the preview; report a place while the state is not Tracking.
 */
import type {AnchorPort, Place} from "./LeftmarkMarkKeeper"
import {LOG_TAG} from "./LeftmarkSceneContracts"

/** A smaller change of place is noise and is not reported. */
const REPORT_CM = 0.5
/** Tracking frames before a report, so the component has written the transform. Assumption. */
const SETTLE_FRAMES = 2

interface Tracked {
  anchor: AnchorModule.Anchor
  object: SceneObject
  component: AnchorComponent
  /** Null for an anchor that was made in this session: its mark already stands in place. */
  onPlace: ((pos: Place | null) => void) | null
  frames: number
  last: Place | null
}

export class LensAnchorPort implements AnchorPort {
  private session: AnchorModule.AnchorSession | null = null
  private tracked = new Map<string, Tracked>()

  /** False in the preview and when the anchor service is not available. */
  async open(): Promise<boolean> {
    if (this.session) return true
    try {
      if (global.deviceInfoSystem.isEditor()) return false
      const anchorModule = require("LensStudio:AnchorModule") as AnchorModule
      this.session = await anchorModule.openSession()
      return !!this.session
    } catch (e) {
      print(LOG_TAG + " anchors not available: " + e)
      return false
    }
  }

  /** Makes and saves an anchor. Rejects when either step fails. */
  async save(pos: Place): Promise<string> {
    const session = this.needSession()
    const anchor = await session.createWorldAnchor(mat4.fromTranslation(new vec3(pos.x, pos.y, pos.z)))
    const t = this.track(anchor, null)
    try {
      await session.saveAnchor(anchor)
    } catch (e) {
      t.object.destroy()
      throw e
    }
    this.tracked.set(anchor.id, t)
    return anchor.id
  }

  /** False when the glasses do not know this id. The place comes later, through update(). */
  async restore(id: string, onPlace: (pos: Place | null) => void): Promise<boolean> {
    try {
      const anchor = await this.needSession().resolveAnchor(id)
      this.tracked.set(id, this.track(anchor, onPlace))
      return true
    } catch (e) {
      print(LOG_TAG + " saved anchor not restored: " + e)
      return false
    }
  }

  async forget(id: string): Promise<void> {
    const session = this.needSession()
    const t = this.tracked.get(id)
    this.tracked.delete(id)
    try {
      await session.deleteAnchor(t ? t.anchor : await session.resolveAnchor(id))
    } finally {
      if (t) t.object.destroy()
    }
  }

  /** Call once per frame. The state event does not tell about small corrections, so this reads. */
  update(): void {
    this.tracked.forEach((t) => {
      if (!t.onPlace) return
      try {
        this.report(t, t.onPlace)
      } catch (e) {
        t.onPlace = null
        print(LOG_TAG + " anchor tracking stopped: " + e)
      }
    })
  }

  private report(t: Tracked, onPlace: (pos: Place | null) => void): void {
    if (t.component.state !== AnchorModule.AnchorTrackingState.Tracking) {
      t.frames = 0
      if (!t.last) return
      t.last = null
      onPlace(null)
      return
    }
    t.frames++
    if (t.frames < SETTLE_FRAMES) return
    const p = t.object.getTransform().getWorldPosition()
    if (t.last && Math.hypot(p.x - t.last.x, p.y - t.last.y, p.z - t.last.z) < REPORT_CM) return
    t.last = {x: p.x, y: p.y, z: p.z}
    onPlace({x: p.x, y: p.y, z: p.z})
  }

  /** Assigning the anchor starts the tracking. The object stays at the scene root, without content. */
  private track(anchor: AnchorModule.Anchor, onPlace: Tracked["onPlace"]): Tracked {
    const object = global.scene.createSceneObject("LeftmarkAnchor")
    const component = object.createComponent("Component.AnchorComponent") as AnchorComponent
    component.anchor = anchor
    return {anchor, object, component, onPlace, frames: 0, last: null}
  }

  private needSession(): AnchorModule.AnchorSession {
    if (!this.session) throw new Error("no anchor session")
    return this.session
  }
}
