# Our Little Universe

A private shared scrapbook for James & Meng. Built with React + Vite, Express, Supabase Postgres, private Supabase Storage, bcrypt password hashing, and signed HTTP-only session cookies.

## What changed for free hosting

- Render hosts the Node.js application.
- Supabase Postgres stores memories, entries, settings, and password hashes.
- A private Supabase Storage bucket stores uploaded photos and videos.
- The browser never receives the Supabase service-role key. The Express server creates short-lived signed media URLs after checking the user's session or the explicit public-share token.
- Uploads are limited to 50 MB per file to fit the Supabase Free plan's maximum file-size setting.

## Requirements

- Node.js 22.5–24.x and npm.
- A Supabase project.
- A Render Web Service connected to this repository.

## 1. Create the Supabase database and private media bucket

1. Create a project at https://supabase.com/.
2. Open **SQL Editor** in the Supabase dashboard.
3. Create a new query.
4. Copy all the contents of `supabase/schema.sql` into the query and run it.
5. Confirm that the tables `settings`, `account_passwords`, `memories`, and `items` exist in **Table Editor**.
6. Open **Storage** and confirm that a private bucket named `olu-media` exists. The schema creates it as private with a 50 MB file limit and image/video MIME restrictions.

The SQL enables Row Level Security and denies browser roles direct access to the application tables. The server uses its server-side service-role credential. Do not expose that credential in the React client or commit it to GitHub.

## 2. Configure local environment variables

Copy `.env.example` to `.env` in the project root. Fill in:

- `SESSION_SECRET`: a random secret. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- `SUPABASE_URL`: the Project URL from Supabase **Project Settings → API**.
- `SUPABASE_SERVICE_ROLE_KEY`: the server-side `service_role` key from the Supabase API settings. Keep it private.
- `SUPABASE_BUCKET`: leave this as `olu-media` unless you changed the bucket name in the SQL script.
- `JAMES_HASH` and `MENG_HASH`: initial bcrypt hashes. Generate each with `npm run hash -- "your-private-password"` (10 or more characters). Do not use plaintext passwords here.

Install and run locally:

```bash
npm install
npm run dev
```

Open http://localhost:5173.

## 3. Deploy on Render Free

Create or update a **Web Service** connected to the GitHub repository:

- Runtime: Node
- Root Directory: leave blank when `package.json` is at the repository root
- Build Command: `npm ci --include=dev && npm run build`
- Start Command: `npm start`

In Render **Environment**, add these variables:

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | Your generated random secret |
| `SUPABASE_URL` | Your Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Your private server-side `service_role` key |
| `SUPABASE_BUCKET` | `olu-media` |
| `JAMES_HASH` | James's bcrypt hash |
| `MENG_HASH` | Meng's bcrypt hash |

Save using **Save, rebuild, and deploy**. No Render Persistent Disk or `DATA_DIR` variable is required for this Supabase version.

## 4. Optional: migrate an existing local SQLite database

If you have the old local data folder, it should contain:

```text
data/
  universe.db
  uploads/
    (your existing photo and video files)
```

Before migrating, configure `.env` with the Supabase URL, service-role key, and bucket. Then run this from the project root:

```bash
npm run migrate
```

The script imports settings, account password hashes, memories, entries, and referenced local media files. It preserves existing record IDs and synchronizes the database ID sequences. Keep your original `data` folder untouched until you have checked the live site and verified the imported data.

This migration only works when you possess the original local `data/universe.db` and `data/uploads` files. It cannot recover data that has already disappeared from Render's temporary filesystem. The project ZIP intentionally does not include private database files or uploaded media.

## 5. Backups and limits

- The in-app JSON backup includes structured records and object keys. It does not bundle the actual media files. Keep a separate copy of important originals or export them from the private Supabase Storage bucket.
- Supabase Free currently includes 500 MB database space and 1 GB file storage, with a maximum 50 MB upload size. Monitor usage in Supabase.
- Supabase Free projects may pause after a period of low activity. Data is retained while paused; resume the project from the Supabase dashboard.
- Render Free services can spin down after inactivity. Because records and uploads are stored in Supabase, a Render restart/redeploy does not delete them.

## Main features

- Private login for James and Meng
- Shared memories journal with multiple photos, search, filters, edit/delete
- Automatic image resizing and compression in the browser
- Relationship timeline and photo gallery
- About Us profiles and customizable favorites
- Letters, playlist, places, bucket list, quiz, countdowns, and surprise page
- Video clips
- Shareable, read-only visitor page with explicitly selected content
- JSON backup and restore
- Password change from Settings
