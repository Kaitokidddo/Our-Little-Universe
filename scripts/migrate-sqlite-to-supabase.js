import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '../server/supabase.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const databasePath = path.join(dataDir, 'universe.db');
const uploadsDir = path.join(dataDir, 'uploads');
const bucket = process.env.SUPABASE_BUCKET || 'olu-media';

for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
  if (!process.env[key]) {
    console.error(`${key} is missing. Add it to your local .env file first.`);
    process.exit(1);
  }
}
if (!fs.existsSync(databasePath)) {
  console.error(`SQLite database not found: ${databasePath}`);
  console.error('This optional migration only works if you have a local data/universe.db file. It cannot recover files already lost from an ephemeral Render filesystem.');
  process.exit(1);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const db = new DatabaseSync(databasePath, { readOnly: true });
const fail = (label, error) => {
  if (error) throw new Error(`${label}: ${error.message}`);
};
const mimeFromExtension = filename => ({
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
}[path.extname(filename).toLowerCase()] || 'application/octet-stream');

try {
  const settings = db.prepare('SELECT key, value FROM settings').all();
  const passwords = db.prepare('SELECT account, password_hash, updated_at FROM account_passwords').all();
  const memories = db.prepare('SELECT * FROM memories').all().map(row => ({ ...row, photos: JSON.parse(row.photos || '[]') }));
  const entries = db.prepare('SELECT * FROM items').all().map(row => ({ ...row, data: JSON.parse(row.data || '{}') }));
  const fileKeys = new Set([
    ...memories.flatMap(row => row.photos),
    ...entries.map(row => row.photo).filter(Boolean),
  ]);

  console.log(`Found ${memories.length} memories, ${entries.length} entries, ${fileKeys.size} referenced media file(s).`);
  let copied = 0;
  let missing = 0;
  for (const key of fileKeys) {
    if (!/^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(key)) {
      console.warn(`Skipping unexpected media key: ${key}`);
      missing++;
      continue;
    }
    const localPath = path.join(uploadsDir, key);
    if (!fs.existsSync(localPath)) {
      console.warn(`Local media file not found: ${localPath}`);
      missing++;
      continue;
    }
    const { error } = await supabase.storage.from(bucket).upload(key, fs.readFileSync(localPath), {
      contentType: mimeFromExtension(key),
      cacheControl: '3600',
      upsert: true,
    });
    fail(`Uploading ${key}`, error);
    copied++;
  }

  if (settings.length) fail('Importing settings', (await supabase.from('settings').upsert(settings, { onConflict: 'key' })).error);
  if (passwords.length) fail('Importing account passwords', (await supabase.from('account_passwords').upsert(passwords, { onConflict: 'account' })).error);
  if (memories.length) fail('Importing memories', (await supabase.from('memories').upsert(memories, { onConflict: 'id' })).error);
  if (entries.length) fail('Importing items', (await supabase.from('items').upsert(entries, { onConflict: 'id' })).error);
  fail('Synchronizing ID sequences', (await supabase.rpc('sync_olu_sequences')).error);

  console.log('Migration completed.');
  console.log(`Media uploaded: ${copied}; missing or skipped media: ${missing}.`);
  console.log('Keep your original data folder unchanged until you have tested the live site and verified all records and media.');
} catch (error) {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
