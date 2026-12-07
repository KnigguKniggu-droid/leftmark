/**
 * LeftmarkMarkKeeper.ts — keeps the carer's marks from one session to the next.
 * Owns: which mark belongs to which saved anchor, the 30 s search limit, the order of saves.
 * Inputs: an AnchorPort; start(saved) once; update(dtS) each frame; sync(marks) at setup end.
 * Mark ids: a restored mark uses its saved anchorId as its id in sync() for the whole session.
 *   Any other id is a new mark. A found mark that is missing from the next sync() counts as
 *   removed, so the caller answers false in onFound when it cannot show the mark.
 * Must not: run two saves at once; delete an old anchor before the new one is saved; delete a
 *   saved mark that was not found yet; throw to the caller.
 * Pure (no Lens Studio type), Node-tested in tests/LeftmarkMarkKeeper.test.mjs.
 */

/** World position in cm. */
export interface Place {x: number; y: number; z: number}
export interface AnchorPort {
  open(): Promise<boolean>
  save(pos: Place): Promise<string>
  restore(id: string, onPlace: (pos: Place | null) => void): Promise<boolean>
  forget(id: string): Promise<void>
}
export interface SavedMark {anchorId: string; lengthCm: number; upright: boolean}
export interface PlacedMark {id: string; pos: Place; lengthCm: number; upright: boolean}
export interface KeeperEvents {
  /** False: no room for this mark now. It stays saved and is offered again at its next report. */
  onFound(saved: SavedMark, pos: Place): boolean
  onMoved(anchorId: string, pos: Place): void
  onNothingFound(): void
  onSaved(list: SavedMark[]): void
  /** Optional: a port call failed. */
  onError?(error: unknown): void
}

const FIND_LIMIT_S = 30
const MOVED_CM = 1
/** A failed restore is tried again this often while the search runs. */
const RETRY_S = 5

/** pos: last known place of the anchor, null until it is found in this session.
 *  held: the carer's place wins over the anchor's place, so no more onMoved.
 *  known: the place service knows this anchor, so it can still come into view. */
interface Entry extends SavedMark {markId: string; pos: Place | null; held: boolean; known?: boolean}
/** unseen: the entries with no place yet when sync() was called. That sync must not delete them. */
interface Request {marks: PlacedMark[]; unseen: Set<Entry>}

export class MarkKeeper {
  private port: AnchorPort
  private events: KeeperEvents
  private entries: Entry[] = []
  private started = false
  private running = false
  private searching = false
  private searchS = 0
  private retryInS = -1
  private opening: Promise<boolean> | null = null
  private next: Request | null = null

  constructor(port: AnchorPort, events: KeeperEvents) {
    this.port = port
    this.events = events
  }

  /** Call once. With an empty list there is nothing to find, so onNothingFound does not fire. */
  start(saved: SavedMark[]): void {
    if (this.started) return
    this.started = true
    this.entries = saved.map((s) => ({...s, markId: s.anchorId, pos: null, held: false}))
    this.searching = saved.length > 0
    this.restoreAll(this.entries.slice()).catch(() => this.endSearch())
  }

  update(dtS: number): void {
    if (!this.searching) return
    this.searchS += dtS
    if (this.searchS >= FIND_LIMIT_S) return this.endSearch()
    if (this.retryInS < 0) return
    this.retryInS -= dtS
    if (this.retryInS < 0) this.restoreAll(this.entries.filter((e) => !e.pos)).catch(() => this.endSearch())
  }

  /** True when a saved mark can still appear by itself (for example in another room). */
  isWaiting(): boolean {
    return this.entries.some((e) => !!e.known && !e.pos)
  }

  /** Does nothing before start(): without the saved list, onSaved would overwrite it. */
  sync(marks: PlacedMark[]): void {
    if (!this.started) return
    const copy = marks.map((m) => ({...m, pos: {...m.pos}}))
    for (const e of this.entries) {
      const m = copy.find((c) => c.id === e.markId)
      if (e.pos) e.held = !m || isFar(e.pos, m.pos)
    }
    this.next = {marks: copy, unseen: new Set(this.entries.filter((e) => !e.pos))}
    if (this.running) return
    this.running = true
    this.drain().catch(() => (this.running = false))
  }

