import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';

const KINDS = ['timeline', 'profile', 'letter', 'song', 'place', 'bucket', 'quiz', 'countdown', 'joke', 'future', 'surprise', 'clip', 'chat', 'event', 'fav', 'favcat'];
const SAFE = /^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i;

export default function items(app, { supabase, auth, upload, bucket, uploadOne, removeFiles, signedFileUrl, wrap, check }) {
  const out = row => ({
    ...row.data,
    id: Number(row.id),
    kind: row.kind,
    photo: row.photo || '',
    created_by: row.created_by,
    created_at: row.created_at,
  });
  const parse = body => {
    let data = {};
    try { data = JSON.parse(body.data || '{}'); } catch {}
    const result = {};
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      for (const [key, value] of Object.entries(data).slice(0, 30)) {
        if (['string', 'boolean', 'number'].includes(typeof value)) result[key] = typeof value === 'string' ? value.slice(0, 5000) : value;
      }
    }
    return result;
  };
  const get = id => check(supabase.from('items').select('*').eq('id', id).maybeSingle());
  const getSetting = async key => {
    const row = await check(supabase.from('settings').select('value').eq('key', key).maybeSingle());
    return row?.value || '';
  };
  const setSetting = (key, value) => check(supabase.from('settings').upsert({ key, value: String(value) }, { onConflict: 'key' }));

  app.get('/api/items/:kind', auth, wrap(async (req, res) => {
    const kind = req.params.kind;
    if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
    if (kind === 'surprise' && await getSetting('surpriseHash') && !req.session.surprise) {
      return res.status(403).json({ error: 'Locked. Enter the passcode.' });
    }
    const rows = await check(supabase.from('items').select('*').eq('kind', kind).order('id', { ascending: false }));
    res.json(rows.map(out));
  }));

  app.post('/api/items/:kind', auth, upload.single('photo'), wrap(async (req, res) => {
    const kind = req.params.kind;
    if (!KINDS.includes(kind)) { if (req.file?.path) await import('node:fs/promises').then(fs => fs.rm(req.file.path, { force: true })); return res.status(404).json({ error: 'Unknown section.' }); }
    const photo = req.file ? await uploadOne(req.file) : '';
    try {
      const row = await check(supabase.from('items').insert({ kind, data: parse(req.body), photo, created_by: req.session.user }).select('*').single());
      res.json(out(row));
    } catch (error) {
      if (photo) await removeFiles([photo]);
      throw error;
    }
  }));

  app.put('/api/items/:id', auth, upload.single('photo'), wrap(async (req, res) => {
    const old = await get(req.params.id);
    if (!old) { if (req.file?.path) await import('node:fs/promises').then(fs => fs.rm(req.file.path, { force: true })); return res.status(404).json({ error: 'Not found.' }); }
    let photo = old.photo || '';
    const newPhoto = req.file ? await uploadOne(req.file) : '';
    if (newPhoto) photo = newPhoto;
    else if (req.body.removePhoto === '1') photo = '';
    try {
      const updated = await check(supabase.from('items').update({ data: parse(req.body), photo }).eq('id', old.id).select('*').single());
      if (photo !== (old.photo || '') && old.photo) await removeFiles([old.photo]);
      res.json(out(updated));
    } catch (error) {
      if (newPhoto) await removeFiles([newPhoto]);
      throw error;
    }
  }));

  app.delete('/api/items/:id', auth, wrap(async (req, res) => {
    const old = await get(req.params.id);
    if (!old) return res.status(404).json({ error: 'Not found.' });
    await check(supabase.from('items').delete().eq('id', old.id));
    if (old.photo) await removeFiles([old.photo]);
    res.json({ ok: true });
  }));

  // Sharing is token-protected and read-only. Only files belonging to selected
  // memories/entries are exposed, using short-lived signed URLs from private storage.
  const DEFCATS = { places: ['Favorite Places', '📍'], foods: ['Favorite Foods', '🍜'], colors: ['Favorite Colors', '🎨'] };
  const shareOk = async token => {
    const [enabled, savedToken] = await Promise.all([getSetting('shareEnabled'), getSetting('shareToken')]);
    if (enabled !== '1' || !savedToken || typeof token !== 'string') return false;
    const a = Buffer.from(token); const b = Buffer.from(savedToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const byKind = async kind => {
    const rows = await check(supabase.from('items').select('*').eq('kind', kind));
    return rows.map(out);
  };
  const selected = async () => {
    let selection = {};
    try { selection = JSON.parse(await getSetting('shareSel') || '{}'); } catch {}
    const ids = (value) => Array.isArray(value) ? value.map(Number) : [];
    const memoryIds = ids(selection.memories);
    const memoriesAll = memoryIds.length ? await check(supabase.from('memories').select('*').in('id', memoryIds)) : [];
    const memories = memoriesAll.map(m => ({ ...m, id: Number(m.id), photos: Array.isArray(m.photos) ? m.photos : [] }));
    const timelineAll = selection.timeline?.length ? await byKind('timeline') : [];
    const timelines = timelineAll.filter(item => ids(selection.timeline).includes(item.id)).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const profiles = selection.profiles ? await byKind('profile') : [];
    const favcatItems = await byKind('favcat');
    const favcats = [
      ...Object.keys(DEFCATS).filter(key => Array.isArray(selection.favcats) && selection.favcats.includes(key)).map(key => ({ key, name: DEFCATS[key][0], icon: DEFCATS[key][1] })),
      ...favcatItems.filter(item => Array.isArray(selection.favcats) && selection.favcats.includes(`c${item.id}`)).map(item => ({ key: `c${item.id}`, name: item.name, icon: item.icon || '⭐', description: item.description || '' })),
    ];
    const allFavs = favcats.length ? await byKind('fav') : [];
    const favs = allFavs.filter(item => favcats.some(category => category.key === item.cat));
    const files = new Set([
      ...memories.flatMap(memory => memory.photos),
      ...[...timelines, ...profiles, ...favs].map(item => item.photo).filter(Boolean),
    ]);
    return { memories, timeline: timelines, profiles, favcats, favs, files };
  };

  app.get('/api/share', auth, wrap(async (req, res) => {
    let selection = {};
    try { selection = JSON.parse(await getSetting('shareSel') || '{}'); } catch {}
    res.json({ enabled: (await getSetting('shareEnabled')) === '1', token: await getSetting('shareToken'), sel: selection });
  }));
  app.put('/api/share', auth, wrap(async (req, res) => {
    const body = req.body || {};
    if (body.sel) {
      const ids = value => Array.isArray(value) ? value.map(Number).filter(Number.isInteger) : [];
      await setSetting('shareSel', JSON.stringify({
        memories: ids(body.sel.memories),
        timeline: ids(body.sel.timeline),
        favcats: Array.isArray(body.sel.favcats) ? body.sel.favcats.filter(value => /^(places|foods|colors|c\d+)$/.test(value)) : [],
        profiles: !!body.sel.profiles,
      }));
    }
    const currentToken = await getSetting('shareToken');
    if (body.regenerate || (body.enabled && !currentToken)) await setSetting('shareToken', crypto.randomBytes(24).toString('base64url'));
    if (typeof body.enabled === 'boolean') await setSetting('shareEnabled', body.enabled ? '1' : '0');
    res.json({ ok: true });
  }));
  const publicRateLimit = rateLimit({ windowMs: 60e3, max: 120 });
  app.get('/api/public/:token', publicRateLimit, wrap(async (req, res) => {
    if (!await shareOk(req.params.token)) return res.status(404).json({ error: 'Not available.' });
    const { files, ...data } = await selected();
    res.json(data);
  }));
  app.get('/api/public/:token/photo/:file', publicRateLimit, wrap(async (req, res) => {
    if (!SAFE.test(req.params.file) || !await shareOk(req.params.token)) return res.status(404).end();
    const data = await selected();
    if (!data.files.has(req.params.file)) return res.status(404).end();
    const url = await signedFileUrl(req.params.file, 3600);
    if (!url) return res.status(404).end();
    res.redirect(302, url);
  }));

  // Optional passcode for the Surprise page (stored only as a bcrypt hash).
  app.get('/api/surprise/status', auth, wrap(async (req, res) => {
    const hash = await getSetting('surpriseHash');
    res.json({ hasPasscode: !!hash, unlocked: !hash || !!req.session.surprise });
  }));
  app.post('/api/surprise/unlock', auth, wrap(async (req, res) => {
    const hash = await getSetting('surpriseHash');
    if (!hash || bcrypt.compareSync(String(req.body.passcode || ''), hash)) {
      req.session.surprise = true;
      return res.json({ ok: true });
    }
    res.status(401).json({ error: 'Wrong passcode.' });
  }));
  app.put('/api/surprise/passcode', auth, wrap(async (req, res) => {
    const passcode = String(req.body.passcode || '');
    if (passcode && passcode.length < 4) return res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
    await setSetting('surpriseHash', passcode ? bcrypt.hashSync(passcode, 12) : '');
    req.session.surprise = true;
    res.json({ ok: true });
  }));

  // JSON backup contains structured records and object keys. Files themselves
  // stay in the private Supabase bucket; use the Supabase dashboard to back them up.
  app.get('/api/backup', auth, wrap(async (req, res) => {
    const [settings, memories, entries] = await Promise.all([
      check(supabase.from('settings').select('*')),
      check(supabase.from('memories').select('*')),
      check(supabase.from('items').select('*')),
    ]);
    res.setHeader('Content-Disposition', `attachment; filename="our-little-universe-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({ app: 'our-little-universe', version: 2, exported: new Date().toISOString(), settings, memories, items: entries });
  }));
  app.post('/api/restore', auth, wrap(async (req, res) => {
    const backup = req.body;
    const bad = message => res.status(400).json({ error: `Invalid backup: ${message}` });
    if (backup?.app !== 'our-little-universe' || ![backup.settings, backup.memories, backup.items].every(Array.isArray)) return bad('wrong format.');
    const backupPhotos = memory => {
      if (Array.isArray(memory.photos)) return memory.photos;
      try { return JSON.parse(memory.photos || '[]'); } catch { return null; }
    };
    const backupData = entry => {
      if (entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data)) return entry.data;
      try { return JSON.parse(entry.data || '{}'); } catch { return null; }
    };
    for (const memory of backup.memories) {
      const photos = backupPhotos(memory);
      if (!memory.title || !/^\d{4}-\d{2}-\d{2}$/.test(memory.date) || !Array.isArray(photos) || !photos.every(file => SAFE.test(file))) return bad('a memory is malformed.');
    }
    for (const entry of backup.items) {
      if (!backupData(entry) || !KINDS.includes(entry.kind) || (entry.photo && !SAFE.test(entry.photo))) return bad('an item is malformed.');
    }
    try {
      await check(supabase.from('memories').delete().neq('id', 0));
      await check(supabase.from('items').delete().neq('id', 0));
      const settingRows = backup.settings.map(row => ({ key: String(row.key), value: String(row.value ?? '') }));
      if (settingRows.length) {
        await check(supabase.from('settings').delete().in('key', settingRows.map(row => row.key)));
        await check(supabase.from('settings').upsert(settingRows, { onConflict: 'key' }));
      }
      if (backup.memories.length) await check(supabase.from('memories').upsert(backup.memories.map(memory => ({
        id: Number(memory.id), title: String(memory.title), date: memory.date, time: String(memory.time || ''),
        description: String(memory.description || ''), category: String(memory.category || 'Other'),
        location: String(memory.location || ''), tags: String(memory.tags || ''), photos: backupPhotos(memory),
        created_by: String(memory.created_by || 'James'), created_at: memory.created_at || new Date().toISOString(),
      })), { onConflict: 'id' }));
      if (backup.items.length) await check(supabase.from('items').upsert(backup.items.map(entry => ({
        id: Number(entry.id), kind: entry.kind, data: backupData(entry), photo: entry.photo || '',
        created_by: String(entry.created_by || 'James'), created_at: entry.created_at || new Date().toISOString(),
      })), { onConflict: 'id' }));
      await check(supabase.rpc('sync_olu_sequences'));
      res.json({ ok: true });
    } catch (error) {
      console.error('Restore failed:', error);
      res.status(500).json({ error: 'Restore could not be completed. Check the server logs and your backup before trying again.' });
    }
  }));
}
