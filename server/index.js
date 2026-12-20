import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { createClient } from './supabase.js';
import items from './items.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prod = process.env.NODE_ENV === 'production';
const requiredEnv = ['SESSION_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
const missingEnv = requiredEnv.filter(key => !process.env[key]);
if (missingEnv.length) {
  console.error(`Missing required environment variable(s): ${missingEnv.join(', ')}`);
  process.exit(1);
}

const BUCKET = process.env.SUPABASE_BUCKET || 'olu-media';
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(cookieSession({
  name: 'olu',
  secret: process.env.SESSION_SECRET,
  httpOnly: true,
  sameSite: 'lax',
  secure: prod,
  maxAge: 30 * 864e5,
}));

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const auth = (req, res, next) => req.session?.user ? next() : res.status(401).json({ error: 'Please log in.' });
const USERS = {
  james: { name: 'James', hash: process.env.JAMES_HASH || '' },
  meng: { name: 'Meng', hash: process.env.MENG_HASH || '' },
};

async function check(result) {
  const response = await result;
  if (response.error) throw response.error;
  return response.data;
}

async function seedAccounts() {
  const rows = Object.entries(USERS)
    .filter(([, user]) => user.hash)
    .map(([account, user]) => ({ account, password_hash: user.hash }));
  if (rows.length) {
    // Do not overwrite passwords changed inside the app on later deploys.
    await check(supabase.from('account_passwords').upsert(rows, { onConflict: 'account', ignoreDuplicates: true }));
  }
  const saved = await check(supabase.from('account_passwords').select('account'));
  const missing = Object.keys(USERS).filter(account => !saved.some(row => row.account === account));
  if (missing.length) throw new Error(`No password hash is stored for ${missing.join(' and ')}. Add JAMES_HASH and MENG_HASH in Render Environment, or migrate your existing account password records first.`);
}

async function passwordHashFor(account) {
  const row = await check(supabase.from('account_passwords').select('password_hash').eq('account', account).maybeSingle());
  return row?.password_hash || USERS[account]?.hash || '';
}

const tempUploadDir = path.join(os.tmpdir(), `olu-uploads-${process.pid}`);
fs.mkdirSync(tempUploadDir, { recursive: true });
const fileStorage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, tempUploadDir),
  filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
});
const upload = multer({
  storage: fileStorage,
  limits: { fileSize: 50 * 1024 * 1024, files: 12 },
  fileFilter: (req, file, cb) => {
    const isImage = /^image\/(jpeg|png|gif|webp)$/.test(file.mimetype);
    const isVideo = req.originalUrl.startsWith('/api/items') && /^video\/(mp4|webm|quicktime)$/.test(file.mimetype);
    cb(isImage || isVideo ? null : new Error('Unsupported file type. Use JPG, PNG, GIF, WebP, MP4, WebM, or MOV.'), isImage || isVideo);
  },
});

const safeObjectKey = value => typeof value === 'string' && /^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(value);
const extensionFor = file => {
  const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
  return ext && ext.length <= 10 ? ext : (file.mimetype === 'image/webp' ? '.webp' : file.mimetype === 'video/mp4' ? '.mp4' : '.bin');
};

async function uploadOne(file) {
  const key = `${crypto.randomUUID()}${extensionFor(file)}`;
  try {
    const body = file.buffer || (file.path ? await fs.promises.readFile(file.path) : null);
    if (!body) throw new Error('The uploaded file could not be read.');
    const { error } = await supabase.storage.from(BUCKET).upload(key, body, {
      contentType: file.mimetype,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) throw error;
    return key;
  } finally {
    if (file.path) await fs.promises.rm(file.path, { force: true }).catch(() => {});
  }
}

async function discardTempUploads(files = []) {
  for (const file of files) if (file.path) await fs.promises.rm(file.path, { force: true }).catch(() => {});
}

async function uploadMany(files = []) {
  const uploaded = [];
  try {
    for (const file of files) uploaded.push(await uploadOne(file));
    return uploaded;
  } catch (error) {
    if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded).catch(() => {});
    for (const file of files) if (file.path) await fs.promises.rm(file.path, { force: true }).catch(() => {});
    throw error;
  }
}

async function removeFiles(keys = []) {
  const safe = [...new Set(keys.filter(safeObjectKey))];
  if (!safe.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(safe);
  if (error) console.error('Supabase file cleanup failed:', error.message);
}

async function signedFileUrl(key, expiresIn = 900) {
  if (!safeObjectKey(key)) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(key, expiresIn);
  if (error) throw error;
  return data?.signedUrl || null;
}

app.post('/api/login', rateLimit({ windowMs: 15 * 60e3, max: 10, message: { error: 'Too many attempts. Try again in 15 minutes.' } }), wrap(async (req, res) => {
  const account = String(req.body.account || '').toLowerCase();
  const user = USERS[account];
  const hash = await passwordHashFor(account);
  if (!user || !hash || !bcrypt.compareSync(String(req.body.password || ''), hash)) {
    return res.status(401).json({ error: 'Invalid account or password.' });
  }
  req.session.user = user.name;
  res.json({ user: user.name });
}));

app.post('/api/change-password', auth, rateLimit({ windowMs: 15 * 60e3, max: 5, message: { error: 'Too many password changes. Try again later.' } }), wrap(async (req, res) => {
  const account = String(req.session.user || '').toLowerCase();
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const currentHash = await passwordHashFor(account);
  if (!currentHash || !bcrypt.compareSync(currentPassword, currentHash)) {
    return res.status(401).json({ error: 'Your current password is incorrect.' });
  }
  if (newPassword.length < 10) return res.status(400).json({ error: 'Use at least 10 characters for your new password.' });
  if (Buffer.byteLength(newPassword, 'utf8') > 72) return res.status(400).json({ error: 'Your new password is too long. Use no more than 72 UTF-8 bytes.' });
  if (newPassword === currentPassword) return res.status(400).json({ error: 'Choose a password different from your current one.' });
  const nextHash = bcrypt.hashSync(newPassword, 12);
  await check(supabase.from('account_passwords').upsert({ account, password_hash: nextHash, updated_at: new Date().toISOString() }, { onConflict: 'account' }));
  res.json({ ok: true, message: 'Password changed successfully.' });
}));

app.post('/api/logout', (req, res) => { req.session = null; res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ user: req.session?.user || null }));

