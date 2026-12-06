/**
 * LeftmarkAudioController
 * Owns: all sound for the Lens. One chime (spatial when possible) on this
 * SceneObject, plus two non-spatial UI sounds on child "LeftmarkUiAudio".
 * Produces (consumed by Main):
 *   setListenerCamera(cameraObject: SceneObject): void  // call from OnStart only
 *   playChimeAt(worldPos: vec3): void
 *   stopChime(): void
 *   playPlaced(): void
 *   playClick(): void
 * Two chime paths (both kept):
 *   engineSpatialChime = true: engine spatial audio (spatialAudio +
 *     positionEffect) on this SceneObject, moved to the mark before each chime.
 *   engineSpatialChime = false (DEFAULT, measured 2026-12-06): the Lens pans the chime itself. Two NON-spatial components
 *     play a left-only and a right-only copy (CueChimeL/R.wav); equal-power gains
 *     from the head-relative direction (LeftmarkStereoPan, Node-tested), updated
 *     every frame while the chime plays. Measured 2026-12-05: the engine path gave
 *     L = R in the preview with a runtime-created listener.
 * No music. No loops: every play uses play(1). Never creates a second listener.
 */

import {azimuthRightDeg, stereoPanGains} from "./LeftmarkStereoPan";

const FALLBACK_CHIME = requireAsset("../GeneratedSFX/CueChime.wav") as AudioTrackAsset;
const FALLBACK_PLACED = requireAsset("../GeneratedSFX/MarkPlaced.wav") as AudioTrackAsset;
const FALLBACK_CLICK = requireAsset("../GeneratedSFX/ButtonClick.wav") as AudioTrackAsset;
const CHIME_L = requireAsset("../GeneratedSFX/CueChimeL.wav") as AudioTrackAsset;
const CHIME_R = requireAsset("../GeneratedSFX/CueChimeR.wav") as AudioTrackAsset;

@component
export class LeftmarkAudioController extends BaseScriptComponent {
  @input
  @allowUndefined
  cueChime: AudioTrackAsset;

  @input
  @allowUndefined
  markPlaced: AudioTrackAsset;

  @input
  @allowUndefined
  buttonClick: AudioTrackAsset;

  @input
  chimeVolume: number = 0.7;

  @input
  uiVolume: number = 0.5;

  @input
  spatialChime: boolean = true;

  @input
  @hint("false (default): the Lens pans the chime itself (measured left/right in the preview). true: Lens Studio spatial audio (measured identical left and right in the preview)")
  engineSpatialChime: boolean = false;

  private chimeAudio: AudioComponent;
  private chimeL: AudioComponent;
  private chimeR: AudioComponent;
  private listenerT: Transform | null = null;
  private chimePos: vec3 | null = null;
  /** True from stopChime() until the next chime: no pan writes during the fade-out. */
  private fading = false;
  private warnedNoListener = false;
  private placedAudio: AudioComponent;
  private clickAudio: AudioComponent;

  onAwake(): void {
    const fallbacks: string[] = [];
    const chimeTrack = this.cueChime ? this.cueChime : (fallbacks.push("cueChime"), FALLBACK_CHIME);
    const placedTrack = this.markPlaced ? this.markPlaced : (fallbacks.push("markPlaced"), FALLBACK_PLACED);
    const clickTrack = this.buttonClick ? this.buttonClick : (fallbacks.push("buttonClick"), FALLBACK_CLICK);
    if (fallbacks.length > 0) {
      print("[LeftmarkAudio] fallback tracks used for: " + fallbacks.join(", "));
    }

    // Chime on this SceneObject, so playChimeAt can move it.
    this.chimeAudio = this.getSceneObject().createComponent("Component.AudioComponent") as AudioComponent;
    this.chimeAudio.audioTrack = chimeTrack;
    this.chimeAudio.volume = this.chimeVolume;
    // Default playback mode on purpose: it is not documented whether LowLatency
    // keeps the spatial (position) effect, and the left/right cue depends on it.
    this.chimeAudio.fadeOutTime = 0.15;
    if (this.spatialChime) {
      try {
        const sa = this.chimeAudio.spatialAudio;
        sa.enabled = true;
        sa.positionEffect.enabled = true; // left/right from the mark's side
        sa.distanceEffect.enabled = false;
        sa.directivityEffect.enabled = false;
        print("[LeftmarkAudio] spatial chime enabled (position effect on, distance/directivity off)");
      } catch (e) {
        print("[LeftmarkAudio] spatial chime unavailable, non-spatial used: " + e);
      }
    }

    // Stereo-pan pair (non-spatial). Volumes are set from chimeVolume * pan gain.
    const panObj = global.scene.createSceneObject("LeftmarkChimePan");
    panObj.setParent(this.getSceneObject());
    this.chimeL = panObj.createComponent("Component.AudioComponent") as AudioComponent;
    this.chimeL.audioTrack = CHIME_L;
    this.chimeL.fadeOutTime = 0.15;
    this.chimeR = panObj.createComponent("Component.AudioComponent") as AudioComponent;
    this.chimeR.audioTrack = CHIME_R;
    this.chimeR.fadeOutTime = 0.15;
    this.createEvent("UpdateEvent").bind(() => this.updatePan());
    print("[LeftmarkAudio] chime path: " + (this.engineSpatialChime ? "engine spatial audio" : "stereo pan (Lens-computed)"));

    // Non-spatial UI sounds on a child SceneObject.
    const uiObj = global.scene.createSceneObject("LeftmarkUiAudio");
    uiObj.setParent(this.getSceneObject());
    this.placedAudio = this.makeUiAudio(uiObj, placedTrack);
    this.clickAudio = this.makeUiAudio(uiObj, clickTrack);
  }

