import { useEffect, useState } from 'react';
import Extra, { jf, J, fmt, Form, About, Backup } from './Extra.jsx';

export const NAV = [['home', 'Home'], ['memories', 'Memories'], ['about', 'About Us'], ['letters', 'Letters'], ['plans', 'Our Plans'], ['more', 'More']];
const TABS = {
  memories: [['journal', 'Journal'], ['timeline', 'Timeline'], ['gallery', 'Gallery'], ['place', 'Places']],
  letters: [['loveletters', 'Love Letters'], ['openwhen', 'Open When']],
  plans: [['bucket', 'Bucket List'], ['event', 'Events'], ['countdown', 'Countdowns']],
  more: [['song', 'Playlist'], ['surprise', 'Surprise'], ['clip', 'Clips'], ['share', 'Share'], ['settings', 'Settings']],
};
const F = (key, label, type = 'text', req = 0, opts) => ({ key, label, type, req, opts });
const DEF = [
  { key: 'places', name: 'Favorite Places', who: { James: "James's favorite place", Meng: "Meng's favorite place", Both: 'Our favorite place together' } },
  { key: 'foods', name: 'Favorite Foods', who: { James: "James's favorite food", Meng: "Meng's favorite food", Both: 'Our favorite food together' } },
  { key: 'colors', name: 'Favorite Colors', who: { James: "James's favorite color", Meng: "Meng's favorite color", Both: 'Our favorite color combination' } },
];
const Tabs = ({ tabs, value, onChange }) => <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={value === k ? 'on' : 'ghost'} onClick={() => onChange(k)}>{l}</button>)}</div>;

export default function Sections({ page, say, Memories }) {
  const [tabs, setTabs] = useState({});
  if (page === 'about') return <><About say={say} /><div style={{ height: 30 }} /><Favorites say={say} /></>;
  const list = TABS[page], t = tabs[page] || list[0][0];
  return <><Tabs tabs={list} value={t} onChange={k => setTabs({ ...tabs, [page]: k })} />
    {t === 'journal' ? <Memories say={say} /> : t === 'share' ? <Share say={say} /> : t === 'settings' ? <Settings say={say} /> : <Extra key={t} page={t} say={say} />}</>;
}

function Settings({ say }) {
  const [d, setD] = useState(null), [currentPassword, setCurrentPassword] = useState(''), [newPassword, setNewPassword] = useState(''), [confirmPassword, setConfirmPassword] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { jf('/api/settings').then(s => setD(s.startDate || '')).catch(e => say(e.message)); }, []);
  const save = v => jf('/api/settings', J('PUT', { startDate: v })).then(() => { setD(v); say('Relationship date saved ♡'); }).catch(e => say(e.message));
  const changePassword = async e => {
    e.preventDefault();
    if (newPassword.length < 10) return say('Your new password must have at least 10 characters.');
    if (newPassword !== confirmPassword) return say('The new passwords do not match.');
    setBusy(true);
    try {
      await jf('/api/change-password', J('POST', { currentPassword, newPassword }));
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      say('Password changed successfully ♡');
    } catch (err) { say(err.message); }
    finally { setBusy(false); }
  };
  return <><h1>Settings</h1>
    <div className="card"><h3>Relationship start date</h3><p style={{ color: 'var(--muted)' }}>Used for the live Days Together counter on Home.</p>
      {d !== null && <input type="date" value={d} style={{ maxWidth: 260 }} onChange={e => save(e.target.value)} />}</div>
    <div className="card settings-card"><h3>Change password</h3><p style={{ color: 'var(--muted)' }}>Change the password for the account you are currently signed in to. Your new password is securely hashed and never shown again.</p>
      <form onSubmit={changePassword} className="settings-form">
        <label>Current password</label><input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" required />
        <label>New password</label><input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" minLength={10} maxLength={72} required /><small className="field-hint">Use at least 10 characters. Avoid reusing a password from another website.</small>
        <label>Confirm new password</label><input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" minLength={10} maxLength={72} required />
        <div className="row"><button disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button></div>
      </form>
    </div>
    <div style={{ height: 18 }} /><Backup say={say} />
  </>;
}

