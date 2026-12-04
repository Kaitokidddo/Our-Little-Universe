import { useEffect, useState, useCallback } from 'react';
import { NextCountdown } from './Extra.jsx';
import Sections, { NAV, PublicView } from './Sections.jsx';
import { optimizeImage } from './imageUtils.js';
const api = async (url, opt = {}) => {
  const r = await fetch(url, { credentials: 'same-origin', ...opt });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
};
const J = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const CATS = ['Gaming', 'Date', 'Food', 'Travel', 'Special Day', 'Everyday', 'Other'];
const fmt = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

function Private() {
  const [user, setUser] = useState(undefined), [page, setPage] = useState('home'), [toast, setToast] = useState('');
  const say = m => { setToast(m); setTimeout(() => setToast(''), 2800); };
  useEffect(() => { api('/api/me').then(d => setUser(d.user)).catch(() => setUser(null)); }, []);
  if (user === undefined) return <div className="center">Loading…</div>;
  if (!user) return <Login onDone={setUser} />;
  return <>
    <nav className="app-nav"><span className="brand">✦ Our Little Universe</span>
      {NAV.map(([k, l]) => <button key={k} className={page === k ? 'on' : 'ghost'} onClick={() => setPage(k)}>{l}</button>)}
      <button className="ghost" onClick={() => api('/api/logout', { method: 'POST' }).then(() => setUser(null))}>Log out</button></nav>
    <main>{page === 'home' ? <Home user={user} go={setPage} say={say} /> : <Sections page={page} say={say} Memories={Memories} />}</main>
    {toast && <div className="toast">{toast}</div>}</>;
}

function Login({ onDone }) {
  const [account, setA] = useState('james'), [password, setP] = useState(''), [err, setErr] = useState('');
  const submit = e => { e.preventDefault(); api('/api/login', J('POST', { account, password })).then(d => onDone(d.user)).catch(e => setErr(e.message)); };
  return <div className="center"><form className="card" style={{ width: 'min(360px,92vw)' }} onSubmit={submit}>
    <h1>Our Little Universe</h1><p style={{ color: 'var(--muted)' }}>A private place for James & Meng.</p>
    <label>Account</label><select value={account} onChange={e => setA(e.target.value)}><option value="james">James</option><option value="meng">Meng</option></select>
    <label>Password</label><input type="password" value={password} onChange={e => setP(e.target.value)} required />
    {err && <p style={{ color: '#b5445a' }}>{err}</p>}<div className="row"><button>Enter</button></div></form></div>;
}

