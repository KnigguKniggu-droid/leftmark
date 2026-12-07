/**
 * LeftmarkRemember.ts: the carer sets the Lens up once. Joins SetupMemory (wait, mark list),
 * MarkKeeper (which place belongs to which mark) and the place service: spatial anchors on
 * glasses, a stand-in in Lens Studio.
 * Made by LeftmarkMain only for a start as on glasses (glasses, or simulateDevice in Lens Studio).
 * The normal preview start has no memory, so it is the same every time.
 * Glasses: written from the API reference. Not run on glasses.
 * Must not: open or close setup (LeftmarkMain does), or throw.
 */
import {MAX_SAVED_MARKS, SetupMemory} from "./LeftmarkMemory"
import {LensAnchorPort} from "./LeftmarkAnchorPort"
import {MarkKeeper, SavedMark} from "./LeftmarkMarkKeeper"
import {PreviewPlaces} from "./LeftmarkPreviewPlaces"
import {LeftmarkMarkController} from "./LeftmarkMarkController"
import {LOG_TAG} from "./LeftmarkSceneContracts"

/** A dropped mark may still settle onto its surface when setup ends. */
const SAVE_DELAY_S = 1
/** A failed save is tried again after this time, at most SAVE_RETRIES times per setup. */
const SAVE_RETRY_S = 10
const SAVE_RETRIES = 3

export class Remember {
  /** The carer's saved wait, null when nothing is saved. */
  readonly waitS: number | null
  private memory: SetupMemory
  private keeper: MarkKeeper
  private anchors: LensAnchorPort | null = null
  private marks: LeftmarkMarkController
  private searching: boolean
  private saveInS = -1
  private retriesLeft = 0

  /** isSetupOpen: while the carer works, an anchor correction must not move a mark. */
  constructor(marks: LeftmarkMarkController, isSetupOpen: () => boolean, onFound: () => void, onNothingFound: () => void) {
    this.marks = marks
    const store = global.persistentStorageSystem.store
    this.memory = new SetupMemory(store, (m: string) => print(LOG_TAG + " " + m))
    const saved = this.memory.load()
    this.waitS = saved.waitS
    this.searching = saved.marks.length > 0
    if (!global.deviceInfoSystem.isEditor()) this.anchors = new LensAnchorPort()
    this.keeper = new MarkKeeper(this.anchors ? this.anchors : new PreviewPlaces(store), {
      onFound: (m, pos) => {
        this.searching = false
        const shown = marks.restoreMark(m.anchorId, new vec3(pos.x, pos.y, pos.z), m.upright, m.lengthCm)
        print(LOG_TAG + (shown ? " saved mark is back: " : " four marks already, saved mark waits: ") + m.anchorId)
        if (shown) onFound()
        return shown
      },
      onMoved: (id, pos) => {
        if (!isSetupOpen() && this.saveInS < 0) marks.setMarkBase(id, new vec3(pos.x, pos.y, pos.z))
      },
      onNothingFound: () => {
        this.searching = false
        print(LOG_TAG + " no saved mark found here")
        onNothingFound()
      },
      onSaved: (list: SavedMark[]) => {
        const ok = this.memory.saveMarks(list)
        print(LOG_TAG + " marks saved: " + (ok ? Math.min(list.length, MAX_SAVED_MARKS) + " of " + list.length : "failed"))
      },
      onError: (e) => {
        print(LOG_TAG + " saved places: " + e)
        if (this.retriesLeft <= 0 || this.saveInS >= 0) return
        this.retriesLeft--
        this.saveInS = SAVE_RETRY_S
      }
    })
    print(LOG_TAG + " memory: wait " + (saved.waitS === null ? "not saved" : saved.waitS + " s") + ", saved marks " + saved.marks.length)
    this.keeper.start(saved.marks)
  }

  /** True while the saved marks are looked for: nothing shows yet. */
  isSearching(): boolean {
    return this.searching
  }

  /** True when a saved mark can still appear by itself (another room). */
  hasMarksElsewhere(): boolean {
    return this.keeper.isWaiting()
  }

  saveWait(n: number): void {
    this.memory.saveWait(n)
  }

  /** The carer ended setup, or removed the last mark. */
  saveMarksSoon(): void {
    this.saveInS = SAVE_DELAY_S
    this.retriesLeft = SAVE_RETRIES
  }

  update(dtS: number): void {
    if (this.anchors) this.anchors.update()
    this.keeper.update(dtS)
    if (this.saveInS < 0 || this.marks.isDragging()) return
    this.saveInS -= dtS
    if (this.saveInS < 0) this.keeper.sync(this.marks.getPlacedMarks())
  }
}