app.get('/api/settings', auth, wrap(async (req, res) => {
  const row = await check(supabase.from('settings').select('key,value').eq('key', 'startDate').maybeSingle());
  res.json(row ? { [row.key]: row.value } : {});
}));
app.put('/api/settings', auth, wrap(async (req, res) => {
  const startDate = req.body?.startDate;
  if (startDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return res.status(400).json({ error: 'Invalid date.' });
  await check(supabase.from('settings').upsert({ key: 'startDate', value: String(startDate || '') }, { onConflict: 'key' }));
  res.json({ ok: true });
}));

// App media remains private in Supabase. The app serves short-lived signed URLs
// only after checking the user's session; shared media uses its own share token.
app.get('/uploads/:file', auth, wrap(async (req, res) => {
  if (!safeObjectKey(req.params.file)) return res.status(404).end();
  const url = await signedFileUrl(req.params.file, 900);
  if (!url) return res.status(404).end();
  res.redirect(302, url);
}));

const cleanMemory = body => ({
  title: String(body.title || '').trim().slice(0, 150),
  date: String(body.date || ''),
  time: String(body.time || ''),
  description: String(body.description || '').slice(0, 10000),
  category: String(body.category || 'Other').slice(0, 40),
  location: String(body.location || '').slice(0, 150),
  tags: String(body.tags || '').slice(0, 200),
});
const validMemory = memory => memory.title && /^\d{4}-\d{2}-\d{2}$/.test(memory.date);
const memoryOutput = row => ({ ...row, id: Number(row.id), photos: Array.isArray(row.photos) ? row.photos : [] });

app.get('/api/memories', auth, wrap(async (req, res) => {
  const { q = '', category = '', sort = 'desc' } = req.query;
  const query = String(q).toLowerCase().slice(0, 150);
  let rows = await check(supabase.from('memories').select('*').order('date', { ascending: sort === 'asc' }).order('time', { ascending: sort === 'asc' }));
  if (category) rows = rows.filter(row => row.category === String(category));
  if (query) rows = rows.filter(row => [row.title, row.description, row.tags, row.location].some(value => String(value || '').toLowerCase().includes(query)));
  res.json(rows.map(memoryOutput));
}));

app.post('/api/memories', auth, upload.array('photos', 12), wrap(async (req, res) => {
  const memory = cleanMemory(req.body);
  if (!validMemory(memory)) return res.status(400).json({ error: 'Title and a valid date are required.' });
  const photos = await uploadMany(req.files || []);
  try {
    const inserted = await check(supabase.from('memories').insert({ ...memory, photos, created_by: req.session.user }).select('*').single());
    res.json(memoryOutput(inserted));
  } catch (error) {
    await removeFiles(photos);
    throw error;
  }
}));

app.put('/api/memories/:id', auth, upload.array('photos', 12), wrap(async (req, res) => {
  const old = await check(supabase.from('memories').select('*').eq('id', req.params.id).maybeSingle());
  if (!old) return res.status(404).json({ error: 'Memory not found.' });
  const memory = cleanMemory(req.body);
  if (!validMemory(memory)) return res.status(400).json({ error: 'Title and a valid date are required.' });
  const oldPhotos = Array.isArray(old.photos) ? old.photos : [];
  let keep = [];
  try { keep = JSON.parse(req.body.keep || '[]').filter(file => oldPhotos.includes(file)); } catch {}
  const newPhotos = await uploadMany(req.files || []);
  try {
    const updated = await check(supabase.from('memories').update({ ...memory, photos: [...keep, ...newPhotos] }).eq('id', old.id).select('*').single());
    await removeFiles(oldPhotos.filter(file => !keep.includes(file)));
    res.json(memoryOutput(updated));
  } catch (error) {
    await removeFiles(newPhotos);
    throw error;
  }
}));

app.delete('/api/memories/:id', auth, wrap(async (req, res) => {
  const old = await check(supabase.from('memories').select('id,photos').eq('id', req.params.id).maybeSingle());
  if (!old) return res.status(404).json({ error: 'Memory not found.' });
  await check(supabase.from('memories').delete().eq('id', old.id));
  await removeFiles(Array.isArray(old.photos) ? old.photos : []);
  res.json({ ok: true });
}));

items(app, { supabase, auth, upload, bucket: BUCKET, uploadOne, removeFiles, signedFileUrl, wrap, check });

const dist = path.join(__dirname, '../client/dist');
app.use(express.static(dist));
app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(dist, 'index.html'), error => {
  if (error && !res.headersSent) res.status(404).send('The frontend build was not found. Check the Render build logs for the Vite build output.');
}));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large. Supabase Free supports uploads up to 50 MB per file.' });
  if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
  if (String(error.message || '').includes('Unsupported file type')) return res.status(400).json({ error: error.message });
  res.status(500).json({ error: 'Server error. Check the Render logs for details.' });
});

const port = Number(process.env.PORT || 3001);
seedAccounts()
  .then(() => app.listen(port, () => console.log(`Our Little Universe running on port ${port}`)))
  .catch(error => {
    console.error('Could not connect to Supabase or initialize account records:', error.message);
    process.exit(1);
  });
