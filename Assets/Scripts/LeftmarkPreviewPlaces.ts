/**
 * LeftmarkPreviewPlaces.ts: a stand-in for spatial anchors in Lens Studio (the preview has none).
 * Owns: saved places (world cm) under one key. The preview room never moves, so a world position
 *   is enough there. Used only with MarkController.simulateDevice on.
 * Must not: run on glasses (a world position means nothing after a restart there).
 */
import type {KeyStore} from "./LeftmarkMemory"
import type {AnchorPort, Place} from "./LeftmarkMarkKeeper"

const KEY = "leftmark.previewPlaces.v1"

export class PreviewPlaces implements AnchorPort {
  private store: KeyStore

  constructor(store: KeyStore) {
    this.store = store
  }

  async open(): Promise<boolean> {
    return true
  }

  async save(pos: Place): Promise<string> {
    const all = this.read()
    let n = 1
    while (all["place" + n]) n++
    all["place" + n] = {x: pos.x, y: pos.y, z: pos.z}
    this.store.putString(KEY, JSON.stringify(all))
    return "place" + n
  }

  async restore(id: string, onPlace: (pos: Place | null) => void): Promise<boolean> {
    const pos = this.read()[id]
    if (!pos) return false
    onPlace(pos)
    return true
  }

  async forget(id: string): Promise<void> {
    const all = this.read()
    delete all[id]
    this.store.putString(KEY, JSON.stringify(all))
  }

  private read(): {[id: string]: Place} {
    const text = this.store.has(KEY) ? this.store.getString(KEY) : ""
    return text ? JSON.parse(text) : {}
  }
}
