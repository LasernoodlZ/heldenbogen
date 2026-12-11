// Synchronisation über Firebase: Anmeldung mit Google, Daten unter users/{uid}/characters und users/{uid}/library.
// Firestore puffert Schreibvorgänge offline (persistenter Cache) und reicht sie nach, sobald wieder Netz da ist.
import { firebaseConfig } from './firebase-config.js';
import * as store from './store.js';

const V = '13.5.0';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

let fb = null; // geladene Module
let auth = null;
let db = null;
let user = null;
let unsubs = [];
let status = 'aus';
const statusListeners = new Set();

const setStatus = (s, detail = '') => { status = s; statusListeners.forEach((fn) => fn(s, detail, user)); };
export const onStatus = (fn) => { statusListeners.add(fn); fn(status, '', user); return () => statusListeners.delete(fn); };
export const currentUser = () => user;

// Firestore nimmt kein undefined an
const clean = (o) => JSON.parse(JSON.stringify(o));

export async function init() {
  if (!firebaseConfig?.apiKey) { setStatus('aus'); return; }
  setStatus('lädt');
  try {
    const [appM, authM, fsM] = await Promise.all([
      import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`),
    ]);
    fb = { ...appM, ...authM, ...fsM };
    const app = fb.initializeApp(firebaseConfig);
    auth = fb.getAuth(app);
    try {
      db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) });
    } catch {
      db = fb.getFirestore(app);
    }
    fb.getRedirectResult(auth).catch(() => {});
    fb.onAuthStateChanged(auth, (u) => {
      user = u;
      stop();
      if (u) start(); else setStatus('abgemeldet');
    });
  } catch (e) {
    console.warn('Firebase nicht erreichbar', e);
    setStatus('offline', 'Synchronisation lädt, sobald wieder Netz da ist.');
  }
}

export async function signIn() {
  if (!auth) throw new Error('Synchronisation ist noch nicht geladen.');
  const provider = new fb.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await fb.signInWithPopup(auth, provider);
  } catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
      await fb.signInWithRedirect(auth, provider);
    } else throw e;
  }
}
export async function signOut() { if (auth) await fb.signOut(auth); }

function stop() { unsubs.forEach((u) => u()); unsubs = []; store.setPushHook(null); }

function start() {
  setStatus('synchronisiert…');
  const base = ['users', user.uid];
  const pending = new Map();
  let timer = null;

  const flush = () => {
    timer = null;
    for (const [key, doc] of pending) {
      const [kind, id] = key.split('/');
      fb.setDoc(fb.doc(db, ...base, kind, id), clean(doc))
        .then(() => setStatus('synchron'))
        .catch((e) => setStatus('fehler', e.message));
    }
    pending.clear();
  };
  store.setPushHook((kind, id, doc) => {
    pending.set(`${kind}/${id}`, doc);
    setStatus('speichert…');
    if (!timer) timer = setTimeout(flush, 600);
  });

  for (const kind of ['characters', 'library']) {
    let first = true;
    const unsub = fb.onSnapshot(fb.collection(db, ...base, kind), { includeMetadataChanges: true }, (snap) => {
      const remote = new Map();
      snap.docChanges().forEach((ch) => {
        if (ch.type === 'removed') return;
        const data = ch.doc.data();
        remote.set(ch.doc.id, data);
        if (!snap.metadata.hasPendingWrites) store.mergeRemote(kind, { ...data, id: ch.doc.id });
      });
      // Erst mit dem echten Serverstand vergleichen, nicht mit dem Offline-Cache
      if (first && !snap.metadata.fromCache) {
        first = false;
        // Lokal neuere oder nur lokal vorhandene Einträge hochladen
        const known = new Map(snap.docs.map((d) => [d.id, d.data()]));
        for (const doc of store.allDocs(kind)) {
          const r = known.get(doc.id);
          if (!r || (r.updatedAt || 0) < (doc.updatedAt || 0)) {
            pending.set(`${kind}/${doc.id}`, doc);
          }
        }
        if (pending.size && !timer) timer = setTimeout(flush, 100);
      }
      setStatus(snap.metadata.fromCache ? 'offline' : 'synchron');
    }, (e) => setStatus('fehler', e.message));
    unsubs.push(unsub);
  }
}
