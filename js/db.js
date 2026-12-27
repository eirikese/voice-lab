const open = new Promise((ok, no) => {
  const r = indexedDB.open('voice-lab', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('recordings', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => {
  const db = await open;
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const getAll = () => run('recordings', 'readonly', (s) => s.getAll());
export const putRec = (r) => run('recordings', 'readwrite', (s) => s.put(r));
export const delRec = (id) => run('recordings', 'readwrite', (s) => s.delete(id));
export const kvGet = (k) => run('kv', 'readonly', (s) => s.get(k));
export const kvSet = (k, v) => run('kv', 'readwrite', (s) => s.put(v, k));
