// Private, browser-only recovery for unfinished entries. An account draft
// and an unsubmitted edit of that draft have distinct lifetimes.
(() => {
  'use strict';
  let connection;
  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const start = indexedDB.open('wf_things_v1', 1);
        start.onupgradeneeded = () => {
          const records = start.result.createObjectStore('records', { keyPath: ['owner', 'slot'] });
          records.createIndex('owner', 'owner');
          start.result.createObjectStore('photos');
        };
        start.onblocked = start.onerror = () => reject(Error('暂时无法使用本机存储'));
        start.onsuccess = () => {
          const db = start.result;
          db.onversionchange = () => { db.close(); connection = null; };
          resolve(db);
        };
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }
  async function run(owner, mode, operation) {
    if (!owner || owner === 'guest' || owner !== window.WF_SITE_CONFIG.currentAccount()) throw Error('账号尚未确认');
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['records', 'photos'], mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || Error('本机存储被中断'));
      operation(tx.objectStore('records'), tx.objectStore('photos'), value => { result = value; });
    });
  }
  async function list(owner) {
    const items = await run(owner, 'readonly', (records, _, done) => {
      const req = records.index('owner').getAll(owner);
      req.onsuccess = () => done(req.result);
    });
    return items.sort((a, b) => b.at - a.at);
  }
  function read(owner, slot) {
    return run(owner, 'readonly', (records, photos, done) => {
      const current = records.get([owner, slot]);
      current.onsuccess = () => {
        const item = current.result;
        if (!item || !item.newPhoto) return done(item);
        const picture = photos.get([owner, slot]);
        picture.onsuccess = () => done(picture.result ? { ...item, photo: picture.result } : null);
      };
    });
  }
  function edit(owner, item) {
    let slot = item?.slot || crypto.randomUUID();
    let revision = item?.revision;
    let image = item?.photo;
    let chain = Promise.resolve();
    const commit = async data => {
      const next = await run(owner, 'readwrite', (records, photos, done) => {
        const current = records.get([owner, slot]);
        current.onsuccess = () => {
          const changed = current.result?.revision !== revision;
          if (!data) {
            // A save in one tab must not discard another tab's newer edits.
            if (!changed && current.result) {
              records.delete([owner, slot]);
              photos.delete([owner, slot]);
            }
            return done(null);
          }
          const key = changed ? crypto.randomUUID() : slot;
          const id = [owner, key];
          const { photo, ...fields } = data;
          if (photo && (changed || photo !== image)) photos.put(photo, id);
          if (!photo && current.result?.newPhoto && !changed) photos.delete(id);
          const row = {
            ...fields, owner, slot: key, at: Date.now(), revision: crypto.randomUUID(),
            newPhoto: !!photo, photo: photo === '' ? '' : undefined,
          };
          records.put(row);
          done(row);
        };
      });
      slot = next?.slot || crypto.randomUUID();
      revision = next?.revision;
      image = data?.photo;
      return next;
    };
    return data => {
      chain = chain.catch(() => {}).then(() => commit(data));
      return chain;
    };
  }
  window.WF_THING_DRAFTS = { list, read, edit };
})();