function Favorites({ say }) {
  const [cats, setCats] = useState([]), [favs, setFavs] = useState([]), [act, setAct] = useState('places'), [form, setForm] = useState(null);
  const load = () => Promise.all([jf('/api/items/favcat'), jf('/api/items/fav')]).then(([c, f]) => { setCats(c); setFavs(f); }).catch(e => say(e.message));
  useEffect(() => { load(); }, []);
  const all = [...DEF, ...[...cats].reverse().map(c => ({ key: 'c' + c.id, name: c.name, desc: c.description, item: c }))];
  const cur = all.find(c => c.key === act) || all[0], entries = favs.filter(f => f.cat === cur.key);
  const entryForm = { kind: 'fav', photo: 1, fields: [F('title', 'Name / title', 'text', 1), F('description', 'Description', 'area'), F('owner', 'Whose favorite?', 'select', 1, ['James', 'Meng', 'Both']), F('added', 'Date added', 'date')] };
  const catForm = { kind: 'favcat', fields: [F('name', 'Category name', 'text', 1), F('description', 'Description (optional)', 'area')] };
  const delEntry = f => confirm('Delete this favorite?') && jf('/api/items/' + f.id, { method: 'DELETE' }).then(() => { say('Deleted'); load(); }).catch(e => say(e.message));
  const delCat = () => confirm(`Delete "${cur.name}" and all its entries? This can't be undone.`) && Promise.all([...entries.map(f => jf('/api/items/' + f.id, { method: 'DELETE' })), jf('/api/items/' + cur.item.id, { method: 'DELETE' })]).then(() => { setAct('places'); say('Category deleted'); load(); }).catch(e => say(e.message));
  return <>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 0 }}><h2>Our Favorites</h2><button onClick={() => setForm({ c: catForm })}>+ Create Category</button></div>
    <div className="tabs">{all.map(c => <button key={c.key} className={cur.key === c.key ? 'on' : 'ghost'} onClick={() => setAct(c.key)}>{c.name}</button>)}</div>
    <div className="card"><div className="row" style={{ marginTop: 0, justifyContent: 'space-between', alignItems: 'center' }}><h3>{cur.name}</h3>
      {cur.item && <div className="row" style={{ marginTop: 0 }}><button className="ghost sm" onClick={() => setForm({ c: catForm, item: cur.item })}>Edit category</button><button className="ghost sm" onClick={delCat}>Delete category</button></div>}</div>
      {cur.desc && <p style={{ color: 'var(--muted)' }}>{cur.desc}</p>}
      <div className="cols">{['James', 'Meng', 'Both'].map(w => { const es = entries.filter(e => e.owner === w); return <div key={w} style={{ background: w === 'James' ? '#eaf6fd' : w === 'Meng' ? '#fdeef4' : '#fff7d6', borderRadius: 18, padding: 14 }}>
        <b>{cur.who ? cur.who[w] : w === 'Both' ? 'Both of us' : w + "'s"}</b>
        {es.length ? es.map(e => <div className="fav" key={e.id}>{e.photo && <img src={'/uploads/' + e.photo} alt="" />}<div style={{ flex: 1 }}><b>{e.title}</b>{e.description && <div>{e.description}</div>}{e.added && <small style={{ color: 'var(--muted)' }}>{fmt(e.added)}</small>}
          <div className="row" style={{ marginTop: 4 }}><button className="ghost sm" onClick={() => setForm({ c: entryForm, item: e })}>Edit</button><button className="ghost sm" onClick={() => delEntry(e)}>Delete</button></div></div></div>) : <p style={{ color: 'var(--muted)' }}>Nothing yet ♡</p>}
        <button className="sm" onClick={() => setForm({ c: entryForm, preset: { cat: cur.key, owner: w } })}>+ Add</button></div>; })}</div></div>
    {form && <Form c={form.c} item={form.item} preset={form.preset} close={() => setForm(null)} done={() => { setForm(null); load(); }} say={say} />}</>;
}

function Share({ say }) {
  const [sh, setSh] = useState(null), [mems, setMems] = useState([]), [tl, setTl] = useState([]), [cats, setCats] = useState([]);
  const [sel, setSel] = useState({ memories: [], timeline: [], favcats: [], profiles: false });
  const load = () => jf('/api/share').then(s => { setSh(s); setSel({ memories: [], timeline: [], favcats: [], profiles: false, ...s.sel }); }).catch(e => say(e.message));
  useEffect(() => { load(); jf('/api/memories').then(setMems); jf('/api/items/timeline').then(setTl); jf('/api/items/favcat').then(setCats); }, []);
  const put = (b, msg) => jf('/api/share', J('PUT', b)).then(() => { if (msg) say(msg); load(); }).catch(e => say(e.message));
  const tog = (k, v) => setSel(s => ({ ...s, [k]: s[k].includes(v) ? s[k].filter(x => x !== v) : [...s[k], v] }));
  const Chk = ({ on, onChange, children }) => <label className="chk"><input type="checkbox" checked={on} onChange={onChange} />{children}</label>;
  if (!sh) return <div className="empty">Loading…</div>;
  const link = sh.token ? `${location.origin}/share/${sh.token}` : '';
  return <><h1>Share a view-only page</h1>
    <div className="card"><p>Friends can open the link <b>without logging in</b>, but can only look. Love letters, surprises, and settings are never shared.</p>
      <div className="row"><button className={sh.enabled ? 'danger' : ''} onClick={() => put({ enabled: !sh.enabled, sel }, sh.enabled ? 'Sharing turned off' : 'Sharing turned on')}>{sh.enabled ? 'Turn sharing off' : 'Turn sharing on'}</button>
        {sh.token && <button className="ghost" onClick={() => confirm('The old link will stop working. Continue?') && put({ regenerate: true }, 'New link created')}>Regenerate link</button>}</div>
      {sh.enabled && link && <><label>Share link</label><input readOnly value={link} onFocus={e => e.target.select()} /><div className="row"><button className="on" onClick={() => navigator.clipboard.writeText(link).then(() => say('Link copied ♡')).catch(() => say('Select the link and copy it.'))}>Copy link</button></div></>}
      {!sh.enabled && <p style={{ color: 'var(--muted)' }}>Sharing is off, so the link does not work.</p>}</div>
    <div className="card" style={{ marginTop: 18 }}><h3>Choose what to publish</h3><p style={{ color: 'var(--muted)' }}>Nothing is shared unless you tick it. Photos shared are the ones inside the memories and entries you pick.</p>
      <Chk on={sel.profiles} onChange={() => setSel({ ...sel, profiles: !sel.profiles })}>Our profiles (About Us)</Chk>
      <h4>Favorite categories</h4>{[...DEF.map(d => [d.key, d.name]), ...cats.map(c => ['c' + c.id, c.name])].map(([k, l]) => <Chk key={k} on={sel.favcats.includes(k)} onChange={() => tog('favcats', k)}>{l}</Chk>)}
      <h4>Memories</h4>{mems.length ? mems.map(m => <Chk key={m.id} on={sel.memories.includes(m.id)} onChange={() => tog('memories', m.id)}>{m.title} · {fmt(m.date)}</Chk>) : <p style={{ color: 'var(--muted)' }}>No memories yet.</p>}
      <h4>Timeline milestones</h4>{tl.length ? tl.map(m => <Chk key={m.id} on={sel.timeline.includes(m.id)} onChange={() => tog('timeline', m.id)}>{m.title} · {fmt(m.date)}</Chk>) : <p style={{ color: 'var(--muted)' }}>No milestones yet.</p>}
      <div className="row"><button onClick={() => put({ sel }, 'Selection saved ♡')}>Save selection</button></div></div></>;
}