function Home({ user, go, say }) {
  const [start, setStart] = useState(null), [now, setNow] = useState(Date.now()), [latest, setLatest] = useState([]);
  useEffect(() => { api('/api/settings').then(s => setStart(s.startDate || '')); api('/api/memories').then(m => setLatest(m)); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = start ? now - new Date(start + 'T00:00').getTime() : 0;
  const save = v => api('/api/settings', J('PUT', { startDate: v })).then(() => { setStart(v); say('Saved ♡'); }).catch(e => say(e.message));
  return <>
    <h1>Hi {user} ♡</h1>
    <div className="card"><h3>Days together</h3>
      {start && ms >= 0 ? <div className="counter">{[[Math.floor(ms / 864e5), 'days'], [Math.floor(ms / 36e5) % 24, 'hours'], [Math.floor(ms / 6e4) % 60, 'minutes'], [Math.floor(ms / 1e3) % 60, 'seconds']].map(([n, l]) => <div key={l}><b>{n}</b><br />{l}</div>)}</div>
        : <p style={{ color: 'var(--muted)' }}>Set your real relationship start date below to start the counter.</p>}
      <label>Relationship start date</label><input type="date" value={start || ''} onChange={e => save(e.target.value)} style={{ maxWidth: 220 }} /></div>
    <NextCountdown /><div className="row">{[['memories', '+ Add a memory'], ['letters', '✉ Write a letter'], ['plans', 'Our plans'], ['about', 'About us']].map(([k, l]) => <button key={k} onClick={() => go(k)}>{l}</button>)}</div>
    {latest.length > 0 && (() => { const f = latest[new Date().getDate() % latest.length], ph = latest.flatMap(m => m.photos).slice(0, 8); return <><h2 style={{ marginTop: 28 }}>Featured memory</h2><MemCard m={f} onClick={() => go('memories')} />{ph.length > 0 && <><h2 style={{ marginTop: 28 }}>Latest photos</h2><div className="gal">{ph.map(p => <img key={p} src={'/uploads/' + p} alt="" />)}</div></>}</>; })()}
    <h2 style={{ marginTop: 28 }}>Latest memories</h2>
    {latest.length ? <div className="grid">{latest.slice(0, 3).map(m => <MemCard key={m.id} m={m} onClick={() => go('memories')} />)}</div> : <div className="empty">No memories yet — add your first one!</div>}</>;
}

const MemCard = ({ m, onClick }) => <div className="card mem" onClick={onClick}>
  <div className="ph" style={m.photos[0] ? { backgroundImage: `url(/uploads/${m.photos[0]})` } : {}} />
  <div className="b"><span className="chip">{m.category}</span><h3>{m.title}</h3>
    <small style={{ color: 'var(--muted)' }}>{fmt(m.date)} {m.time} · by {m.created_by}</small>
    <p style={{ margin: '8px 0 0' }}>{m.description.slice(0, 90)}{m.description.length > 90 ? '…' : ''}</p></div></div>;

function Memories({ say }) {
  const [list, setList] = useState(null), [q, setQ] = useState(''), [cat, setCat] = useState(''), [sort, setSort] = useState('desc'), [view, setView] = useState(null), [edit, setEdit] = useState(null);
  const load = useCallback(() => api(`/api/memories?${new URLSearchParams({ q, category: cat, sort })}`).then(setList).catch(e => say(e.message)), [q, cat, sort]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const del = m => confirm(`Delete "${m.title}"? This can't be undone.`) && api('/api/memories/' + m.id, { method: 'DELETE' }).then(() => { setView(null); load(); say('Deleted'); }).catch(e => say(e.message));
  return <>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h1>Memories</h1><button onClick={() => setEdit({})}>+ New memory</button></div>
    <div className="bar"><input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
      <select value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{CATS.map(c => <option key={c}>{c}</option>)}</select>
      <select value={sort} onChange={e => setSort(e.target.value)}><option value="desc">Newest first</option><option value="asc">Oldest first</option></select></div>
    {list === null ? <div className="empty">Loading…</div> : list.length ? <div className="grid">{list.map(m => <MemCard key={m.id} m={m} onClick={() => setView(m)} />)}</div> : <div className="empty">Nothing here yet. Add a memory to begin your story ♡</div>}
    {view && <div className="modal" onClick={() => setView(null)}><div className="card" onClick={e => e.stopPropagation()}>
      <span className="chip">{view.category}</span><h2>{view.title}</h2>
      <small>{fmt(view.date)} {view.time} {view.location && `· 📍 ${view.location}`} · by {view.created_by}</small>
      <p style={{ whiteSpace: 'pre-wrap' }}>{view.description}</p>
      <div className="thumbs">{view.photos.map(p => <a key={p} href={`/uploads/${p}`} target="_blank" rel="noreferrer"><img src={`/uploads/${p}`} alt="" /></a>)}</div>
      {view.tags && <p>{view.tags.split(',').map(t => <span className="chip" key={t} style={{ marginRight: 6 }}>#{t.trim()}</span>)}</p>}
      <div className="row"><button onClick={() => { setEdit(view); setView(null); }}>Edit</button><button className="danger" onClick={() => del(view)}>Delete</button><button className="ghost" onClick={() => setView(null)}>Close</button></div></div></div>}
    {edit && <Form m={edit} say={say} close={() => setEdit(null)} done={() => { setEdit(null); load(); }} />}</>;
}

function Form({ m, say, close, done }) {
  const [f, setF] = useState({ title: '', date: new Date().toISOString().slice(0, 10), time: '', description: '', category: 'Everyday', location: '', tags: '', ...m });
  const [keep, setKeep] = useState(m.photos || []), [files, setFiles] = useState([]), [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault(); if (!f.title.trim()) return say('Please add a title.');
    setBusy(true);
    try {
      const optimizedFiles = await Promise.all(files.map(optimizeImage));
      const fd = new FormData(); ['title', 'date', 'time', 'description', 'category', 'location', 'tags'].forEach(k => fd.append(k, f[k] || ''));
      fd.append('keep', JSON.stringify(keep)); optimizedFiles.forEach(x => fd.append('photos', x));
      await api(m.id ? '/api/memories/' + m.id : '/api/memories', { method: m.id ? 'PUT' : 'POST', body: fd });
      say('Memory saved ♡'); done();
    } catch (e) { say(e.message); setBusy(false); }
  };
  return <div className="modal"><form className="card" onSubmit={submit}><h2>{m.id ? 'Edit memory' : 'New memory'}</h2>
    <label>Title</label><input value={f.title} onChange={set('title')} placeholder="Playing Roblox with my wifey" required />
    <div className="bar"><div><label>Date</label><input type="date" value={f.date} onChange={set('date')} required /></div><div><label>Time</label><input type="time" value={f.time} onChange={set('time')} /></div></div>
    <label>Story</label><textarea rows="5" value={f.description} onChange={set('description')} />
    <div className="bar"><div><label>Category</label><select value={f.category} onChange={set('category')}>{CATS.map(c => <option key={c}>{c}</option>)}</select></div><div><label>Location (optional)</label><input value={f.location} onChange={set('location')} /></div></div>
    <label>Tags (comma separated)</label><input value={f.tags} onChange={set('tags')} />
    <label>Photos</label><input type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple onChange={e => setFiles([...e.target.files])} /><small className="field-hint">Photos are automatically resized to a maximum of 1920 px and compressed before upload. Animated GIFs stay unchanged.</small>
    <div className="thumbs" style={{ marginTop: 8 }}>{keep.map(p => <img key={p} src={`/uploads/${p}`} alt="" title="Click to remove" onClick={() => setKeep(keep.filter(x => x !== p))} />)}{files.map(x => <img key={x.name} src={URL.createObjectURL(x)} alt="" />)}</div>
    {keep.length > 0 && <small>Click a saved photo to remove it.</small>}
    <div className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="ghost" onClick={close}>Cancel</button></div></form></div>;
}

export default function App() {
  const m = location.pathname.match(/^\/share\/([\w-]+)/);
  return m ? <PublicView token={m[1]} /> : <Private />;
}
