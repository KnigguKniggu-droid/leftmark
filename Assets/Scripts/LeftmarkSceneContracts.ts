/**
 * LeftmarkSceneContracts.ts
 * Owns: shared constants only — authored SceneObject names, asset paths,
 *   mark sizes, room-frame reference poses (room-layout plan), UI offsets,
 *   and the single accent colour (cool cyan, no amber, no red, nothing dark).
 * Inputs: none. Must not: hold state or touch the scene.
 */

export const SCENE_NAMES = {
  root: "Leftmark",
  marks: "LeftmarkMarks",
  bead: "LeftmarkBead",
  chimeAudio: "LeftmarkChimeAudio",
  setupUI: "LeftmarkSetupUI",
  testHooks: "LeftmarkTestHooks",
  standInBelonging: "StandIn_Belonging",
  standInPlaceSetting: "StandIn_PlaceSetting"
}

export const ASSET_PATHS = {
  cueChime: "Assets/GeneratedSFX/CueChime.wav",
  markPlaced: "Assets/GeneratedSFX/MarkPlaced.wav",
  buttonClick: "Assets/GeneratedSFX/ButtonClick.wav",
  iconAdd: "Assets/Icons/add_circle.png",
  iconDone: "Assets/Icons/check.png",
  standInBelonging: "Assets/GeneratedMeshes/StandInBelonging.glb",
  standInPlaceSetting: "Assets/GeneratedMeshes/StandInPlaceSetting.glb"
}

/** Mark bar sizes, cm. Upright = shelf mark; lying = table mark (long axis local Z). */
export const MARK_WIDTH_CM = 2
export const MARK_UPRIGHT_HEIGHT_CM = 30
export const MARK_LYING_LENGTH_CM = 24
/** Collider boxes (big targets), cm, in the mark's local frame. */
export const MARK_UPRIGHT_COLLIDER_CM = {x: 8, y: 34, z: 8}
export const MARK_LYING_COLLIDER_CM = {x: 8, y: 8, z: 28}

/**
 * Calibrated WORLD poses (preview measured: world = room + (34, -181, -310)).
 * Mark positions are the BASE of the bar. Base heights = surface tops MEASURED with the world
 * hit test in the preview on 2026-12-06 (sideboard -96.0, coffee table -144.4); the room-mesh
 * box tops (-94, -141) left both marks floating 2.0 and 3.4 cm.
 */
export const ROOM_TO_WORLD_OFFSET = {x: 34, y: -181, z: -310}
export const WORLD_MARK_A_BASE = {x: 83, y: -96, z: -10}
export const WORLD_MARK_B_BASE = {x: -22, y: -144.4, z: -290}
export const WORLD_STANDING_HEAD = {x: 14, y: -21, z: -90}
export const WORLD_SEATED_HEAD = {x: 24, y: -66, z: -190}

/** Accent: cool cyan, bright for an additive display. RGBA 0..1. */
export const ACCENT_CYAN = {r: 0.2, g: 0.9, b: 1.0, a: 1.0}

/** Bead travel: starts 100 cm ahead at view centre. */
export const BEAD_DEPTH_CM = 100

/** Debug log prefix. */
export const LOG_TAG = "[Leftmark]"
