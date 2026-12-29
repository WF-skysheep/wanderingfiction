// IndexedDB is the durable outbox. The server revision is independent of the
// local revision so an acknowledgement never replaces a newer keystroke.
(() => {
  'use strict';
  window.WF_STUDIO_SYNC = ({ site, owner, database, read, summary, changed, canPull }) => {
    const base = site.getApiBases()[0] + '/wf/api/studio';
    const { pick } = window.WF_STUDIO_ARCHIVE;
    const local = id => read('works', 'get', [owner, id]);
    const live = () => owner === site.currentAccount() && navigator.onLine;
    const errors = new Map(), timers = new Map(), uploads = new Map();
    let remote, unavailable = false, generation = 0;
    async function request(path, method = 'GET', data) {
      if (!live()) throw Error('offline');
      const body = data && JSON.stringify(data);
      if (body && new Blob([body]).size > 4194304) throw Error('large');
      const res = await site.accountFetch(base + path, {
        method, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20000),
        ...(body && { body, headers: { 'Content-Type':'application/json' }, keepalive:body.length < 15000 }),
      });
      if (res.status === 413) throw Error('large');
      const value = await res.json();
      if (owner !== site.currentAccount() || !res.ok) throw Error(value.code || 'offline');
      return value;
    }
    // Compare inside the write transaction, even when a second tab has already
    // checked the work or received the same response.
    function change(id, update) {
      return new Promise((resolve, reject) => {
        const tx = database.transaction(['works', 'index', 'versions'], 'readwrite');
        const works = tx.objectStore('works'), index = tx.objectStore('index');
        const current = works.get([owner, id]);
        let result;
        current.onsuccess = () => {
          const next = update(current.result);
          if (next === undefined) { result = current.result; return; }
          if (next === null) {
            works.delete([owner, id]);
            index.delete([owner, id]);
            tx.objectStore('versions').delete(IDBKeyRange.bound([owner,id,0], [owner,id,Number.MAX_SAFE_INTEGER]));
            return;
          }
          result = next;
          works.put(next);
          index.put({ owner, ...summary(next) });
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
      });
    }

    function merge(records) {
      if (!remote) return records;
      const all = new Map(remote);
      for (const item of records) {
        if (!item.cloud || item.pending || !all.has(item.id)) all.set(item.id, item);
      }
      return Array.from(all.values());
    }
    async function refresh() {
      const token = ++generation;
      const index = await read('index', 'getAll', IDBKeyRange.bound([owner, ''], [owner, '\uffff']));
      try {
        const { works } = await request('');
        if (token !== generation) return;
        remote = new Map(works.map(item => [item.id, { ...item, cloud:true }]));
        unavailable = false;
        for (const row of index) {
          if (!row.cloud || row.pending || remote.has(row.id) || !canPull(row.id)) continue;
          // Only purge a clean cached copy that predates this successful listing.
          const remaining = await change(row.id, old => {
            if (canPull(row.id) && old?.cloud?.version === row.version && !old.cloud.pending) return null;
          });
          if (!remaining) changed(row.id, null);
        }
      } catch { if (token === generation) unavailable = true; }
      for (const row of index) if (row.pending && !errors.has(row.id)) schedule(row.id);
    }
    async function open(id) {
      const cached = await local(id);
      const latest = remote?.get(id);
      if (!latest || cached && (!cached.cloud || cached.cloud.pending || cached.cloud.version === latest.version)) return cached;
      try {
        const { entry } = await request('/' + id);
        if (!entry) {
          unavailable = true;
          return cached;
        }
        const draft = pick(entry.draft, true);
        return await change(id, old => {
          if (!canPull(id) || old?.revision !== cached?.revision || old?.cloud?.pending) return;
          return {
            ...draft, id, owner, updatedAt:entry.updatedAt, revision:(old?.revision || 0) + 1,
            snapshot:old?.snapshot || entry.updatedAt, labels:old?.labels || {}, syncedVersions:old?.syncedVersions,
            cloud:{ version:entry.version },
          };
        });
      } catch {
        unavailable = true;
        return cached;
      }
    }
    function schedule(id) {
      if (errors.get(id) === 'STUDIO_CHANGED') return;
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => flush(id), 620));
    }
    async function send(id) {
      try {
        while (true) {
          const draft = await local(id);
          if (!draft?.cloud?.pending) {
            errors.delete(id);
            if (draft) changed(id, draft);
            return true;
          }
          const { version, pending, label } = draft.cloud;
          const ack = await request('/' + id, 'PUT', { ifVersion:version, label, draft:pick(draft) });
          const saved = await change(id, current => {
            if (current?.cloud?.version !== version) return;
            current.cloud.version = ack.version;
            if (label && draft.snapshot) {
              const times = { ...current.syncedVersions, [draft.snapshot]:ack.updatedAt };
              current.syncedVersions = Object.fromEntries(Object.entries(times).slice(-10));
            }
            if (current.cloud.pending === pending) {
              current.cloud = { version:ack.version };
              current.updatedAt = ack.updatedAt;
            }
            return current;
          });
          generation++;
          errors.delete(id);
          if (!saved) return false;
          remote?.set(id, summary(saved));
          changed(id, saved);
          if (!saved.cloud.pending) return true;
        }
      } catch (error) {
        errors.set(id, error.message);
        changed(id);
        return false;
      }
    }
    function flush(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      if (errors.get(id) === 'STUDIO_CHANGED') return Promise.resolve(false);
      if (!uploads.has(id)) uploads.set(id, send(id).finally(() => uploads.delete(id)));
      return uploads.get(id);
    }
    async function discard(draft) {
      const id = draft.id;
      const uploaded = await flush(id);
      if (!uploaded && errors.get(id) !== 'large') return false;
      const current = await local(id);
      if (!current || current.revision !== draft.revision) throw Error('conflict');
      try {
        // An oversized local import may have never reached the server.
        if (!uploaded && !current.cloud.version) {
          if ((await request('/' + id)).entry) throw Error('STUDIO_CHANGED');
        } else await request('/' + id, 'DELETE', { ifVersion:current.cloud.version });
        errors.delete(id);
        generation++;
        remote?.delete(id);
        return true;
      } catch (error) {
        errors.set(id, error.message);
        changed(id);
        return false;
      }
    }
    function retry() {
      for (const [id, reason] of errors) if (reason !== 'STUDIO_CHANGED' && reason !== 'large') flush(id);
    }
    return { refresh, merge, open, schedule, flush, discard, retry, errors,
      get busy() { return timers.size > 0 || uploads.size > 0; },
      get unavailable() { return unavailable; },
      versions:async id => (await request('/' + id + '/versions')).versions,
      version:async (id, at) => pick((await request('/' + id + '/versions/' + at)).draft, true),
      flushAll:() => Promise.all([...new Set([...timers.keys(), ...uploads.keys()])].map(flush)),
    };
  };
})();
