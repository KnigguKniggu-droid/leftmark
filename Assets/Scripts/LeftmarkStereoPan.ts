/**
 * LeftmarkStereoPan.ts — pure stereo pan law for the cue chime. No Lens Studio types: it also runs under Node.
 * Owns: azimuth of a point in the listener's frame, and the left/right gains for that azimuth.
 * Why it exists: measured on 2026-12-05 in the Lens Studio 5.25.1 preview, the engine's spatial audio
 *   (spatialAudio + positionEffect, one AudioListenerComponent) played a chime 83 degrees to the right
 *   with identical left and right channels (-23.4 / -23.4 dBFS). The Lens therefore pans the chime itself:
 *   two AudioComponents (a left-only and a right-only file) with these gains.
 * Must not: touch the scene or keep state.
 */

/** Azimuth of a point given in the listener's LOCAL frame (camera looks along -Z, +X is right). Degrees, + = right. */
export function azimuthRightDeg(localX: number, localZ: number): number {
  if (!isFinite(localX) || !isFinite(localZ)) return 0
  if (Math.abs(localX) < 1e-6 && Math.abs(localZ) < 1e-6) return 0
  return (Math.atan2(localX, -localZ) * 180) / Math.PI
}

export interface PanGains {
  left: number
  right: number
  /** -1 = full left, 0 = centre, +1 = full right. */
  pan: number
}

/**
 * Equal-power pan. pan = sin(azimuth) at every angle: a source behind the left shoulder still sounds
 * left, a source and its front/back mirror image sound the same (two channels carry no front/back cue),
 * and straight behind is centre, so the sound never jumps from one ear to the other. In front
 * (+/-90 degrees) this is the law that was measured on 2026-12-06. The far ear never drops below
 * farEarFloor, so the sound does not leave one ear completely.
 */
export function stereoPanGains(azimuthDeg: number, farEarFloor: number = 0.12): PanGains {
  let a = isFinite(azimuthDeg) ? azimuthDeg : 0
  a = ((((a + 180) % 360) + 360) % 360) - 180
  const pan = Math.sin((a * Math.PI) / 180)
  const theta = ((pan + 1) * Math.PI) / 4
  const floor = isFinite(farEarFloor) ? Math.max(0, Math.min(0.7, farEarFloor)) : 0.12
  return {left: Math.max(floor, Math.cos(theta)), right: Math.max(floor, Math.sin(theta)), pan: pan}
}
