// Speicher: alles liegt im Browser (localStorage); die Synchronisation (sync.js) gleicht mit Firestore ab.
// Jeder Charakter und jeder eigene Bibliothekseintrag ist ein eigenes Dokument mit updatedAt;
// beim Abgleich gewinnt der neuere Stand. Gelöschtes bleibt als { deleted: true } stehen,
// damit die Löschung auch auf anderen Geräten ankommt.

const KEY = 'heldenbogen.v1';
const listeners = new Set();
let pushHook = null;

const empty = () => ({ characters: {}, library: {}, activeId: null, settings: {} });
let state = empty();

export function load() {
  try { state = { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { state = empty(); }
  return state;
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.error('Speichern fehlgeschlagen', e); }
}
const emit = (why) => listeners.forEach((fn) => fn(why));
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const setPushHook = (fn) => { pushHook = fn; };

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export const characters = () => Object.values(state.characters).filter((c) => !c.deleted)
  .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
export const getCharacter = (id) => (state.characters[id] && !state.characters[id].deleted ? state.characters[id] : null);
export const active = () => getCharacter(state.activeId) || characters()[0] || null;
export function setActive(id) { state.activeId = id; persist(); emit('active'); }

export const libraryEntries = (kind) => Object.values(state.library).filter((e) => !e.deleted && (!kind || e.kind === kind))
  .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
export const settings = () => state.settings;
export function setSetting(k, v) { state.settings[k] = v; persist(); emit('settings'); }

// Ändert einen Charakter über eine Funktion und speichert sofort
export function updateCharacter(id, fn, why = 'change') {
  const c = state.characters[id];
  if (!c) return;
  fn(c);
  c.updatedAt = Date.now();
  persist();
  emit(why);
  pushHook?.('characters', id, c);
}
export function putCharacter(c) {
  c.id = c.id || uid();
  c.updatedAt = Date.now();
  state.characters[c.id] = c;
  persist(); emit('change');
  pushHook?.('characters', c.id, c);
  return c;
}
export function deleteCharacter(id) {
  state.characters[id] = { id, deleted: true, updatedAt: Date.now() };
  if (state.activeId === id) state.activeId = null;
  persist(); emit('change');
  pushHook?.('characters', id, state.characters[id]);
}
export function putLibrary(entry) {
  entry.id = entry.id || uid();
  entry.updatedAt = Date.now();
  state.library[entry.id] = entry;
  persist(); emit('change');
  pushHook?.('library', entry.id, entry);
  return entry;
}
export function deleteLibrary(id) {
  state.library[id] = { id, deleted: true, updatedAt: Date.now() };
  persist(); emit('change');
  pushHook?.('library', id, state.library[id]);
}

// Vom Server kommender Stand: nur übernehmen, wenn er neuer ist
export function mergeRemote(kind, doc) {
  const local = state[kind][doc.id];
  if (local && (local.updatedAt || 0) >= (doc.updatedAt || 0)) return false;
  state[kind][doc.id] = doc;
  persist(); emit('remote');
  return true;
}
export const allDocs = (kind) => Object.values(state[kind]);

// ---------- Sicherung als Datei ----------
export function exportData() {
  return JSON.stringify({ app: 'heldenbogen', version: 1, exportedAt: new Date().toISOString(), characters: state.characters, library: state.library }, null, 1);
}
// Nimmt eine Sicherung oder eine einzelne Charakterdatei an. Gibt die Anzahl übernommener Einträge zurück.
export function importData(text) {
  const data = JSON.parse(text);
  let n = 0;
  const take = (kind, doc) => {
    if (!doc?.id) return;
    const local = state[kind][doc.id];
    if (local && (local.updatedAt || 0) > (doc.updatedAt || 0)) return;
    doc.updatedAt = Date.now();
    state[kind][doc.id] = doc;
    pushHook?.(kind, doc.id, doc);
    n++;
  };
  if (data.app === 'heldenbogen' && data.characters) {
    Object.values(data.characters).forEach((c) => take('characters', c));
    Object.values(data.library || {}).forEach((e) => take('library', e));
  } else if (data.kind === 'character' || data.abilities) {
    take('characters', data);
    (data.libraryEntries || []).forEach((e) => take('library', e));
    delete data.libraryEntries;
    state.activeId = data.id;
  } else throw new Error('Unbekanntes Dateiformat');
  persist(); emit('change');
  return n;
}