export function PublicView({ token }) {
  const [d, setD] = useState(null), [err, setErr] = useState('');
  useEffect(() => { fetch('/api/public/' + token).then(r => r.ok ? r.json() : Promise.reject()).then(setD).catch(() => setErr('This link is not available.')); }, [token]);
  if (err) return <div className="center"><div className="card"><h2>🌙 {err}</h2></div></div>;
  if (!d) return <div className="center">Loading…</div>;
  const ph = f => `/api/public/${token}/photo/${f}`, empty = !d.memories.length && !d.timeline.length && !d.profiles.length && !d.favcats.length;
  return <main>
    <div style={{ textAlign: 'center', padding: '30px 0' }}><h1 style={{ fontSize: '2.4rem' }}>✦ Our Little Universe</h1><p style={{ color: 'var(--muted)' }}>A little corner of the internet, shared with you ♡</p></div>
    {empty && <div className="empty">Nothing has been shared yet.</div>}
    {d.profiles.length > 0 && <><h2>About us</h2><div className="grid2">{d.profiles.map(p => <div className="card" key={p.id}>{p.photo && <img className="avatar" src={ph(p.photo)} alt="" />}<h3>{p.owner}{p.nickname ? ` “${p.nickname}”` : ''}</h3>
      {p.birthday && <p><b>Birthday:</b> {fmt(p.birthday)}</p>}{p.about && <p>{p.about}</p>}{p.hobbies && <p><b>Hobbies:</b> {p.hobbies}</p>}</div>)}</div></>}
    {d.memories.length > 0 && <><h2 style={{ marginTop: 30 }}>Memories</h2><div className="grid">{d.memories.map(m => <div className="card mem" style={{ cursor: 'default' }} key={m.id}>
      <div className="ph" style={m.photos[0] ? { backgroundImage: `url(${ph(m.photos[0])})` } : {}} /><div className="b"><span className="chip">{m.category}</span><h3>{m.title}</h3><small style={{ color: 'var(--muted)' }}>{fmt(m.date)}</small>
        <p style={{ whiteSpace: 'pre-wrap' }}>{m.description}</p>{m.photos.length > 1 && <div className="thumbs">{m.photos.slice(1).map(p => <a key={p} href={ph(p)} target="_blank" rel="noreferrer"><img src={ph(p)} alt="" /></a>)}</div>}</div></div>)}</div></>}
    {d.timeline.length > 0 && <><h2 style={{ marginTop: 30 }}>Our timeline</h2><div className="grid">{d.timeline.map(t => <div className="card" key={t.id}>{t.photo && <img className="pic" src={ph(t.photo)} alt="" />}<h3>{t.title}</h3><small>{fmt(t.date)}</small><p>{t.description}</p></div>)}</div></>}
    {d.favcats.map(c => <section key={c.key}><h2 style={{ marginTop: 30 }}>{c.name}</h2>{c.description && <p style={{ color: 'var(--muted)' }}>{c.description}</p>}
      <div className="grid">{d.favs.filter(f => f.cat === c.key).map(f => <div className="card" key={f.id}>{f.photo && <img className="pic" src={ph(f.photo)} alt="" />}<span className="chip">{f.owner}</span><h3>{f.title}</h3><p>{f.description}</p></div>)}</div></section>)}
    <p style={{ textAlign: 'center', color: 'var(--muted)', marginTop: 40 }}>View-only page ♡</p></main>;
}
