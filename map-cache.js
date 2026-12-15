// Cache complete microscopic density fields. Bump the key version when the
// particle dynamics, brake projection, sampling rule or cell reconstruction changes.
const DensityMapCache = (() => {
  const recent = new Map();
  const maxFieldBytes = 2 * 1024 * 1024; // Covers 601 times × 768 cells in Float32.
  let connection;

  function key(p, cells, N) {
    return JSON.stringify(["ftl-density-v1", N, cells, p.L, p.rho, p.tau,
      p.freeSpeed, p.criticalDensity, p.transitionWidth, p.hesitation,
      p.N, p.brakedCars, p.brakeFraction, p.dt, p.sampleEvery, p.endTime]);
  }

  function valid(field, length) {
    return field instanceof Float32Array && field.length === length && length > 0 &&
      field.byteLength <= maxFieldBytes && field.every(rho => Number.isFinite(rho) && rho > 0);
  }

  function remember(id, field) {
    recent.delete(id);
    recent.set(id, field);
    if (recent.size > 4) recent.delete(recent.keys().next().value);
  }

  function database() {
    if (connection) return connection;
    connection = new Promise(resolve => {
      if (!globalThis.indexedDB) { resolve(null); return; }
      const request = indexedDB.open("stop-and-go-waves-density", 1);
      request.onupgradeneeded = () => {
        const fields = request.result.createObjectStore("fields");
        fields.createIndex("written", "written");
      };
      let blocked = false;
      request.onblocked = () => { blocked = true; resolve(null); };
      request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        resolve(db);
      };
    }).catch(() => null);
    return connection;
  }

  async function get(id, length) {
    const cached = recent.get(id);
    if (cached && cached.length === length) {
      remember(id, cached);
      return cached.slice();
    }
    try {
      const db = await database();
      if (!db) return null;
      const field = await new Promise((resolve, reject) => {
        const tx = db.transaction("fields");
        const request = tx.objectStore("fields").get(id);
        tx.oncomplete = () => resolve(request.result?.field);
        tx.onabort = () => reject(tx.error);
      });
      if (!valid(field, length)) return null;
      remember(id, field);
      return field.slice();
    } catch {
      return null;
    }
  }

  async function put(id, field) {
    if (!valid(field, field?.length)) return;
    // The caller may transfer its array to a worker while the database opens.
    const snapshot = field.slice();
    remember(id, snapshot);
    try {
      const db = await database();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction("fields", "readwrite");
        const fields = tx.objectStore("fields");
        fields.put({field:snapshot, written:Date.now()}, id);
        const keys = fields.index("written").getAllKeys();
        keys.onsuccess = () => {
          const excess = keys.result.length - 12;
          if (excess > 0) {
            const oldest = keys.result.filter(k => k !== id).slice(0, excess);
            for (const k of oldest) fields.delete(k);
          }
        };
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      // Private browsing, storage limits and disabled storage leave the memory cache usable.
    }
  }

  return {key, get, put};
})();
if (typeof module !== "undefined" && module.exports) module.exports = DensityMapCache;
