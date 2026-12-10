import { createSavedListManager } from './account-core.js';

const SDK_VERSION = '10.14.1';
const FIREBASE_CDN = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
const catalogIds = window.orbitTitles.map(title => title.id);
const guestStorage = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) };

function friendlyError(error) {
  const code = error?.code || '';
  const messages = {
    'auth/email-already-in-use': 'That email already has an account. Try signing in instead.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password': 'Choose a password with at least 6 characters.',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/user-not-found': 'Email or password is incorrect.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/too-many-requests': 'Too many attempts. Wait a little and try again.',
    'auth/network-request-failed': 'Network problem. Check your connection and try again.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled in Firebase yet.',
    'auth/unauthorized-domain': 'This website domain is not authorized in Firebase Authentication settings.',
    'permission-denied': 'Firebase denied access. Check that the Firestore rules were published and your email is verified.',
    'unavailable': 'Firebase is temporarily unavailable. Check your connection and retry.',
  };
  return messages[code] || 'That did not work. Check your connection and Firebase setup, then try again.';
}

function validFirebaseConfig(config) {
  return config && typeof config === 'object' &&
    ['apiKey', 'authDomain', 'projectId', 'appId'].every(key => typeof config[key] === 'string' && config[key].trim() && !/REPLACE|YOUR_PROJECT|PASTE/i.test(config[key]));
}

export async function initOrbitAccounts() {
  let firebase = null;
  let configReady = false;
  let actionMessage = '';
  let actionError = false;
  let listeners = [];
  let currentUser = null;
  let readFromCloud = async () => { throw new Error('Firebase not connected'); };
  let saveToCloud = async () => { throw new Error('Firebase not connected'); };
  let deleteFromCloud = async () => { throw new Error('Firebase not connected'); };
  const manager = createSavedListManager({
    storage: guestStorage,
    catalogIds,
    readUserSaved: uid => readFromCloud(uid),
    putUserSaved: (uid, id) => saveToCloud(uid, id),
    deleteUserSaved: (uid, id) => deleteFromCloud(uid, id),
    onChange: () => { actionMessage = ''; actionError = false; emit(); },
  });
  function getState() {
    const state = manager.getState();
    return { ...state, configReady, message: actionMessage || state.message || '', error: actionMessage ? actionError : state.error, actionBusy: false };
  }
  function emit() { listeners.forEach(fn => fn(getState())); }
  function say(message, isError = false) { actionMessage = message; actionError = isError; emit(); }

  try {
    const response = await fetch('./firebase-config.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Firebase config file is not available');
    const config = await response.json();
    if (!validFirebaseConfig(config)) throw new Error('Firebase config still has placeholders');
    const [appSdk, authSdk, storeSdk] = await Promise.all([
      import(`${FIREBASE_CDN}/firebase-app.js`),
      import(`${FIREBASE_CDN}/firebase-auth.js`),
      import(`${FIREBASE_CDN}/firebase-firestore.js`),
    ]);
    const app = appSdk.getApps().find(item => item.name === 'orbit-device-test') || appSdk.initializeApp(config, 'orbit-device-test');
    const auth = authSdk.getAuth(app);
    await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
    const db = storeSdk.getFirestore(app);
    const savedCollection = uid => storeSdk.collection(db, 'users', uid, 'saved');
    readFromCloud = async uid => {
      // Each query is constrained to valid document IDs so the Firestore rules can authorize it.
      // Firestore's `in` query limit is 30 values; the catalogue currently has 70 IDs.
      const ids = catalogIds;
      const chunks = [];
      for (let index = 0; index < ids.length; index += 30) chunks.push(ids.slice(index, index + 30));
      const snapshots = await Promise.all(chunks.map(chunk => storeSdk.getDocsFromServer(
        storeSdk.query(savedCollection(uid), storeSdk.where(storeSdk.documentId(), 'in', chunk))
      )));
      return snapshots.flatMap(snapshot => snapshot.docs.map(item => item.id));
    };
    saveToCloud = async (uid, id) => storeSdk.setDoc(storeSdk.doc(db, 'users', uid, 'saved', id), { animeId: id, createdAt: storeSdk.serverTimestamp() });
    deleteFromCloud = async (uid, id) => storeSdk.deleteDoc(storeSdk.doc(db, 'users', uid, 'saved', id));
    firebase = { authSdk, storeSdk, auth, db };
    configReady = true;
    authSdk.onAuthStateChanged(auth, user => {
      currentUser = user || null;
      actionMessage = '';
      void manager.setSession(user || null);
    });
  } catch (error) {
    configReady = false;
    const message = /placeholder|config file/i.test(error?.message || '')
      ? 'Accounts are not connected yet. Guest saves still work on this device.'
      : 'Could not connect to Firebase. Guest saves still work on this device; check setup or connection.';
    say(message, true);
  }

  const api = {
    getState,
    subscribe(fn) { listeners.push(fn); fn(getState()); return () => { listeners = listeners.filter(x => x !== fn); }; },
    toggleSaved(id) { return manager.toggle(id); },
    async signup(email, password) {
      if (!firebase) return say('Accounts are not connected yet.', true);
      let user;
      try {
        const result = await firebase.authSdk.createUserWithEmailAndPassword(firebase.auth, email.trim(), password);
        user = result.user;
      } catch (error) { say(friendlyError(error), true); return; }
      try {
        await firebase.authSdk.sendEmailVerification(user);
        say('Account created. Open the verification email, then return here and tap I’ve verified — refresh.');
      } catch (error) {
        say('Your account was created, but the verification email could not be sent. Tap Resend verification email. ' + friendlyError(error), true);
      }
    },
    async login(email, password) {
      if (!firebase) return say('Accounts are not connected yet.', true);
      try { await firebase.authSdk.signInWithEmailAndPassword(firebase.auth, email.trim(), password); say('Signed in.'); }
      catch (error) { say(friendlyError(error), true); }
    },
    async logout() {
      if (!firebase) return;
      try { await firebase.authSdk.signOut(firebase.auth); currentUser = null; say('Signed out. Your guest list is still on this device.'); }
      catch (error) { say(friendlyError(error), true); }
    },
    async resetPassword(email) {
      if (!firebase) return say('Accounts are not connected yet.', true);
      if (!email.trim()) return say('Enter your email address first.', true);
      try { await firebase.authSdk.sendPasswordResetEmail(firebase.auth, email.trim()); say('If an account exists for that email, a password-reset link has been sent.'); }
      catch (error) { say(friendlyError(error), true); }
    },
    async resendVerification() {
      if (!firebase || !currentUser) return;
      try { await firebase.authSdk.sendEmailVerification(currentUser); say('Verification email sent. Check your inbox and spam folder.'); }
      catch (error) { say(friendlyError(error), true); }
    },
    async refreshVerification() {
      if (!firebase || !currentUser) return;
      try {
        await firebase.authSdk.reload(currentUser);
        await firebase.authSdk.getIdToken(currentUser, true);
        currentUser = firebase.auth.currentUser || currentUser;
        await manager.setSession(currentUser);
        if (!currentUser.emailVerified) {
          say('Email is not verified yet. Use the link in your inbox, then try again.');
        } else if (manager.getState().error) {
          say('Email verified, but your cloud list could not load. Tap Retry cloud sync.', true);
        } else {
          say('Email verified. Your cloud list is ready.');
        }
      } catch (error) { say(friendlyError(error), true); }
    },
    async retrySync() {
      if (currentUser) { actionMessage = ''; await manager.setSession(currentUser); }
    },
  };
  emit();
  return api;
}