  private makeUiAudio(obj: SceneObject, track: AudioTrackAsset): AudioComponent {
    const a = obj.createComponent("Component.AudioComponent") as AudioComponent;
    a.audioTrack = track;
    a.volume = this.uiVolume;
    a.playbackMode = Audio.PlaybackMode.LowLatency;
    return a;
  }

  /** Spatial audio needs a listener. Call from Main's OnStart, never from onAwake. */
  setListenerCamera(cameraObject: SceneObject): void {
    if (!cameraObject) {
      print("[LeftmarkAudio] setListenerCamera: no camera object");
      return;
    }
    this.listenerT = cameraObject.getTransform();
    try {
      const existing = cameraObject.getComponent("Component.AudioListenerComponent");
      if (existing) {
        print("[LeftmarkAudio] AudioListenerComponent already present");
        return;
      }
      cameraObject.createComponent("Component.AudioListenerComponent");
      print("[LeftmarkAudio] AudioListenerComponent created on " + cameraObject.name);
    } catch (e) {
      print("[LeftmarkAudio] AudioListenerComponent create failed: " + e);
    }
  }

  playChimeAt(worldPos: vec3): void {
    if (!this.engineSpatialChime && this.chimeL && this.chimeR && this.listenerT) {
      this.chimePos = worldPos;
      this.fading = false;
      this.applyPan();
      this.chimeL.stop(false);
      this.chimeR.stop(false);
      this.chimeL.play(1);
      this.chimeR.play(1);
      return;
    }
    if (!this.engineSpatialChime && !this.warnedNoListener) {
      this.warnedNoListener = true;
      print("[LeftmarkAudio] chime uses the engine path: no listener camera yet (left/right is not kept on this path)");
    }
    if (!this.chimeAudio) return;
    this.getSceneObject().getTransform().setWorldPosition(worldPos);
    this.chimeAudio.stop(false);
    this.chimeAudio.play(1);
  }

  stopChime(): void {
    this.fading = true;
    if (this.chimeAudio && this.chimeAudio.isPlaying()) {
      this.chimeAudio.stop(true);
    }
    if (this.chimeL && this.chimeL.isPlaying()) this.chimeL.stop(true);
    if (this.chimeR && this.chimeR.isPlaying()) this.chimeR.stop(true);
  }

  /** While the panned chime plays, follow the head so it moves to centre as the head turns. */
  private updatePan(): void {
    if (this.fading || !this.chimePos || !this.chimeL || !this.chimeR) return;
    if (this.chimeL.isPlaying() || this.chimeR.isPlaying()) this.applyPan();
  }

  private applyPan(): void {
    if (!this.listenerT || !this.chimePos) return;
    const local = this.listenerT.getInvertedWorldTransform().multiplyPoint(this.chimePos);
    const g = stereoPanGains(azimuthRightDeg(local.x, local.z));
    this.chimeL.volume = this.chimeVolume * g.left;
    this.chimeR.volume = this.chimeVolume * g.right;
  }

  playPlaced(): void {
    if (this.placedAudio) this.placedAudio.play(1);
  }

  playClick(): void {
    if (this.clickAudio) this.clickAudio.play(1);
  }
}
