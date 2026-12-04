# Our Little Universe

A private shared scrapbook for James & Meng. Built with React + Vite, Express, SQLite, bcrypt password hashing, and signed HTTP-only session cookies.

## Recent improvements

- Uploaded photos are automatically resized (maximum 1920 px on the longest side) and compressed to WebP in the browser before upload. Animated GIFs remain unchanged; uploaded videos keep their original quality.
- James and Meng can change the password for their currently signed-in account from **More → Settings → Change password**. The server verifies the current password and stores the new bcrypt hash in the persistent SQLite database.
- Mobile navigation now uses a compact grid, with responsive layouts for cards, forms, galleries, counters, and dialogs.

## Requirements

- Node.js 22.5–24.x (the server uses the built-in `node:sqlite` module). The repository pins Node 22.16.0 for predictable local and Render builds.
- npm.

## Run locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create your private environment file:
   ```bash
   cp .env.example .env
   ```
3. Generate bcrypt hashes for the initial James and Meng passwords:
   ```bash
   npm run hash -- "your-private-initial-password"
   ```
   Run this once for each account and put the resulting hash into `JAMES_HASH` or `MENG_HASH` in `.env`. Do not put plaintext passwords in source files or commit `.env` to GitHub.
4. Set `SESSION_SECRET` to a long random secret. One way to generate it:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
5. Start the app:
   ```bash
   npm run dev
   ```
6. Open http://localhost:5173.

On first startup, the environment password hashes are copied into the persistent `account_passwords` table. Later password changes are saved in SQLite, so production must use persistent storage.

## Storage and backups

`DATA_DIR` (default `./data`) contains:

- `universe.db` — memories, profiles, letters, settings, and password hashes.
- `uploads/` — uploaded photos and videos.

For a complete manual backup, copy the entire `DATA_DIR` folder. The in-app JSON backup contains structured text data; uploaded media files remain in `DATA_DIR/uploads` and must be copied separately.

## Push the source code to GitHub

1. Create a new **private** repository on GitHub (recommended because this project contains private application code and configuration templates).
2. In the project folder, run:
   ```bash
   git init
   git add .
   git status
   ```
3. Check that `.env`, `data/`, and `node_modules/` are not listed. The `.gitignore` excludes them. Never upload real passwords, password hashes, session secrets, database files, or personal photos.
4. Commit and connect your repository (replace the URL with your own GitHub repository URL):
   ```bash
   git commit -m "Prepare Our Little Universe for deployment"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
   git push -u origin main
   ```

GitHub stores the source code. It does not run this full-stack Node.js + SQLite app as a live website by itself. Use a Node.js host such as Render to deploy it.

## Deploy on Render

Create a **Web Service** connected to the GitHub repository.

- Runtime: Node
- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Node version: the repository includes `.node-version` and `.nvmrc` set to `22.16.0`; `package.json` also declares the supported range.

Add a **Persistent Disk** mounted at `/var/data`, then configure these environment variables in Render:

- `NODE_ENV` = `production`
- `DATA_DIR` = `/var/data`
- `SESSION_SECRET` = a newly generated long random secret
- `JAMES_HASH` = James's initial bcrypt hash
- `MENG_HASH` = Meng's initial bcrypt hash

Do not use plaintext passwords as environment variables. Generate bcrypt hashes locally with `npm run hash` and paste only the hashes into the Render environment settings. After initial login, each account can change its password from Settings.

**Important:** Render persistent disks are available on paid web services, not the Free plan. Keep the disk attached after deployment. The SQLite database and uploaded files live there. Without persistent storage, data can be lost when the service is redeployed or restarted. Do not commit the database or uploaded photos to GitHub.

## Main features

- Private login for James and Meng
- Shared memories journal with multiple photos, search, filters, and edit/delete
- Automatic image resizing and compression before upload
- Relationship timeline and photo gallery
- About Us profiles and customizable favorites
- Love letters and Open When letters
- Playlist, places, bucket list, quiz, countdowns, and surprise page
- Shareable, read-only visitor page with explicitly selected content
- JSON backup and restore, plus manual upload-folder backup
- Password change from Settings
