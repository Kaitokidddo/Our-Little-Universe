import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
const KINDS = ['timeline', 'profile', 'letter', 'song', 'place', 'bucket', 'quiz', 'countdown', 'joke', 'future', 'surprise', 'clip', 'chat', 'event', 'fav', 'favcat'];
const SAFE = /^[\w.-]+$/;
export default function items(app, db, auth, upload, UPLOADS) {
  db.exec(`CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', photo TEXT DEFAULT '', created_by TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  const out = r => ({ ...JSON.parse(r.data), id: Number(r.id), kind: r.kind, photo: r.photo, created_by: r.created_by, created_at: r.created_at });
  const parse = b => {
    let d = {}; try { d = JSON.parse(b.data || '{}'); } catch {}
    const o = {}; if (d && typeof d === 'object' && !Array.isArray(d))
      for (const [k, v] of Object.entries(d).slice(0, 30)) if (['string', 'boolean', 'number'].includes(typeof v)) o[k] = typeof v === 'string' ? v.slice(0, 5000) : v;
    return o;
  };
  const rm = p => p && fs.rm(path.join(UPLOADS, p), () => {});
  const hashOf = () => db.prepare("SELECT value FROM settings WHERE key='surpriseHash'").get()?.value || '';
  const get = id => db.prepare('SELECT * FROM items WHERE id=?').get(id);

  app.get('/api/items/:kind', auth, (req, res) => {
    if (!KINDS.includes(req.params.kind)) return res.status(404).json({ error: 'Unknown section.' });
    if (req.params.kind === 'surprise' && hashOf() && !req.session.surprise) return res.status(403).json({ error: 'Locked. Enter the passcode.' });
    res.json(db.prepare('SELECT * FROM items WHERE kind=? ORDER BY id DESC').all(req.params.kind).map(out));
  });
  app.post('/api/items/:kind', auth, upload.single('photo'), (req, res) => {
    if (!KINDS.includes(req.params.kind)) return res.status(404).json({ error: 'Unknown section.' });
    const r = db.prepare('INSERT INTO items(kind,data,photo,created_by) VALUES(?,?,?,?)').run(req.params.kind, JSON.stringify(parse(req.body)), req.file?.filename || '', req.session.user);
    res.json(out(get(r.lastInsertRowid)));
  });
  app.put('/api/items/:id', auth, upload.single('photo'), (req, res) => {
    const old = get(req.params.id);
    if (!old) return res.status(404).json({ error: 'Not found.' });
    let photo = old.photo;
    if (req.file) { rm(old.photo); photo = req.file.filename; } else if (req.body.removePhoto === '1') { rm(old.photo); photo = ''; }
    db.prepare('UPDATE items SET data=?, photo=? WHERE id=?').run(JSON.stringify(parse(req.body)), photo, old.id);
    res.json(out(get(old.id)));
  });
  app.delete('/api/items/:id', auth, (req, res) => {
    const old = get(req.params.id);
    if (!old) return res.status(404).json({ error: 'Not found.' });
    rm(old.photo); db.prepare('DELETE FROM items WHERE id=?').run(old.id); res.json({ ok: true });
  });

  // ---- Sharing: public, read-only, token-protected. Only explicitly selected content is ever returned. ----
  const setting = k => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value || '';
  const setSetting = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
  const DEFCATS = { places: ['Favorite Places', '📍'], foods: ['Favorite Foods', '🍜'], colors: ['Favorite Colors', '🎨'] };
  const shareOk = t => { const tok = setting('shareToken'); if (setting('shareEnabled') !== '1' || !tok || typeof t !== 'string') return false; const a = Buffer.from(t), b = Buffer.from(tok); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const shared = () => {
    let sel = {}; try { sel = JSON.parse(setting('shareSel') || '{}'); } catch {}
    const has = (a, v) => Array.isArray(a) && a.includes(v), byKind = k => db.prepare('SELECT * FROM items WHERE kind=?').all(k).map(out);
    const memories = db.prepare('SELECT * FROM memories ORDER BY date DESC').all().filter(m => has(sel.memories, Number(m.id))).map(m => ({ id: Number(m.id), title: m.title, date: m.date, time: m.time, description: m.description, category: m.category, location: m.location, tags: m.tags, photos: JSON.parse(m.photos), created_by: m.created_by }));
    const timeline = byKind('timeline').filter(i => has(sel.timeline, i.id)).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const profiles = sel.profiles ? byKind('profile') : [];
    const favcats = [...Object.keys(DEFCATS).filter(k => has(sel.favcats, k)).map(k => ({ key: k, name: DEFCATS[k][0], icon: DEFCATS[k][1] })), ...byKind('favcat').filter(c => has(sel.favcats, 'c' + c.id)).map(c => ({ key: 'c' + c.id, name: c.name, icon: c.icon || '⭐', description: c.description || '' }))];
    const favs = byKind('fav').filter(f => favcats.some(c => c.key === f.cat));
    const files = new Set([...memories.flatMap(m => m.photos), ...[...timeline, ...profiles, ...favs].map(i => i.photo).filter(Boolean)]);
    return { memories, timeline, profiles, favcats, favs, files };
  };
  app.get('/api/share', auth, (req, res) => { let sel = {}; try { sel = JSON.parse(setting('shareSel') || '{}'); } catch {} res.json({ enabled: setting('shareEnabled') === '1', token: setting('shareToken'), sel }); });
  app.put('/api/share', auth, (req, res) => {
    const b = req.body || {};
    if (b.sel) {
      const ids = a => Array.isArray(a) ? a.map(Number).filter(Number.isInteger) : [];
      setSetting('shareSel', JSON.stringify({ memories: ids(b.sel.memories), timeline: ids(b.sel.timeline), favcats: Array.isArray(b.sel.favcats) ? b.sel.favcats.filter(x => /^(places|foods|colors|c\d+)$/.test(x)) : [], profiles: !!b.sel.profiles }));
    }
    if (b.regenerate || (b.enabled && !setting('shareToken'))) setSetting('shareToken', crypto.randomBytes(24).toString('base64url'));
    if (typeof b.enabled === 'boolean') setSetting('shareEnabled', b.enabled ? '1' : '0');
    res.json({ ok: true });
  });
  const pub = rateLimit({ windowMs: 60e3, max: 120 });
  app.get('/api/public/:token', pub, (req, res) => { if (!shareOk(req.params.token)) return res.status(404).json({ error: 'Not available.' }); const { files, ...d } = shared(); res.json(d); });
  app.get('/api/public/:token/photo/:file', pub, (req, res) => {
    if (!shareOk(req.params.token) || !SAFE.test(req.params.file) || !shared().files.has(req.params.file)) return res.status(404).end();
    res.sendFile(path.join(UPLOADS, req.params.file));
  });

  // Optional passcode for the Surprise page (stored only as a bcrypt hash)
  app.get('/api/surprise/status', auth, (req, res) => res.json({ hasPasscode: !!hashOf(), unlocked: !hashOf() || !!req.session.surprise }));
  app.post('/api/surprise/unlock', auth, (req, res) => {
    const h = hashOf();
    if (!h || bcrypt.compareSync(String(req.body.passcode || ''), h)) { req.session.surprise = true; return res.json({ ok: true }); }
    res.status(401).json({ error: 'Wrong passcode.' });
  });
  app.put('/api/surprise/passcode', auth, (req, res) => {
    const p = String(req.body.passcode || '');
    if (p && p.length < 4) return res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
    db.prepare("INSERT INTO settings(key,value) VALUES('surpriseHash',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(p ? bcrypt.hashSync(p, 12) : '');
    req.session.surprise = true; res.json({ ok: true });
  });

  // Backup = text data only (memories, items, settings). Photo files stay in DATA_DIR/uploads (copy that folder too).
  app.get('/api/backup', auth, (req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="our-little-universe-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({ app: 'our-little-universe', version: 1, exported: new Date().toISOString(), settings: db.prepare("SELECT * FROM settings WHERE key='startDate'").all(), memories: db.prepare('SELECT * FROM memories').all(), items: db.prepare('SELECT * FROM items').all() });
  });
  app.post('/api/restore', auth, (req, res) => {
    const b = req.body, bad = m => res.status(400).json({ error: 'Invalid backup: ' + m });
    if (b?.app !== 'our-little-universe' || ![b.settings, b.memories, b.items].every(Array.isArray)) return bad('wrong format.');
    for (const m of b.memories) { let ph; try { ph = JSON.parse(m.photos); } catch { return bad('bad photos field.'); }
      if (!m.title || !/^\d{4}-\d{2}-\d{2}$/.test(m.date) || !Array.isArray(ph) || !ph.every(p => SAFE.test(p))) return bad('a memory is malformed.'); }
    for (const i of b.items) { try { JSON.parse(i.data); } catch { return bad('bad item data.'); }
      if (!KINDS.includes(i.kind) || (i.photo && !SAFE.test(i.photo))) return bad('an item is malformed.'); }
    try {
      db.exec('BEGIN');
      db.exec("DELETE FROM memories; DELETE FROM items; DELETE FROM settings WHERE key='startDate';");
      for (const s of b.settings) if (s.key === 'startDate') db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('startDate', String(s.value || ''));
      for (const m of b.memories) db.prepare('INSERT INTO memories(id,title,date,time,description,category,location,tags,photos,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(Number(m.id), String(m.title), m.date, String(m.time || ''), String(m.description || ''), String(m.category || 'Other'), String(m.location || ''), String(m.tags || ''), m.photos, String(m.created_by || 'James'), String(m.created_at || ''));
      for (const i of b.items) db.prepare('INSERT INTO items(id,kind,data,photo,created_by,created_at) VALUES(?,?,?,?,?,?)').run(Number(i.id), i.kind, i.data, i.photo || '', String(i.created_by || 'James'), String(i.created_at || ''));
      db.exec('COMMIT'); res.json({ ok: true });
    } catch (e) { try { db.exec('ROLLBACK'); } catch {} res.status(500).json({ error: 'Restore failed; nothing was changed.' }); }
  });
}