  private async drain(): Promise<void> {
    while (this.next) {
      const request = this.next
      this.next = null
      await this.attempt(() => this.run(request), undefined)
    }
    this.running = false
  }

  private async run(request: Request): Promise<void> {
    const old: string[] = []
    const ready = await this.open()
    for (const m of request.marks) {
      const e = this.entries.find((c) => c.markId === m.id)
      if (e) Object.assign(e, {lengthCm: m.lengthCm, upright: m.upright})
      // An anchor correction after sync() is not a move by the carer: held stays false then.
      if (!ready || (e && !(e.held && isFar(e.pos, m.pos)))) continue
      const anchorId = await this.attempt(() => this.port.save({...m.pos}), "")
      if (!anchorId) continue // The old anchor stays. The next sync tries again.
      if (e) old.push(e.anchorId)
      const saved = {anchorId, pos: m.pos, held: true}
      if (e) Object.assign(e, saved)
      else this.entries.push({markId: m.id, lengthCm: m.lengthCm, upright: m.upright, ...saved})
    }
    const keep = (e: Entry) => request.unseen.has(e) || request.marks.some((m) => m.id === e.markId)
    for (const e of this.entries) if (!keep(e)) old.push(e.anchorId)
    this.entries = this.entries.filter(keep)
    // The new list is stored before the first delete: a Lens that closes here loses no mark.
    // Marks of this session come first: the store has a limit.
    const list = this.entries.filter((e) => e.pos).concat(this.entries.filter((e) => !e.pos))
    this.emit(() => this.events.onSaved(list.map(toSaved)))
    for (const id of old) await this.attempt(() => this.port.forget(id), undefined)
  }

  private async restoreAll(entries: Entry[]): Promise<void> {
    const restore = (e: Entry, id: string) =>
      this.attempt(() => this.port.restore(id, (pos) => this.onPlace(e, id, pos)), false)
    if (!(await this.open())) return this.endSearch()
    const results = await Promise.all(entries.map(async (e) => (e.known = await restore(e, e.anchorId))))
    // The glasses may not know the room yet, so a failed restore is tried again.
    if (!results.includes(true)) this.retryInS = RETRY_S
  }

  /** One open at a time. A failed open is tried again at the next sync. */
  private open(): Promise<boolean> {
    if (!this.opening) {
      this.opening = this.attempt(() => this.port.open(), false).then((ok) => {
        if (!ok) this.opening = null
        return ok
      })
    }
    return this.opening
  }

  private onPlace(e: Entry, id: string, pos: Place | null): void {
    // Null means lost: the mark stays at its last place. A replaced or removed anchor is ignored.
    if (!pos || e.anchorId !== id || !this.entries.includes(e)) return
    const first = e.pos === null
    e.pos = {...pos}
    if (first) this.searching = false
    if (first) this.emit(() => (this.events.onFound(toSaved(e), {...pos}) === false ? (e.pos = null) : null))
    else if (!e.held) this.emit(() => this.events.onMoved(e.markId, {...pos}))
  }

  private endSearch(): void {
    if (!this.searching) return
    this.searching = false
    this.emit(() => this.events.onNothingFound())
  }

  /** Runs async work. A throw or a rejection becomes the fallback. */
  private attempt<T>(work: () => Promise<T>, fallback: T): Promise<T> {
    return (async () => work())().catch((error) => {
      this.emit(() => this.events.onError?.(error))
      return fallback
    })
  }

  /** An error in the caller's handler must not stop the keeper. */
  private emit(call: () => void): void {
    try {
      call()
    } catch (e) {}
  }
}

const isFar = (a: Place | null, b: Place) => !!a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > MOVED_CM
const toSaved = (e: Entry): SavedMark => ({anchorId: e.anchorId, lengthCm: e.lengthCm, upright: e.upright})
