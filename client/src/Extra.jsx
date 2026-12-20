import { useEffect, useState } from 'react';
import { optimizeImage } from './imageUtils.js';
export const jf = async (url, opt = {}) => { const r = await fetch(url, { credentials: 'same-origin', ...opt }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d; };
export const fmt = d => d ? new Date(d + 'T00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
const daysTo = d => Math.round((new Date(d + 'T00:00') - new Date(new Date().toDateString())) / 864e5);
const safe = u => /^https?:\/\//i.test(u || '') ? u : '';
const WHEN = ['Open when you miss me', "Open when you're sad", "Open when you can't sleep", 'Open when you need motivation', 'Open when you want to smile'];
export const J = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const T = (key, label, type = 'text', req = 0, opts) => ({ key, label, type, req, opts });
const CFG = {
  timeline: { title: 'Our Timeline', add: '+ Milestone', photo: 1, sort: 'date', empty: 'No milestones yet — add your first meeting, first date, first “I love you”…', fields: [T('title', 'Title', 'text', 1), T('date', 'Date', 'date', 1), T('description', 'Description', 'area')] },
  letter: { title: 'Love Letters', add: '+ Write a letter', empty: 'No letters yet. Write the first one ♡', fields: [T('title', 'Title', 'text', 1), T('when', 'Open when… (optional)', 'select', 0, ['', ...WHEN]), T('message', 'Message', 'area', 1)] },
  song: { title: 'Our Playlist', add: '+ Add a song', photo: 1, empty: 'No songs yet. Add the one that is yours.', fields: [T('name', 'Song name', 'text', 1), T('artist', 'Artist'), T('link', 'Spotify / YouTube link', 'url'), T('why', 'Why it matters to us', 'area')] },
  place: { title: "Places We've Been", add: '+ Add a place', photo: 1, empty: 'No places yet. Add a cafe, a park, a trip…', fields: [T('name', 'Place name', 'text', 1), T('date', 'Date visited', 'date'), T('address', 'Address / area (used for the map link)'), T('description', 'What happened here', 'area')] },
  bucket: { title: 'Our Bucket List', add: '+ Add a goal', empty: 'No goals yet. What do you want to do together?', fields: [T('title', 'Goal', 'text', 1), T('notes', 'Notes', 'area')] },
  countdown: { title: 'Countdowns', add: '+ Add a countdown', sort: 'date', empty: 'No countdowns yet. Anniversary? Birthday? Next meetup?', fields: [T('title', 'Occasion', 'text', 1), T('date', 'Date', 'date', 1)] },
  surprise: { title: 'Secret Surprises', add: '+ Add a surprise', photo: 1, empty: 'No surprises yet. Leave something sweet here.', fields: [T('title', 'Title', 'text', 1), T('message', 'Message', 'area', 1)] },
  clip: { title: 'Video Clips', add: '+ Add a clip', photo: 1, video: 1, empty: 'No clips yet. Add a short video (50MB max).', fields: [T('title', 'Title', 'text', 1), T('description', 'What is happening', 'area')] },
  loveletters: { title: 'Love Letters / Notes', add: '+ Write a letter', empty: 'No letters yet. Write the first one ♡', fields: [T('title', 'Title', 'text', 1), T('message', 'Message', 'area', 1)] },
  openwhen: { title: 'Open When Letters', add: '+ New "Open when…" letter', empty: 'No "Open when…" letters yet. Seal one for a day they will need it.', fields: [T('title', 'Title', 'text', 1), T('when', 'Open when…', 'select', 1, WHEN), T('message', 'Message', 'area', 1)] },
  event: { title: 'Upcoming Events', add: '+ Add an event', sort: 'date', empty: 'No events yet. Plan something together!', fields: [T('title', 'Event', 'text', 1), T('date', 'Date', 'date', 1), T('description', 'Details', 'area')] },
  profile: { fields: [T('nickname', 'Nickname'), T('birthday', 'Birthday', 'date'), T('hobbies', 'Hobbies', 'area'), T('about', 'About me', 'area')] },
};
export const PAGES = [['home', 'Home'], ['memories', 'Memories'], ['timeline', 'Timeline'], ['gallery', 'Gallery'], ['about', 'About us'], ['letter', 'Letters'], ['song', 'Playlist'], ['place', 'Places'], ['bucket', 'Bucket list'], ['countdown', 'Countdowns'], ['surprise', 'Surprise'], ['clip', 'Clips'], ['backup', 'Backup']];

export default function Extra({ page, say }) {
  if (page === 'surprise') return <Surprise say={say} />;
  if (page === 'loveletters') return <Collection key={page} kind="letter" cfg={CFG.loveletters} filter={i => !i.when} say={say} />;
  if (page === 'openwhen') return <Collection key={page} kind="letter" cfg={CFG.openwhen} filter={i => !!i.when} say={say} />;
  if (page === 'gallery') return <Gallery />;
  if (page === 'about') return <About say={say} />;
  if (page === 'backup') return <Backup say={say} />;
  return <Collection key={page} kind={page} say={say} />;
}

export function NextCountdown() {
  const [l, setL] = useState([]);
  useEffect(() => { jf('/api/items/countdown').then(setL).catch(() => {}); }, []);
  const n = l.filter(c => c.date && daysTo(c.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
  return n ? <div className="card" style={{ marginTop: 16 }}><h3>Next up: {n.title}</h3><p><b>{daysTo(n.date)}</b> days to go · {fmt(n.date)}</p></div> : null;
}

export function Form({ c, item, preset = {}, close, done, say }) {
  const [d, setD] = useState({ ...preset, ...(item || {}) }), [file, setFile] = useState(null), [rm, setRm] = useState(false), [busy, setBusy] = useState(false);
  const set = k => e => setD({ ...d, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault();
    for (const f of c.fields) if (f.req && !String(d[f.key] || '').trim()) return say('Please fill in: ' + f.label);
    const { id, photo, created_by, created_at, kind, ...data } = d;
    setBusy(true);
    try {
      const uploadFile = file && file.type.startsWith('image/') ? await optimizeImage(file) : file;
      const fd = new FormData(); fd.append('data', JSON.stringify(data)); if (uploadFile) fd.append('photo', uploadFile); if (rm) fd.append('removePhoto', '1');
      await jf(item ? '/api/items/' + item.id : '/api/items/' + c.kind, { method: item ? 'PUT' : 'POST', body: fd });
      say('Saved ♡'); done();
    } catch (e) { say(e.message); setBusy(false); }
  };
  return <div className="modal"><form className="card" onSubmit={submit}><h2>{item ? 'Edit' : 'New'}</h2>
    {c.fields.map(f => <div key={f.key}><label>{f.label}</label>
      {f.type === 'area' ? <textarea rows="4" value={d[f.key] || ''} onChange={set(f.key)} />
        : f.type === 'select' ? <select value={d[f.key] || ''} onChange={set(f.key)}>{f.opts.map(o => <option key={o} value={o}>{o || '— none —'}</option>)}</select>
        : <input type={f.type} value={d[f.key] || ''} onChange={set(f.key)} />}</div>)}
    {c.photo && <><label>Photo (optional)</label><input type="file" accept={c.video ? 'image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/gif,image/webp'} onChange={e => setFile(e.target.files[0])} /><small className="field-hint">Images are automatically resized and compressed before upload. Videos are kept at their original quality. Supabase Free allows files up to 50 MB.</small>
      {item?.photo && !rm && !file && <p><img className="pic" style={{ maxWidth: 200 }} src={'/uploads/' + item.photo} alt="" /><button type="button" className="ghost" onClick={() => setRm(true)}>Remove photo</button></p>}</>}
    <div className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="ghost" onClick={close}>Cancel</button></div></form></div>;
}

export function Collection({ kind, say, cfg, filter }) {
  const c = cfg || CFG[kind];
  const [list, setList] = useState(null), [edit, setEdit] = useState(null), [shown, setShown] = useState({}), [quiz, setQuiz] = useState(false);
  const load = () => jf('/api/items/' + kind).then(setList).catch(e => say(e.message));
  useEffect(() => { load(); }, []);
  const view = list && filter ? list.filter(filter) : list;
  const sorted = view && c.sort ? [...view].sort((a, b) => String(a[c.sort] || '').localeCompare(String(b[c.sort] || ''))) : view;
  const put = (it, patch) => { const { id, photo, created_by, created_at, kind: k, ...d } = it; const fd = new FormData(); fd.append('data', JSON.stringify({ ...d, ...patch })); jf('/api/items/' + id, { method: 'PUT', body: fd }).then(load).catch(e => say(e.message)); };
  const del = it => confirm("Delete this? This can't be undone.") && jf('/api/items/' + it.id, { method: 'DELETE' }).then(() => { say('Deleted'); load(); }).catch(e => say(e.message));
  const body = it => {
    if (kind === 'letter') return it.when && !shown[it.id]
      ? <div className="seal" onClick={() => setShown({ ...shown, [it.id]: 1 })}>✉️<br /><b>{it.when}</b><br /><small>Tap to open · from {it.created_by}</small></div>
      : <><h3>{it.title}</h3><p style={{ whiteSpace: 'pre-wrap' }}>{it.message}</p></>;
    if (kind === 'bucket') return <><label style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="checkbox" style={{ width: 20 }} checked={!!it.done} onChange={e => put(it, { done: e.target.checked })} /><b style={{ textDecoration: it.done ? 'line-through' : 'none' }}>{it.title}</b></label>{it.notes && <p>{it.notes}</p>}</>;
    if (kind === 'countdown') { const n = daysTo(it.date); return <><h3>{it.title}</h3><div className="big">{n >= 0 ? n : '—'}</div><small>{n >= 0 ? 'days to go' : 'already passed'} · {fmt(it.date)}</small></>; }
    if (kind === 'song') return <><h3>{it.name}</h3><small>{it.artist}</small><p>{it.why}</p>{safe(it.link) && <a href={safe(it.link)} target="_blank" rel="noreferrer">▶ Listen</a>}</>;
    if (kind === 'place') return <><h3>{it.name}</h3><small>{fmt(it.date)}</small><p>{it.description}</p>{it.address && <a href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(it.address)} target="_blank" rel="noreferrer">📍 View on map</a>}</>;
    if (kind === 'quiz') return <><h3>{it.question}</h3><small>Answer: {it.answer}</small></>;
    return <><h3>{it.title}</h3>{it.date && <small>{fmt(it.date)}</small>}{it.horizon && <span className="chip">{it.horizon}</span>}<p style={{ whiteSpace: 'pre-wrap' }}>{it.description || it.text || it.message}</p></>;
  };
  const done = list ? list.filter(i => i.done).length : 0;
  return <>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h1>{c.title}</h1><div className="row" style={{ marginTop: 0 }}>{kind === 'quiz' && list?.length > 0 && <button className="on" onClick={() => setQuiz(true)}>▶ Take the quiz</button>}<button onClick={() => setEdit({})}>{c.add}</button></div></div>
    {kind === 'bucket' && list?.length > 0 && <div className="card" style={{ margin: '14px 0' }}><b>{done} of {list.length} done</b><div className="prog"><i style={{ width: (100 * done / list.length) + '%' }} /></div></div>}
    {sorted === null ? <div className="empty">Loading…</div> : sorted.length ? <div className="grid" style={{ marginTop: 14 }}>{sorted.map(it => <div className="card" key={it.id}>
      {it.photo && (/\.(mp4|webm|mov)$/i.test(it.photo) ? <video className="pic" style={{ height: 'auto' }} src={'/uploads/' + it.photo} controls preload="metadata" /> : <img className="pic" src={'/uploads/' + it.photo} alt="" />)}{body(it)}
      <small style={{ display: 'block', color: 'var(--muted)', marginTop: 8 }}>added by {it.created_by}</small>
      <div className="row" style={{ marginTop: 10 }}><button className="ghost" onClick={() => setEdit({ item: it })}>Edit</button><button className="ghost" onClick={() => del(it)}>Delete</button></div></div>)}</div> : <div className="empty">{c.empty}</div>}
    {edit && <Form c={{ ...c, kind }} item={edit.item} close={() => setEdit(null)} done={() => { setEdit(null); load(); }} say={say} />}
    {quiz && <Quiz qs={list} close={() => setQuiz(false)} />}</>;
}

function Quiz({ qs, close }) {
  const [i, setI] = useState(0), [a, setA] = useState(''), [res, setRes] = useState(null), [score, setScore] = useState(0);
  if (i >= qs.length) return <div className="modal"><div className="card"><h2>Your score: {score} / {qs.length} ♡</h2><div className="row"><button onClick={close}>Close</button></div></div></div>;
  const q = qs[i];
  const check = e => { e.preventDefault(); const ok = a.trim().toLowerCase() === String(q.answer).trim().toLowerCase(); setRes(ok); if (ok) setScore(s => s + 1); };
  return <div className="modal"><form className="card" onSubmit={check}><small>Question {i + 1} of {qs.length}</small><h2>{q.question}</h2>
    <input value={a} onChange={e => setA(e.target.value)} disabled={res !== null} autoFocus />
    {res !== null && <p><b>{res ? 'Correct! ♡' : 'Not quite.'}</b> Answer: {q.answer}</p>}
    <div className="row">{res === null ? <button>Check</button> : <button type="button" onClick={() => { setI(i + 1); setA(''); setRes(null); }}>Next</button>}<button type="button" className="ghost" onClick={close}>Quit</button></div></form></div>;
}

function Gallery() {
  const [mems, setMems] = useState(null), [year, setYear] = useState(''), [cat, setCat] = useState(''), [lb, setLb] = useState(null);
  useEffect(() => { jf('/api/memories?sort=desc').then(setMems).catch(() => setMems([])); }, []);
  if (!mems) return <div className="empty">Loading…</div>;
  const all = mems.flatMap(m => m.photos.map(p => ({ src: '/uploads/' + p, title: m.title, date: m.date, cat: m.category })));
  const shown = all.filter(p => (!year || p.date.startsWith(year)) && (!cat || p.cat === cat));
  const years = [...new Set(all.map(p => p.date.slice(0, 4)))], cats = [...new Set(all.map(p => p.cat))], groups = {};
  shown.forEach(p => (groups[p.date.slice(0, 7)] ||= []).push(p));
  const cur = lb !== null ? shown[lb] : null;
  return <><h1>Gallery</h1>
    <div className="bar"><select value={year} onChange={e => setYear(e.target.value)}><option value="">All years</option>{years.map(y => <option key={y}>{y}</option>)}</select>
      <select value={cat} onChange={e => setCat(e.target.value)}><option value="">All albums (categories)</option>{cats.map(y => <option key={y}>{y}</option>)}</select></div>
    {shown.length ? Object.keys(groups).sort().reverse().map(k => <section key={k}><h3>{new Date(k + '-01T00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
      <div className="gal">{groups[k].map(p => <img key={p.src} src={p.src} alt={p.title} onClick={() => setLb(shown.indexOf(p))} />)}</div></section>) : <div className="empty">No photos yet. Photos you add to memories show up here.</div>}
    {cur && <div className="modal" onClick={() => setLb(null)}><div style={{ textAlign: 'center' }} onClick={e => e.stopPropagation()}>
      <img src={cur.src} alt="" style={{ maxWidth: '92vw', maxHeight: '75vh', borderRadius: 14 }} /><p style={{ color: '#fff' }}>{cur.title} · {fmt(cur.date)}</p>
      <div className="row" style={{ justifyContent: 'center' }}><button onClick={() => setLb((lb - 1 + shown.length) % shown.length)}>‹</button><button onClick={() => setLb((lb + 1) % shown.length)}>›</button><button className="ghost" style={{ color: '#fff' }} onClick={() => setLb(null)}>Close</button></div></div></div>}</>;
}

export function About({ say }) {
  const [list, setList] = useState(null), [edit, setEdit] = useState(null), c = CFG.profile;
  const load = () => jf('/api/items/profile').then(setList).catch(e => say(e.message));
  useEffect(() => { load(); }, []);
  return <><h2>Our Profiles</h2><p style={{ color: 'var(--muted)' }}>Two people, one little universe.</p>
    <div className="grid2" style={{ marginTop: 14 }}>{['James', 'Meng'].map((n, i) => { const p = list?.find(x => x.owner === n); return <div className="card" key={n} style={{ borderTop: `8px solid ${i ? 'var(--pink)' : 'var(--blue)'}` }}>
      {p?.photo && <img className="avatar" src={'/uploads/' + p.photo} alt="" />}<h2>{n}</h2>
      {p ? c.fields.filter(f => p[f.key]).map(f => <p key={f.key} style={{ margin: '6px 0' }}><b>{f.label}:</b> {f.key === 'birthday' ? fmt(p.birthday) : p[f.key]}</p>) : <p style={{ color: 'var(--muted)' }}>Nothing here yet.</p>}
      <div className="row"><button onClick={() => setEdit({ item: p, owner: n })}>{p ? 'Edit' : 'Fill in'} {n}'s profile</button></div></div>; })}</div>
    {edit && <Form c={{ ...c, kind: 'profile', photo: 1 }} item={edit.item} preset={{ owner: edit.owner }} close={() => setEdit(null)} done={() => { setEdit(null); load(); }} say={say} />}</>;
}

export function Backup({ say }) {
  const restore = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let j; try { j = JSON.parse(await f.text()); } catch { return say('That file is not valid JSON.'); }
    if (j.app !== 'our-little-universe' || !Array.isArray(j.memories) || !Array.isArray(j.items)) return say('This is not an Our Little Universe backup.');
    if (!confirm(`Replace ALL current data with this backup (${j.memories.length} memories, ${j.items.length} other entries)? This can't be undone.`)) return;
    jf('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(j) }).then(() => say('Restored ♡ Reload the page.')).catch(e => say(e.message));
  };
  return <><h1>Backup & Restore</h1><div className="card"><h3>1. Download a backup</h3>
    <p>Saves your memories and entries as one JSON file. Photos and videos are stored separately in your private Supabase Storage bucket; this JSON file does not contain the media files.</p>
    <a href="/api/backup" download><button>Download backup</button></a>
    <h3 style={{ marginTop: 24 }}>2. Restore a backup</h3><p>Choose a backup file. We check it first, then ask you to confirm before replacing anything.</p>
    <input type="file" accept="application/json,.json" onChange={restore} /></div></>;
}

function Surprise({ say }) {
  const [st, setSt] = useState(null), [pc, setPc] = useState(''), [np, setNp] = useState('');
  const load = () => jf('/api/surprise/status').then(setSt).catch(e => say(e.message));
  useEffect(() => { load(); }, []);
  if (!st) return <div className="empty">Loading…</div>;
  if (!st.unlocked) return <form className="card" style={{ maxWidth: 380, margin: '40px auto' }} onSubmit={e => { e.preventDefault(); jf('/api/surprise/unlock', J('POST', { passcode: pc })).then(load).catch(e => say(e.message)); }}>
    <h2>🔒 Secret surprises</h2><label>Passcode</label><input type="password" value={pc} onChange={e => setPc(e.target.value)} autoFocus /><div className="row"><button>Unlock</button></div></form>;
  return <><Collection kind="surprise" say={say} />
    <div className="card" style={{ marginTop: 22 }}><h3>Optional extra passcode</h3><p style={{ color: 'var(--muted)' }}>{st.hasPasscode ? 'A passcode is set.' : 'No passcode set.'} Leave empty and save to remove it.</p>
      <input type="password" placeholder="New passcode (4+ characters)" value={np} onChange={e => setNp(e.target.value)} style={{ maxWidth: 280 }} />
      <div className="row"><button onClick={() => jf('/api/surprise/passcode', J('PUT', { passcode: np })).then(() => { setNp(''); say('Saved ♡'); load(); }).catch(e => say(e.message))}>Save passcode</button></div></div></>;
}
