// The parts of Firestore this backend uses, in memory. Transactions are optimistic like the real ones:
// if something they read has changed by the time they commit, they run again.
const crypto = require('node:crypto');

const isMap = (v) => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isMap(v) && isMap(out[k]) ? merge(out[k], v) : v;
  return out;
};

function fakeFirestore() {
  const docs = new Map(); // path -> data
  const versions = new Map(); // path of a document or collection -> times written
  const parent = (path) => path.slice(0, path.lastIndexOf('/'));
  const write = (path, data) => {
    if (data) docs.set(path, data); else docs.delete(path);
    for (const p of [path, parent(path)]) versions.set(p, (versions.get(p) || 0) + 1);
  };
  // Like the real one, a snapshot keeps the data of the moment it was taken
  const snapshot = (path) => {
    const data = structuredClone(docs.get(path));
    return { id: path.split('/').at(-1), exists: data !== undefined, data: () => data };
  };
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  const doc = (path) => ({
    path,
    id: path.split('/').at(-1),
    collection: (name) => collection(`${path}/${name}`),
    get: async () => { await tick(); return snapshot(path); },
    set: async (data, options) => write(path, options?.merge ? merge(docs.get(path) || {}, data) : { ...data }),
    update: async (data) => {
      if (!docs.has(path)) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
      write(path, { ...docs.get(path), ...data });
    },
    delete: async () => write(path, null),
  });
  const query = (path, filter = () => true, max = Infinity) => ({
    path,
    where: (field, op, value) => query(path, (d) => d[field] === value, max),
    limit: (n) => query(path, filter, n),
    get: async () => {
      await tick();
      const found = [...docs.keys()].filter((p) => parent(p) === path && filter(docs.get(p))).slice(0, max).map(snapshot);
      return { docs: found, size: found.length, empty: found.length === 0 };
    },
  });
  const collection = (path) => ({ ...query(path), doc: (id = crypto.randomUUID()) => doc(`${path}/${id}`) });

  return {
    collection,
    runTransaction: async (run) => {
      for (;;) {
        const read = new Map();
        const writes = [];
        const result = await run({
          get: (ref) => { read.set(ref.path, versions.get(ref.path)); return ref.get(); },
          set: (ref, ...args) => writes.push(() => ref.set(...args)),
        });
        if ([...read].some(([path, version]) => versions.get(path) !== version)) continue;
        writes.forEach((apply) => apply());
        return result;
      }
    },
  };
}

module.exports = { fakeFirestore };
