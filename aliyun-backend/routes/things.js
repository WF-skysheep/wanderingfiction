'use strict';

const { createHash } = require('node:crypto');
const { validate: isUuid } = require('uuid');
const { fail, parseInteger } = require('../wf-shared');

const PAGE_SIZE = 12;
const PHOTO_LIMIT = 600 * 1024;
const PREFIX = 'data:image/jpeg;base64,';

// Accept the browser canvas encoder's 8-bit, single-scan baseline JPEG subset.
// Do not retain APP0–APP15 (EXIF/GPS, thumbnails, XMP, ICC, etc.) or comments.
// Check marker lengths, dimensions and scan/table references before storage.
function cleanJpeg(url) {
  if (typeof url !== 'string' || !url.startsWith(PREFIX)) return null;
  const data = url.slice(PREFIX.length);
  if (data.length > PHOTO_LIMIT * 4 / 3) return null;
  const bytes = Buffer.from(data, 'base64');
  const end = bytes.length - 2;
  if (end < 4 || bytes.toString('base64') !== data ||
      bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(end) !== 0xffd9) return null;
  const output = [bytes.subarray(0, 2)];
  const quant = new Set();
  const huffman = new Set();
  const components = new Map();
  let restart = 0;
  let offset = 2;
  while (offset + 4 <= end) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const start = offset + 4;
    const next = offset + 2 + bytes.readUInt16BE(offset + 2);
    if (next < start || next > end) return null;
    const segment = bytes.subarray(start, next);
    if (marker === 0xc0) {
      const count = segment[5];
      if (components.size || ![1, 3].includes(count) || segment.length !== 6 + 3 * count ||
          segment[0] !== 8) return null;
      const height = segment.readUInt16BE(1), width = segment.readUInt16BE(3);
      if (!height || !width || height > 1600 || width > 1600) return null;
      for (let p = 6; p < segment.length; p += 3) {
        const x = segment[p + 1] >> 4, y = segment[p + 1] & 15;
        if (!x || !y || x > 4 || y > 4 || components.has(segment[p])) return null;
        components.set(segment[p], segment[p + 2]);
      }
    } else if (marker === 0xdb) {
      if (!segment.length || segment.length % 65) return null;
      for (let p = 0; p < segment.length; p += 65) {
        if (segment[p] > 3 || segment.subarray(p + 1, p + 65).includes(0)) return null;
        quant.add(segment[p]);
      }
    } else if (marker === 0xc4) {
      if (!segment.length) return null;
      for (let p = 0; p < segment.length;) {
        const table = segment[p++];
        if (![0, 1, 16, 17].includes(table) || p + 16 > segment.length) return null;
        let count = 0, slots = 1;
        for (let depth = 1; depth <= 16; depth++) {
          slots = 2 * slots - segment[p];
          if (slots < 1) return null;
          count += segment[p++];
        }
        if (!count || count > 256 || p + count > segment.length) return null;
        p += count;
        huffman.add(table);
      }
    } else if (marker === 0xdd) {
      if (segment.length !== 2) return null;
      restart = segment.readUInt16BE(0);
    } else if (marker === 0xda) {
      if (!components.size || segment[0] !== components.size ||
          segment.length !== 4 + 2 * components.size || segment.readUIntBE(segment.length - 3, 3) !== 0x003f00) return null;
      for (let p = 1; p < segment.length - 3; p += 2) {
        const id = segment[p], tables = segment[p + 1];
        if (!quant.has(components.get(id)) || !huffman.has(tables >> 4) || !huffman.has(16 + (tables & 15))) return null;
        components.delete(id);
      }
      // Within the entropy stream only stuffed FF bytes and restart markers
      // are valid. Reject hidden trailing payloads, extra scans and missing EOI.
      if (next >= end) return null;
      let sequence = 0;
      for (let p = next; p < end; p++) {
        if (bytes[p] !== 0xff) continue;
        if (bytes[++p] === 0) continue;
        if (!restart || bytes[p] !== 0xd0 + (sequence++ % 8)) return null;
      }
      output.push(bytes.subarray(offset));
      return Buffer.concat(output);
    } else if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
      offset = next;
      continue;
    } else return null;
    output.push(bytes.subarray(offset, next));
    offset = next;
  }
  return null;
}

