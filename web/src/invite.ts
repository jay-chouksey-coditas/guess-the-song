/**
 * Sign-in leaves the site, and what follows `#` does not come back with it: the room
 * of an invite link waits in this tab's storage.
 */
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'room';

/** Reading `sessionStorage` itself can throw, so it is fetched inside each `try`. */
const tabStorage = (): Kept => sessionStorage;

/** An empty code leaves what is there: a failed sign-in comes back without one. */
export function rememberRoom(code: string, storage = tabStorage) {
  if (!code) return;
  try {
    storage().setItem(KEY, code);
  } catch {
    // Storage is refused: the player opens the invite link again.
  }
}

/** The remembered code, forgotten as it is read; '' when there is none. */
export function recallRoom(storage = tabStorage): string {
  try {
    const kept = storage().getItem(KEY) ?? '';
    storage().removeItem(KEY);
    return /^[A-Z0-9]{6}$/.test(kept) ? kept : '';
  } catch {
    return '';
  }
}
