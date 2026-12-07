/**
 * LeftmarkMemory.ts
 * Owns: the saved carer setup (the wait and the marks) as JSON under one key.
 *   It checks every value on load and on save. A bad part gives its default.
 * Inputs: a key store with the method names of GeneralDataStore (null = no
 *   memory), and a log function.
 * Must not: use any Lens Studio type or global, or throw. It runs under plain
 *   Node (tests/LeftmarkMemory.test.mjs). Erasable TypeScript only.
 */

import {WAIT_STEPS_S} from "./LeftmarkCueLogic"

/** The part of Lens Studio's GeneralDataStore that the memory needs. */
export interface KeyStore {
  has(key: string): boolean
  getString(key: string): string
  putString(key: string, value: string): void
  remove(key: string): void
}

export interface SavedMark {
  /** Id of the spatial anchor that holds the mark's place. */
  anchorId: string
  lengthCm: number
  upright: boolean
}

export interface SavedSetup {
  /** The carer's wait, s. null = nothing valid is saved. */
  waitS: number | null
  marks: SavedMark[]
}

const KEY = "leftmark.setup.v1"
/** Same limit as MAX_MARKS in LeftmarkMarkController. */
export const MAX_SAVED_MARKS = 4
const MIN_LENGTH_CM = 5
const MAX_LENGTH_CM = 60

/** The wait if it is one of the carer's choices, or else null. */
function cleanWait(value: unknown): number | null {
  return typeof value === "number" && WAIT_STEPS_S.indexOf(value) >= 0 ? value : null
}

/** The first 4 valid marks, with the three known fields only. */
function cleanMarks(value: unknown): SavedMark[] {
  const out: SavedMark[] = []
  if (!Array.isArray(value)) return out
  for (const item of value) {
    if (out.length >= MAX_SAVED_MARKS) break
    if (typeof item !== "object" || item === null) continue
    const {anchorId, lengthCm, upright} = item as Partial<SavedMark>
    if (typeof anchorId !== "string" || anchorId.trim() === "" || out.some((m) => m.anchorId === anchorId)) continue
    // Written this way round so that NaN fails too.
    if (typeof lengthCm !== "number" || !(lengthCm >= MIN_LENGTH_CM && lengthCm <= MAX_LENGTH_CM)) continue
    if (typeof upright !== "boolean") continue
    out.push({anchorId, lengthCm, upright})
  }
  return out
}

export class SetupMemory {
  private readonly store: KeyStore | null
  private readonly log: (m: string) => void

  constructor(store: KeyStore | null, log: (m: string) => void) {
    this.store = store
    this.log = log
  }

  /** The saved setup. Each missing or bad part has its default: no wait, no marks. */
  load(): SavedSetup {
    return this.read() ?? {waitS: null, marks: []}
  }

  /** Saves the wait and keeps the saved marks. A wait that is not a carer's choice saves nothing. */
  saveWait(n: number): boolean {
    const waitS = cleanWait(n)
    if (waitS === null) {
      this.log("Memory: wait not saved, " + n + " is not one of the choices")
      return false
    }
    const saved = this.read()
    return saved !== null && this.write({waitS, marks: saved.marks})
  }

  /** Saves the valid marks and keeps the saved wait. An empty list removes the saved marks. */
  saveMarks(marks: SavedMark[]): boolean {
    const saved = this.read()
    return saved !== null && this.write({waitS: saved.waitS, marks: cleanMarks(marks)})
  }

  /** Forgets the wait and the marks. */
  clear(): void {
    if (!this.store) return
    try {
      this.store.remove(KEY)
    } catch (e) {
      this.log("Memory: clear failed: " + e)
    }
  }

  /**
   * null = the store is missing or it failed. A save then stops, so that one failed
   * read cannot wipe the other saved part. Bad content is not a failure: it gives defaults.
   */
  private read(): SavedSetup | null {
    if (!this.store) return null
    let text: string
    try {
      text = this.store.has(KEY) ? this.store.getString(KEY) : ""
    } catch (e) {
      this.log("Memory: read failed: " + e)
      return null
    }
    if (!text) return {waitS: null, marks: []}
    try {
      // "?? {}" covers the text "null". A number or a list has neither field.
      const raw = (JSON.parse(text) ?? {}) as {waitS?: unknown; marks?: unknown}
      return {waitS: cleanWait(raw.waitS), marks: cleanMarks(raw.marks)}
    } catch (e) {
      this.log("Memory: saved setup is not valid JSON, defaults used")
      return {waitS: null, marks: []}
    }
  }

  /** true = the store took the value without an error. */
  private write(setup: SavedSetup): boolean {
    if (!this.store) return false
    try {
      this.store.putString(KEY, JSON.stringify(setup))
      return true
    } catch (e) {
      this.log("Memory: save failed: " + e)
      return false
    }
  }
}