function item(row) {
  return {
    id: row.id, label: row.label, story: row.story, byline: row.byline || '匿名',
    photo: !!row.photo, published: !!row.published, updatedAt: row.updated_at,
    ...(row.sample ? { sample: true } : {}),
  };
}

// Unlike the site's second-resolution timestamps, these are also write tokens.
// A save followed immediately by publication must never share the same token.
function versionAfter(previous) {
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
}

function registerThingRoutes(app, ctx) {
  const { db, requireAuth, requireSession, needsEmailBinding, writingWriteLimiter } = ctx;
  const base = '/wf/api/things';
  const missing = { status: 404, error: '找不到这件物品' };
  const conflict = { status: 409, error: '内容或发表状态已变化，请重新查看后再操作' };
  const columns = 'id, label, story, byline, photo IS NOT NULL AS photo, published, sample, updated_at';
  const order = ' ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?';
  const published = db.prepare('SELECT ' + columns + ' FROM things WHERE published = 1' + order);
  const owned = db.prepare('SELECT ' + columns + ' FROM things WHERE owner_id = ? AND published = ?' + order);
  const get = db.prepare('SELECT * FROM things WHERE id = ?');
  const respond = (res, result) => result.error ? fail(res, result.status, result.error) : res.json(result);

  app.get(base, (req, res) => {
    const page = req.query.page === undefined ? 1 : parseInteger(req.query.page);
    if (!page || page < 1 || page > 1000000) return fail(res, 400, '页码无效');
    const { scope = 'public' } = req.query;
    if (!['public', 'mine', 'drafts'].includes(scope)) return fail(res, 400, '请选择有效的物品范围');
    const list = () => {
      const offset = (page - 1) * PAGE_SIZE;
      const rows = scope === 'public' ? published.all(PAGE_SIZE + 1, offset)
        : owned.all(req.user.id, Number(scope === 'mine'), PAGE_SIZE + 1, offset);
      res.json({ items: rows.slice(0, PAGE_SIZE).map(item), hasMore: rows.length > PAGE_SIZE });
    };
    if (scope === 'public') return list();
    requireAuth(req, res, list);
  });

  const photoById = db.prepare(`SELECT photo, updated_at FROM things WHERE id = ? AND photo IS NOT NULL
    AND (published = 1 OR owner_id = ?)`);
  app.get(base + '/:id/photo', (req, res) => {
    const viewer = req.user && !needsEmailBinding(req.user) ? req.user.id : null;
    const row = photoById.get(req.params.id, viewer);
    // A restored draft must never show another revision's photo with old text.
    if (!row || (req.query.v !== undefined && req.query.v !== row.updated_at)) return fail(res, 404, '找不到这张照片');
    res.vary('Cookie');
    res.set('Cross-Origin-Resource-Policy', 'same-site');
    res.type('image/jpeg').end(row.photo);
  });

  const save = db.transaction((owner, body, upload, request) => {
    const { id, updatedAt } = body;
    const old = get.get(id);
    if (old && old.owner_id !== owner) return missing;
    if (old?.published) return { status: 409, error: '请先撤回，再修改私稿' };
    if (!old && updatedAt) return missing;
    if (!old && !isUuid(id)) return { status: 400, error: '物品编号无效' };
    // Only an exact retry may recover the new version after a lost response.
    // A stale partial update must never authorize a photo added in another tab.
    if (old && old.saved_request === request) return { item: item(old) };
    if (old && updatedAt !== old.updated_at) return conflict;
    const label = (body.label ?? old?.label ?? '').trim();
    const story = (body.story ?? old?.story ?? '').trim().replace(/\r\n?/g, '\n');
    const byline = (body.byline ?? old?.byline ?? '').trim() || '匿名';
    const photo = upload === undefined ? old?.photo ?? null : upload;
    if (!label && !photo) return { status: 400, error: '写一句话，或放一张照片' };
    if ([...label].length > 180 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) {
      return { status: 400, error: '请用 180 字以内的一句话介绍物品' };
    }
    if ([...story].length > 5000 || /[\p{Cc}]/u.test(story.replace(/[\t\n]/g, ''))) {
      return { status: 400, error: '故事请控制在 5000 字以内' };
    }
    if ([...byline].length > 24 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(byline)) {
      return { status: 400, error: '署名请控制在 24 字以内' };
    }
    const now = versionAfter(old?.updated_at);
    if (old) {
      db.prepare(`UPDATE things SET label=?, story=?, byline=?, photo=?, sample=0, updated_at=?,
        previous_at=NULL, saved_request=? WHERE id=?`).run(label, story, byline, photo, now, request, id);
    } else {
      db.prepare(`INSERT INTO things (id,owner_id,label,story,byline,photo,updated_at,saved_request)
        VALUES (?,?,?,?,?,?,?,?)`).run(id, owner, label, story, byline, photo, now, request);
    }
    return { item: item(get.get(id)) };
  });

  app.post(base, requireAuth, writingWriteLimiter, (req, res) => {
    const body = req.body || {};
    if (typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.id)) return fail(res, 400, '物品编号无效');
    for (const field of ['label', 'story', 'byline', 'photo', 'updatedAt']) {
      if (body[field] !== undefined && typeof body[field] !== 'string') return fail(res, 400, '请检查物品内容');
    }
    let photo;
    if (body.photo === '') photo = null;
    else if (body.photo !== undefined) {
      if (body.photo.length > PREFIX.length + PHOTO_LIMIT * 4 / 3) return fail(res, 413, '照片不能超过 600 KiB');
      photo = cleanJpeg(body.photo);
      if (!photo) return fail(res, 400, '请重新选择照片，使用长边不超过 1600 像素的 JPEG');
    }
    const fingerprint = createHash('sha256').update(JSON.stringify([
      body.updatedAt, body.label, body.story, body.byline, photo !== undefined,
    ])).update(photo || '').digest('hex');
    respond(res, save.immediate(req.user.id, body, photo, fingerprint));
  });

  const change = db.transaction((id, owner, action, expected) => {
    const current = get.get(id);
    if (!current && action === 'remove') return { ok: true };
    if (!current || current.owner_id !== owner) return missing;
    if (action === 'remove') {
      if (current.published || expected !== current.updated_at) return conflict;
      db.prepare('DELETE FROM things WHERE id = ?').run(id);
      return { ok: true };
    }
    const publish = Number(action === 'publish');
    // Replay only the last completed transition. An old publish request must
    // not make an object public again after its author withdraws it.
    if (current.published === publish) {
      return current.previous_at === expected ? { item: item(current) } : conflict;
    }
    if (expected !== current.updated_at) return conflict;
    db.prepare('UPDATE things SET published=?, previous_at=updated_at, updated_at=?, saved_request=NULL WHERE id=?')
      .run(publish, versionAfter(current.updated_at), id);
    return { item: item(get.get(id)) };
  });
  for (const action of ['publish', 'withdraw', 'remove']) {
    const auth = action === 'publish' ? requireAuth : requireSession;
    app.post(base + '/:id/' + action, auth, writingWriteLimiter, (req, res) => {
      const expected = req.body?.updatedAt;
      if (typeof expected !== 'string' || !expected) return fail(res, 400, '缺少物品版本，请重新查看');
      respond(res, change.immediate(req.params.id, req.user.id, action, expected));
    });
  }
}

module.exports = { registerThingRoutes };
