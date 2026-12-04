import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { DatabaseSync } from 'node:sqlite';
import items from './items.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prod = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET) { console.error('SESSION_SECRET is required'); process.exit(1); }
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const UPLOADS = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'universe.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS account_passwords(
  account TEXT PRIMARY KEY, password_hash TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP); 
CREATE TABLE IF NOT EXISTS memories(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, time TEXT DEFAULT '',
  description TEXT DEFAULT '', category TEXT DEFAULT 'Other', location TEXT DEFAULT '',
  tags TEXT DEFAULT '', photos TEXT DEFAULT '[]', created_by TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);

// Account names are fixed. Environment hashes seed the persistent password table on first startup; later password changes are stored as bcrypt hashes in SQLite.
const USERS = { james: { name: 'James', hash: process.env.JAMES_HASH }, meng: { name: 'Meng', hash: process.env.MENG_HASH } };
const seedPassword = db.prepare('INSERT OR IGNORE INTO account_passwords(account,password_hash) VALUES(?,?)');
for (const [account, user] of Object.entries(USERS)) {
  if (user.hash) seedPassword.run(account, user.hash);
}
const passwordHashFor = account => db.prepare('SELECT password_hash FROM account_passwords WHERE account=?').get(account)?.password_hash || USERS[account]?.hash || '';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieSession({ name: 'olu', secret: process.env.SESSION_SECRET, httpOnly: true, sameSite: 'lax', secure: prod, maxAge: 30 * 864e5 }));
const auth = (req, res, next) => req.session?.user ? next() : res.status(401).json({ error: 'Please log in.' });

app.post('/api/login', rateLimit({ windowMs: 15 * 60e3, max: 10, message: { error: 'Too many attempts. Try again in 15 minutes.' } }), (req, res) => {
  const account = String(req.body.account || '').toLowerCase();
  const u = USERS[account];
  const hash = passwordHashFor(account);
  if (!u || !hash || !bcrypt.compareSync(String(req.body.password || ''), hash)) return res.status(401).json({ error: 'Invalid account or password.' });
  req.session.user = u.name;
  res.json({ user: u.name });
});

app.post('/api/change-password', auth, rateLimit({ windowMs: 15 * 60e3, max: 5, message: { error: 'Too many password changes. Try again later.' } }), (req, res) => {
  const account = String(req.session.user || '').toLowerCase();
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const currentHash = passwordHashFor(account);
  if (!currentHash || !bcrypt.compareSync(currentPassword, currentHash)) {
    return res.status(401).json({ error: 'Your current password is incorrect.' });
  }
  if (newPassword.length < 10) return res.status(400).json({ error: 'Use at least 10 characters for your new password.' });
  if (Buffer.byteLength(newPassword, 'utf8') > 72) return res.status(400).json({ error: 'Your new password is too long. Use no more than 72 UTF-8 bytes.' });
  if (newPassword === currentPassword) return res.status(400).json({ error: 'Choose a password different from your current one.' });
  const nextHash = bcrypt.hashSync(newPassword, 12);
  db.prepare(`INSERT INTO account_passwords(account,password_hash,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(account) DO UPDATE SET password_hash=excluded.password_hash, updated_at=CURRENT_TIMESTAMP`).run(account, nextHash);
  res.json({ ok: true, message: 'Password changed successfully.' });
});
app.post('/api/logout', (req, res) => { req.session = null; res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ user: req.session?.user || null }));

app.get('/api/settings', auth, (req, res) => res.json(Object.fromEntries(db.prepare("SELECT * FROM settings WHERE key='startDate'").all().map(r => [r.key, r.value]))));
app.put('/api/settings', auth, (req, res) => {
  const { startDate } = req.body;
  if (startDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return res.status(400).json({ error: 'Invalid date.' });
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('startDate', startDate);
  res.json({ ok: true });
});

const upload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (r, f, cb) => cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')) }),
  limits: { fileSize: 100 * 1024 * 1024, files: 12 },
  fileFilter: (r, f, cb) => cb(null, /^image\/(jpeg|png|gif|webp)$/.test(f.mimetype) || (r.originalUrl.startsWith('/api/items') && /^video\/(mp4|webm|quicktime)$/.test(f.mimetype))),
});
app.use('/uploads', auth, express.static(UPLOADS));
items(app, db, auth, upload, UPLOADS);

