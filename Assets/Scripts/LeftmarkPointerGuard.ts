/**
 * LeftmarkPointerGuard: hides InteractionKit's pointer disc in normal use (brief: nothing else shows).
 * A pointer shows only while setup is open or while it is on a mark or a button.
 * Uses InteractionKit's own visibility suppression. Targeting and pinches do not change.
 * Pure (no Lens Studio import), Node-tested in tests/LeftmarkPointerGuard.test.mjs.
 */

/** The part of InteractionKit's InteractorCursor that the guard needs. */
export interface PointerCursor {
  interactor: {currentInteractable: unknown} | null
  acquireVisibilitySuppression(): {release(): void}
}

export class PointerGuard {
  private getCursors: () => PointerCursor[]
  private cursors: PointerCursor[] = []
  /** Active suppression per cursor, null while that cursor may show. */
  private leases: ({release(): void} | null)[] = []

  constructor(getCursors: () => PointerCursor[]) {
    this.getCursors = getCursors
  }

  /** Call once per frame. */
  update(setupOpen: boolean): void {
    // InteractionKit makes its cursors at Lens start, all at once, maybe after the first call.
    if (this.cursors.length === 0) {
      this.cursors = this.getCursors()
      this.leases = this.cursors.map(() => null)
    }
    for (let i = 0; i < this.cursors.length; i++) {
      const it = this.cursors[i].interactor
      const show = setupOpen || (!!it && !!it.currentInteractable)
      const lease = this.leases[i]
      if (show && lease) {
        lease.release()
        this.leases[i] = null
      } else if (!show && !lease) {
        this.leases[i] = this.cursors[i].acquireVisibilitySuppression()
      }
    }
  }
}
