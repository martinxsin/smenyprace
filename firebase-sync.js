/**
 * Synchronizace sdíleného plánu služeb přes Firebase Authentication (Google) + Cloud Firestore.
 *
 * - Dokument v databázi: workspaces/hlavni
 * - Veřejný firebaseConfig je určený pro klientskou aplikaci; přístup chrání
 *   Firestore Security Rules (whitelist povolených Google účtů na serveru).
 * - Každá změna se ukládá okamžitě do localStorage a s krátkým zpožděním (600 ms) do cloudu.
 */

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDLpMwseOHewvplrlmNQl859mpU7rn7z-w',
  authDomain: 'jitkasmeny.firebaseapp.com',
  projectId: 'jitkasmeny',
  storageBucket: 'jitkasmeny.firebasestorage.app',
  messagingSenderId: '419836103074',
  appId: '1:419836103074:web:95529775240565398c8afb',
  measurementId: 'G-FYY7WZNZ9K'
};

const CLOUD_COLLECTION = 'workspaces';
const CLOUD_DOC_ID = 'hlavni';

const CloudSync = (() => {
  const clientId = 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubSnapshot = null;
  let hasWriteAccess = false;
  let saveDebounceTimer = null;
  let lastSerializedSent = '';
  let hooks = {
    getState: null,
    onRemoteState: null,
    onStatusChange: null
  };

  function emitStatus(kind, text, email = '') {
    if (hooks.onStatusChange) {
      hooks.onStatusChange({ kind, text, email, signedIn: Boolean(currentUser), hasWriteAccess });
    }
  }

  function init(callbacks) {
    hooks = { ...hooks, ...callbacks };

    if (typeof firebase === 'undefined' || !firebase.initializeApp) {
      emitStatus('offline', 'Lokálně v prohlížeči');
      return;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      auth = firebase.auth();
      db = firebase.firestore();

      // Zpracování případného redirect přihlášení na mobilu
      auth.getRedirectResult().catch((err) => {
        if (err && err.code) {
          console.warn('Firebase redirect auth error:', err);
          emitStatus('error', formatAuthError(err));
        }
      });

      auth.onAuthStateChanged((user) => {
        detachListener();
        currentUser = user || null;
        hasWriteAccess = false;

        if (!currentUser) {
          emitStatus('signed_out', 'Uloženo v prohlížeči');
          return;
        }

        emitStatus('connecting', 'Připojuji k databázi…', currentUser.email || '');
        connectWorkspace();
      });
    } catch (err) {
      console.error('Chyba inicializace Firebase:', err);
      emitStatus('error', 'Chyba připojení k Firebase');
    }
  }

  function detachListener() {
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
    clearTimeout(saveDebounceTimer);
  }

  function connectWorkspace() {
    if (!db || !currentUser) return;
    const docRef = db.collection(CLOUD_COLLECTION).doc(CLOUD_DOC_ID);
    let initialLoadHandled = false;

    unsubSnapshot = docRef.onSnapshot(
      (snap) => {
        hasWriteAccess = true;

        if (!snap.exists) {
          // První přihlášení do prázdné databáze – nahrajeme aktuální lokální stav do cloudu
          initialLoadHandled = true;
          const localState = hooks.getState ? hooks.getState() : null;
          if (localState) {
            pushNow(localState);
          } else {
            emitStatus('synced', 'Synchronizováno', currentUser.email || '');
          }
          return;
        }

        const data = snap.data() || {};
        // Ignorovat vlastní zpětné echo zápisu z tohoto panelu
        if (initialLoadHandled && data.clientId === clientId) {
          emitStatus('synced', 'Uloženo v cloudu ✓', currentUser.email || '');
          return;
        }

        initialLoadHandled = true;
        if (typeof data.payload === 'string' && data.payload.trim() !== '') {
          try {
            const remoteState = JSON.parse(data.payload);
            if (remoteState && remoteState.months && remoteState.employees && remoteState.settings) {
              lastSerializedSent = data.payload;
              if (hooks.onRemoteState) {
                hooks.onRemoteState(remoteState, data.updatedBy || '');
              }
            }
          } catch (e) {
            console.error('Neplatný JSON v cloudu:', e);
          }
        }
        emitStatus('synced', 'Synchronizováno', currentUser.email || '');
      },
      (err) => {
        hasWriteAccess = false;
        console.warn('Firestore listener error:', err);
        if (err && err.code === 'permission-denied') {
          emitStatus(
            'denied',
            `Účet ${currentUser.email || ''} nemá přístup (přidej ho do Firestore Rules)`,
            currentUser.email || ''
          );
        } else {
          emitStatus('error', 'Chyba synchronizace (data zůstávají lokálně)', currentUser.email || '');
        }
      }
    );
  }

  function scheduleSave(stateObj) {
    if (!db || !currentUser || !hasWriteAccess) return;
    const serialized = JSON.stringify(stateObj);
    if (serialized === lastSerializedSent) return;

    emitStatus('saving', 'Ukládám do cloudu…', currentUser.email || '');
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
      pushNow(stateObj);
    }, 600);
  }

  function pushNow(stateObj) {
    if (!db || !currentUser || !hasWriteAccess) return;
    const serialized = JSON.stringify(stateObj);
    lastSerializedSent = serialized;

    const docRef = db.collection(CLOUD_COLLECTION).doc(CLOUD_DOC_ID);
    docRef
      .set({
        payload: serialized,
        updatedBy: currentUser.email || currentUser.uid,
        clientId,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      })
      .then(() => {
        emitStatus('synced', 'Uloženo v cloudu ✓', currentUser.email || '');
      })
      .catch((err) => {
        console.error('Chyba zápisu do Firestore:', err);
        if (err && err.code === 'permission-denied') {
          hasWriteAccess = false;
          emitStatus(
            'denied',
            `Účet ${currentUser.email || ''} nemá právo zápisu`,
            currentUser.email || ''
          );
        } else {
          emitStatus('error', 'Uloženo lokálně (cloud nedostupný)', currentUser.email || '');
        }
      });
  }

  function signIn() {
    if (!auth) {
      alert('Firebase není načtený – zkontroluj připojení k internetu.');
      return;
    }
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    auth.signInWithPopup(provider).catch((err) => {
      if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
        auth.signInWithRedirect(provider);
      } else if (err && err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
        alert('Přihlášení se nezdařilo: ' + formatAuthError(err));
      }
    });
  }

  function signOut() {
    if (!auth) return;
    detachListener();
    auth.signOut().catch((err) => console.error('Chyba odhlášení:', err));
  }

  function formatAuthError(err) {
    const code = err && err.code ? err.code : '';
    if (code === 'auth/unauthorized-domain') {
      return 'Doména není povolená ve Firebase (Authentication → Settings → Authorized domains → přidej martinxsin.github.io).';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Ve Firebase ještě není zapnuté přihlášení přes Google (Authentication → Sign-in method → Google).';
    }
    return (err && err.message) || 'Neznámá chyba přihlášení.';
  }

  return {
    init,
    scheduleSave,
    signIn,
    signOut,
    isSignedIn: () => Boolean(currentUser),
    hasAccess: () => hasWriteAccess
  };
})();
