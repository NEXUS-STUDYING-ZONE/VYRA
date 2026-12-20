/* IndexedDB persistence. Records are stored as JSON STRINGS and validated before every write, so a corrupted
   serialisation can never replace the last valid save (a put() either fully succeeds or leaves the old record). */
const DB = 'vyra-studio', VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('IndexedDB is not available in this browser'));
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('autosave')) db.createObjectStore('autosave', { keyPath: 'slot' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('Could not open the Studio database'));
    r.onblocked = () => rej(new Error('Studio database is blocked by another tab'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function tx(store, mode, fn) {
  const db = await open();
  const t = db.transaction(store, mode);
  const done = new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('transaction aborted')); });
  const out = await fn(t.objectStore(store));
  await done;
  return out;
}

export function validateJSON(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { throw new Error('Serialised project is not valid JSON'); }
  if (!d || d.format !== 'vyra-studio' || !d.scene) throw new Error('Serialised project is missing required data');
  return d;
}

export const newId = () => 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export async function saveProject(id, name, data) {
  const json = JSON.stringify(data);
  validateJSON(json);
  const rec = { id, name, updatedAt: Date.now(), size: json.length, json };
  await tx('projects', 'readwrite', s => wrap(s.put(rec)));
  return rec;
}
export async function loadProject(id) {
  const rec = await tx('projects', 'readonly', s => wrap(s.get(id)));
  if (!rec) throw new Error('Project not found');
  return { ...rec, data: validateJSON(rec.json) };
}
export async function listProjects() {
  const all = await tx('projects', 'readonly', s => wrap(s.getAll()));
  return all.map(({ id, name, updatedAt, size }) => ({ id, name, updatedAt, size })).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function deleteProject(id) { await tx('projects', 'readwrite', s => wrap(s.delete(id))); }

export async function saveAutosave(id, name, data, baseSavedAt) {
  const json = JSON.stringify(data);
  validateJSON(json);
  await tx('autosave', 'readwrite', s => wrap(s.put({ slot: 'current', id, name, savedAt: Date.now(), baseSavedAt: baseSavedAt || 0, json })));
}
export async function loadAutosave() {
  const rec = await tx('autosave', 'readonly', s => wrap(s.get('current')));
  if (!rec) return null;
  try { return { ...rec, data: validateJSON(rec.json) }; } catch (_) { return null; }   // a corrupt autosave is ignored, never fatal
}
export async function clearAutosave() { await tx('autosave', 'readwrite', s => wrap(s.delete('current'))); }
