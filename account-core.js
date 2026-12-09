/* Account-safe saved-list state machine. No Firebase imports here so it can be unit-tested. */
export const GUEST_KEY = 'orbit_device_test_guest_saved';

export function createSavedListManager({
  storage = globalThis.localStorage,
  catalogIds,
  readUserSaved,
  putUserSaved,
  deleteUserSaved,
  onChange = () => {},
}) {
  const allowed = new Set(catalogIds);
  let version = 0;
  let user = null;
  let guestLoadError = false;
  let saved = readGuest();
  let state = { user: null, verified: false, loading: false, pending: false, saved: [...saved], mode: 'guest', message: guestLoadError ? 'Could not read this device’s saved list. It was not overwritten.' : '', error: guestLoadError };

  function readGuest() {
    guestLoadError = false;
    try {
      const raw = storage?.getItem(GUEST_KEY);
      const parsed = JSON.parse(raw || '[]');
      if (!Array.isArray(parsed)) { guestLoadError = true; return []; }
      const clean = [...new Set(parsed.filter(id => typeof id === 'string' && allowed.has(id)))];
      if (parsed.some(id => typeof id !== 'string' || !allowed.has(id))) guestLoadError = true;
      return clean;
    } catch { guestLoadError = true; return []; }
  }
  function publish(patch = {}) {
    state = { ...state, ...patch };
    onChange({ ...state, saved: [...state.saved] });
  }
  function getState() { return { ...state, saved: [...state.saved] }; }

  async function setSession(nextUser) {
    const myVersion = ++version;
    const previousUid = user?.uid || null;
    const previousSaved = [...saved];
    user = nextUser && typeof nextUser.uid === 'string' ? nextUser : null;
    if (!user) {
      saved = readGuest();
      publish({ user: null, verified: false, loading: false, pending: false, saved: [...saved], mode: 'guest', error: guestLoadError,
        message: guestLoadError ? 'Could not read this device’s saved list. It was not overwritten.' : '' });
      return;
    }
    const verified = nextUser.emailVerified === true;
    saved = verified && previousUid === nextUser.uid ? previousSaved : [];
    publish({ user: { uid: nextUser.uid, email: nextUser.email || '' }, verified, loading: verified, pending: false, saved: [...saved], mode: 'account', error: false,
      message: verified ? 'Loading your cloud list…' : 'Verify your email before loading or changing your cloud list. Your guest list is unchanged.' });
    if (!verified) return;
    try {
      const remote = await readUserSaved(nextUser.uid);
      if (myVersion !== version || user?.uid !== nextUser.uid) return;
      saved = [...new Set((Array.isArray(remote) ? remote : []).filter(id => typeof id === 'string' && allowed.has(id)))];
      publish({ saved: [...saved], loading: false, error: false, message: '' });
    } catch {
      if (myVersion !== version || user?.uid !== nextUser.uid) return;
      publish({ saved: [...saved], loading: false, error: true, message: 'Could not load your cloud list. Check your connection and try again; nothing was replaced.' });
    }
  }

  async function toggle(id) {
    if (!allowed.has(id)) {
      publish({ error: true, message: 'That title is not in the catalogue, so it was not saved.' });
      return false;
    }
    if (state.loading || state.pending) return false;
    if (!user) {
      if (guestLoadError) {
        publish({ error: true, message: 'Could not safely read the device list. It was not overwritten; browser storage needs attention.' });
        return false;
      }
      const next = saved.includes(id) ? saved.filter(x => x !== id) : [...saved, id];
      try {
        if (!storage || typeof storage.setItem !== 'function') throw new Error('storage unavailable');
        storage.setItem(GUEST_KEY, JSON.stringify(next));
      } catch {
        publish({ error: true, message: 'Could not save on this device. Browser storage is unavailable; your list was not changed.' });
        return false;
      }
      saved = next;
      publish({ saved: [...saved], error: false, message: '' });
      return true;
    }
    if (user.emailVerified !== true) {
      publish({ error: true, message: 'Verify your email before changing the cloud list. Your guest list was not touched.' });
      return false;
    }
    const uid = user.uid;
    const myVersion = version;
    const removing = saved.includes(id);
    publish({ pending: true, error: false, message: removing ? 'Removing from your cloud list…' : 'Saving to your cloud list…' });
    try {
      if (removing) await deleteUserSaved(uid, id);
      else await putUserSaved(uid, id);
      if (myVersion !== version || user?.uid !== uid) return false;
      saved = removing ? saved.filter(x => x !== id) : [...saved, id];
      publish({ saved: [...saved], pending: false, error: false, message: 'Cloud list synced.' });
      return true;
    } catch {
      if (myVersion !== version || user?.uid !== uid) return false;
      publish({ pending: false, error: true, message: 'Could not sync that change. Your list was not changed; check your connection and retry.' });
      return false;
    }
  }

  return { setSession, toggle, getState, subscribe: onChange };
}