const row = m => ({ ...m, photos: JSON.parse(m.photos) });
const clean = b => ({ title: String(b.title || '').trim().slice(0, 150), date: String(b.date || ''), time: String(b.time || ''), description: String(b.description || '').slice(0, 10000), category: String(b.category || 'Other').slice(0, 40), location: String(b.location || '').slice(0, 150), tags: String(b.tags || '').slice(0, 200) });
const valid = m => m.title && /^\d{4}-\d{2}-\d{2}$/.test(m.date);

app.get('/api/memories', auth, (req, res) => {
  const { q = '', category = '', sort = 'desc' } = req.query, like = `%${q}%`, dir = sort === 'asc' ? 'ASC' : 'DESC';
  const rows = db.prepare(`SELECT * FROM memories WHERE (title LIKE ? OR description LIKE ? OR tags LIKE ? OR location LIKE ?) AND (?='' OR category=?) ORDER BY date ${dir}, time ${dir}`).all(like, like, like, like, category, category);
  res.json(rows.map(row));
});
app.post('/api/memories', auth, upload.array('photos', 12), (req, res) => {
  const m = clean(req.body);
  if (!valid(m)) return res.status(400).json({ error: 'Title and a valid date are required.' });
  const photos = JSON.stringify((req.files || []).map(f => f.filename));
  const r = db.prepare('INSERT INTO memories(title,date,time,description,category,location,tags,photos,created_by) VALUES(?,?,?,?,?,?,?,?,?)').run(m.title, m.date, m.time, m.description, m.category, m.location, m.tags, photos, req.session.user);
  res.json(row(db.prepare('SELECT * FROM memories WHERE id=?').get(r.lastInsertRowid)));
});
app.put('/api/memories/:id', auth, upload.array('photos', 12), (req, res) => {
  const old = db.prepare('SELECT * FROM memories WHERE id=?').get(req.params.id);
  if (!old) return res.status(404).json({ error: 'Memory not found.' });
  const m = clean(req.body);
  if (!valid(m)) return res.status(400).json({ error: 'Title and a valid date are required.' });
  const oldPhotos = JSON.parse(old.photos);
  let keep = []; try { keep = JSON.parse(req.body.keep || '[]').filter(p => oldPhotos.includes(p)); } catch {}
  oldPhotos.filter(p => !keep.includes(p)).forEach(p => fs.rm(path.join(UPLOADS, p), () => {}));
  const photos = JSON.stringify([...keep, ...(req.files || []).map(f => f.filename)]);
  db.prepare('UPDATE memories SET title=?,date=?,time=?,description=?,category=?,location=?,tags=?,photos=? WHERE id=?').run(m.title, m.date, m.time, m.description, m.category, m.location, m.tags, photos, old.id);
  res.json(row(db.prepare('SELECT * FROM memories WHERE id=?').get(old.id)));
});
app.delete('/api/memories/:id', auth, (req, res) => {
  const old = db.prepare('SELECT * FROM memories WHERE id=?').get(req.params.id);
  if (!old) return res.status(404).json({ error: 'Memory not found.' });
  JSON.parse(old.photos).forEach(p => fs.rm(path.join(UPLOADS, p), () => {}));
  db.prepare('DELETE FROM memories WHERE id=?').run(old.id);
  res.json({ ok: true });
});

const dist = path.join(__dirname, '../client/dist');
app.use(express.static(dist));
app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(dist, 'index.html'), e => e && res.status(404).send('Run "npm run build" first.')));
app.use((err, req, res, next) => res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (100MB max).' : 'Server error.' }));
app.listen(process.env.PORT || 3001, () => console.log('Our Little Universe running'));
