// Booking Hub staff app: Setup (owners) and Reports.
import { html, useState, useEffect } from '../lib.js';
import { hrefFor, go, copyText } from '../util.js';
import { Icon, PageHead, Empty, Modal, Tabs, confirmDialog, toast, toastError } from '../ui.js';
import * as R from './rules.js';
import { useS, getS, setS, bk, today, money, bookLink, Swatch, PhotoField, photo } from './staff.js';

export const SETUP_TABS = [
  { id: 'services', label: 'Classes & services', icon: 'list', sub: 'What customers can book. Classes have set times and spots; appointments let customers pick a free time.' },
  { id: 'team', label: 'Team', icon: 'users', sub: 'The coaches, trainers and therapists customers book with. They don\'t need to sign in.' },
  { id: 'hours', label: 'Hours & rules', icon: 'clock', sub: 'When you\'re open, and how far ahead customers can book and cancel.' },
  { id: 'packages', label: 'Packages', icon: 'tag', sub: 'Class packs and memberships you sell. Give one to a customer on their customer page.' },
  { id: 'page', label: 'Booking page', icon: 'link', sub: 'What customers see, and the link you share with them.' },
  { id: 'messages', label: 'WhatsApp messages', icon: 'whatsapp', sub: 'The messages the WhatsApp buttons type out for you. You can change any word before sending.' },
];

// bkSettingsSave answers with the new settings (not a table change), so they're folded in here.
const saveSettings = async (patch, msg = 'Saved.') => {
  try { const r = await bk('bkSettingsSave', { settings: patch }); setS({ settings: r.data }); toast(msg); return true; } catch (e) { toastError(e); return false; }
};

function SaveBar({ dirty, busy, onSave, onReset }) {
  return html`<div class=${'bk-savebar' + (dirty ? ' on' : '')}>
    <span>${dirty ? 'You have changes that aren\'t saved yet.' : 'All saved.'}</span>
    ${dirty && html`<button class="btn btn-ghost" onClick=${onReset}>Undo</button>`}
    <button class="btn btn-primary" disabled=${!dirty || busy} onClick=${onSave}>${busy ? 'Saving…' : 'Save changes'}</button>
  </div>`;
}
// Local copy of part of the settings, saved with one button.
function useDraft(pick) {
  const s = useS();
  const [draft, setDraft] = useState(() => pick(s.settings));
  const [busy, setBusy] = useState(false);
  const base = JSON.stringify(pick(s.settings));
  const dirty = JSON.stringify(draft) !== base;
  const save = async (patch = draft) => { setBusy(true); const ok = await saveSettings(patch); setBusy(false); if (ok) setDraft(pick(getS().settings)); };
  return { s, draft, setDraft, dirty, busy, save, reset: () => setDraft(pick(s.settings)) };
}

// ── Classes & services ────────────────────────────────────────────────────
function ServiceEditor({ x, kind, onClose }) {
  const s = useS();
  const k = x?.kind || kind;
  const team = s.settings.team || [];
  const [f, setF] = useState(() => ({ name: x?.name || '', description: x?.description || '', duration_min: x?.duration_min || (k === 'class' ? 60 : 60),
    price: x?.price ?? '', capacity: x?.capacity || (k === 'class' ? 12 : 1), max_people: x?.max_people || 1, buffer_min: x?.buffer_min || 0,
    staff: x?.staff || (k === 'appointment' ? team.map((m) => m.id) : []), color: x?.color || R.COLORS[(s.services.length) % R.COLORS.length], is_active: x ? x.is_active !== false : true,
    photo: x?.photo || null }));
  const [busy, setBusy] = useState(false);
  const set = (key, v) => setF((o) => ({ ...o, [key]: v }));
  const inp = (key) => (e) => set(key, e.target.value);
  const save = async () => {
    setBusy(true);
    try { await bk('bkServiceSave', { service: { ...f, id: x?.id, kind: k } }); toast(x ? 'Saved.' : `${f.name} added.`); onClose(); } catch (e) { toastError(e); }
    setBusy(false);
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete ${x.name}?`, message: 'Only possible when it has never been booked or put on the timetable. Otherwise switch off "Show on the booking page".', confirmLabel: 'Delete', danger: true }))) return;
    try { await bk('bkServiceDelete', { id: x.id }); toast('Deleted.'); onClose(); } catch (e) { toastError(e); }
  };
  return html`<${Modal} title=${x ? 'Edit ' + x.name : k === 'class' ? 'New class' : 'New appointment service'} onClose=${onClose} footer=${html`
      ${x && html`<button class="btn btn-ghost-danger bk-foot-left" onClick=${remove}><${Icon} name="trash" size=${16} />Delete</button>`}
      <button class="btn" onClick=${onClose}>Cancel</button>
      <button class="btn btn-primary" disabled=${busy || !f.name.trim()} onClick=${save}>Save</button>`}>
    <div class="form-grid">
      <label class="field field-wide"><span class="field-label">Name</span><input value=${f.name} placeholder=${k === 'class' ? 'e.g. Morning Yoga Flow' : 'e.g. Sports Massage'} onInput=${inp('name')} /></label>
      <label class="field field-wide"><span class="field-label">Description <span class="muted">(shown on the booking page)</span></span>
        <textarea rows="2" value=${f.description} onInput=${inp('description')}></textarea></label>
      <label class="field"><span class="field-label">Minutes</span><input type="number" min="5" max="720" step="5" value=${f.duration_min} onInput=${inp('duration_min')} /></label>
      <label class="field"><span class="field-label">Price (${s.settings.currency || 'RM'})</span><input type="number" min="0" step="0.01" value=${f.price} placeholder="Empty = no price shown, 0 = free" onInput=${inp('price')} /></label>
      ${k === 'class' ? html`
        <label class="field"><span class="field-label">Spots per class</span><input type="number" min="1" max="500" value=${f.capacity} onInput=${inp('capacity')} />
          <span class="field-hint">You can change it for one class on the timetable.</span></label>
        <label class="field"><span class="field-label">People per booking</span><input type="number" min="1" max="50" value=${f.max_people} onInput=${inp('max_people')} />
          <span class="field-hint">More than 1 lets customers bring friends.</span></label>
        <label class="field field-wide"><span class="field-label">Usual coach</span><select value=${f.staff[0] || ''} onChange=${(e) => set('staff', e.target.value ? [e.target.value] : [])}>
          <option value="">—</option>${team.map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select></label>`
      : html`
        <div class="field field-wide"><span class="field-label">Who does it</span>
          ${team.length ? html`<div class="chip-picker">${team.map((m) => { const on = f.staff.includes(m.id); return html`<button type="button" key=${m.id} class=${'chip' + (on ? ' on' : '')}
            aria-pressed=${on} onClick=${() => set('staff', on ? f.staff.filter((y) => y !== m.id) : [...f.staff, m.id])}>${on && html`<${Icon} name="check" size=${12} />`}${m.name}</button>`; })}</div>
            <span class="field-hint">${f.staff.length ? 'Customers can pick one of them, or "anyone". Each person can only take one booking at a time.' : 'Nobody in particular — set how many bookings can happen at the same time below.'}</span>`
          : html`<span class="field-hint">Add your team first (Setup → Team) to let customers pick who they book with.</span>`}</div>
        ${!f.staff.length && html`<label class="field"><span class="field-label">Bookings at the same time</span><input type="number" min="1" max="500" value=${f.capacity} onInput=${inp('capacity')} />
          <span class="field-hint">e.g. 2 massage rooms = 2</span></label>`}
        <label class="field"><span class="field-label">Break after (minutes)</span><input type="number" min="0" max="240" step="5" value=${f.buffer_min} onInput=${inp('buffer_min')} />
          <span class="field-hint">Time to tidy up before the next booking.</span></label>
        <label class="field"><span class="field-label">People per booking</span><input type="number" min="1" max="50" value=${f.max_people} onInput=${inp('max_people')} /></label>`}
      <div class="field-wide"><${PhotoField} value=${f.photo} onChange=${(v) => set('photo', v)} label="Photo (shown on the booking page)"
        hint="A real photo of this class or treatment — your room, your equipment, your coach at work. Landscape works best." /></div>
      <div class="field field-wide"><span class="field-label">Colour <span class="muted">(when there's no photo, and in your calendar)</span></span><div class="bk-colours">${R.COLORS.map((c) => html`<button type="button" key=${c} class=${'bk-colour' + (f.color === c ? ' on' : '')}
        style=${{ background: c }} aria-label=${'Colour ' + c} aria-pressed=${f.color === c} onClick=${() => set('color', c)}></button>`)}</div></div>
    </div>
    <label class="switch-row"><span class="switch"><input type="checkbox" checked=${f.is_active} onChange=${(e) => set('is_active', e.target.checked)} /><span></span></span>
      <span>Show on the booking page</span></label>
  <//>`;
}

function Services() {
  const s = useS();
  const [edit, setEdit] = useState(null); // { x } or { kind }
  const team = (ids) => (s.settings.team || []).filter((m) => (ids || []).includes(m.id)).map((m) => m.name).join(', ');
  const group = (kind) => s.services.filter((x) => x.kind === kind);
  const card = (x) => html`<li key=${x.id}><button class=${'bk-svc' + (x.is_active === false ? ' off' : '') + (x.photo ? ' has-photo' : '')} onClick=${() => setEdit({ x })}>
    ${x.photo && html`<span class="bk-svc-photo"><img src=${photo(x.photo)} alt="" loading="lazy" /></span>`}
    <span class="bk-svc-top"><b><${Swatch} color=${x.color} />${x.name}</b><span>${x.price != null ? money(x.price) : ''}</span></span>
    <span class="muted small">${[R.fmtDuration(x.duration_min), x.kind === 'class' ? `${x.capacity} spots` : (x.staff || []).length ? team(x.staff) : `${x.capacity} at a time`,
      x.kind === 'class' && team(x.staff), x.max_people > 1 && `up to ${x.max_people} per booking`, x.buffer_min && `${x.buffer_min} min break`].filter(Boolean).join(' · ')}</span>
    ${x.is_active === false && html`<span class="pill pill-neutral pill-sm">Hidden from the booking page</span>`}
  </button></li>`;
  return html`
    ${['class', 'appointment'].map((kind) => html`<section class="card bk-svc-group" key=${kind}>
      <header class="card-head"><div><h2>${R.KINDS[kind].plural}</h2><p class="muted small">${R.KINDS[kind].hint}</p></div>
        <button class="btn btn-sm" onClick=${() => setEdit({ kind })}><${Icon} name="plus" size=${14} />Add ${kind === 'class' ? 'a class' : 'an appointment'}</button></header>
      ${group(kind).length ? html`<ul class="bk-svcs">${group(kind).map(card)}</ul>` : html`<p class="muted">None yet.</p>`}
      ${kind === 'class' && group(kind).length > 0 && html`<p class="small"><a class="link" href=${hrefFor('timetable', { add: 1 })}>Put classes on the timetable →</a></p>`}
    </section>`)}
    ${edit && html`<${ServiceEditor} x=${edit.x} kind=${edit.kind} onClose=${() => setEdit(null)} />`}`;
}

// ── Team ──────────────────────────────────────────────────────────────────
function Team() {
  const { draft, setDraft, dirty, busy, save, reset } = useDraft((st) => ({ team: (st.team || []).map((m) => ({ ...m })) }));
  const set = (i, patch) => setDraft({ team: draft.team.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  return html`<section class="card">
      ${draft.team.length ? html`<ul class="bk-team">${draft.team.map((m, i) => html`<li key=${m.id || i} class=${m.active === false ? 'off' : ''}>
        <div class="form-grid bk-team-grid">
          <label class="field"><span class="field-label">Name</span><input value=${m.name} onInput=${(e) => set(i, { name: e.target.value })} /></label>
          <label class="field"><span class="field-label">Role <span class="muted">(shown to customers)</span></span><input value=${m.role || ''} placeholder="e.g. Yoga coach" onInput=${(e) => set(i, { role: e.target.value })} /></label>
        </div>
        <div class="field"><span class="field-label">Works on <span class="muted">(for online appointments; none picked = every open day)</span></span><div class="chip-picker">
          ${R.WEEK.map((d) => { const on = (m.days || []).includes(d); return html`<button type="button" key=${d} class=${'chip' + (on ? ' on' : '')} aria-pressed=${on}
            onClick=${() => set(i, { days: on ? m.days.filter((x) => x !== d) : [...(m.days || []), d] })}>${R.WEEKDAY_NAMES[d].slice(0, 3)}</button>`; })}</div></div>
        <div class="bk-team-foot">
          <label class="switch-row"><span class="switch"><input type="checkbox" checked=${m.active !== false} onChange=${(e) => set(i, { active: e.target.checked })} /><span></span></span>
            <span>Takes online bookings</span></label>
          <button class="btn btn-sm btn-ghost-danger" onClick=${() => setDraft({ team: draft.team.filter((_, j) => j !== i) })}><${Icon} name="trash" size=${13} />Remove</button>
        </div>
      </li>`)}</ul>` : html`<p class="muted">Nobody yet. Add the people customers book with.</p>`}
      <button class="btn" onClick=${() => setDraft({ team: [...draft.team, { name: '', role: '', days: [], active: true }] })}><${Icon} name="plus" size=${16} />Add a person</button>
    </section>
    <${SaveBar} dirty=${dirty} busy=${busy} onSave=${() => save()} onReset=${reset} />`;
}

// ── Hours & rules ────────────────────────────────────────────────────────
function Hours() {
  const { s, draft, setDraft, dirty, busy, save, reset } = useDraft((st) => ({ hours: st.hours, closedDates: st.closedDates || [], slotStep: st.slotStep, minNoticeHours: st.minNoticeHours,
    maxDaysAhead: st.maxDaysAhead, cancelHours: st.cancelHours, autoConfirm: st.autoConfirm, waitlist: st.waitlist, askEmail: st.askEmail }));
  const [closed, setClosed] = useState('');
  const setDay = (d, v) => setDraft({ ...draft, hours: { ...draft.hours, [d]: v } });
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const t = today();
  return html`<div class="dash-grid">
      <section class="card">
        <header class="card-head"><h2>Opening hours</h2></header>
        <ul class="bk-hours">${R.WEEK.map((d) => { const h = draft.hours?.[d]; return html`<li key=${d}>
          <label class="switch-row"><span class="switch"><input type="checkbox" checked=${!!h} onChange=${(e) => setDay(d, e.target.checked ? { open: '09:00', close: '18:00' } : null)} /><span></span></span>
            <span class="bk-hours-day">${R.WEEKDAY_NAMES[d]}</span></label>
          ${h ? html`<span class="bk-hours-times"><input type="time" value=${h.open} onInput=${(e) => setDay(d, { ...h, open: e.target.value })} aria-label=${R.WEEKDAY_NAMES[d] + ' opens'} />
            <span class="muted">to</span><input type="time" value=${h.close} onInput=${(e) => setDay(d, { ...h, close: e.target.value })} aria-label=${R.WEEKDAY_NAMES[d] + ' closes'} /></span>`
            : html`<span class="muted">Closed</span>`}</li>`; })}</ul>
        <h3 class="bk-sub">Closed on (holidays)</h3>
        <div class="inline-form"><input type="date" min=${t} value=${closed} onChange=${(e) => setClosed(e.target.value)} />
          <button class="btn btn-sm" disabled=${!R.isDate(closed)} onClick=${() => { setDraft({ ...draft, closedDates: [...new Set([...draft.closedDates, closed])].sort() }); setClosed(''); }}>Add</button></div>
        ${draft.closedDates.length > 0 && html`<div class="chips bk-closed">${draft.closedDates.map((d) => html`<button key=${d} class="chip" onClick=${() => setDraft({ ...draft, closedDates: draft.closedDates.filter((x) => x !== d) })}>
          ${R.fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} <${Icon} name="x" size=${12} /></button>`)}</div>`}
        <p class="muted small">Appointments can only be booked inside opening hours. Classes on the timetable aren't affected — cancel those separately.</p>
      </section>
      <section class="card">
        <header class="card-head"><h2>Booking rules</h2></header>
        <div class="form-grid">
          <label class="field"><span class="field-label">Appointment times every</span><select value=${draft.slotStep} onChange=${(e) => setDraft({ ...draft, slotStep: Number(e.target.value) })}>
            ${[10, 15, 20, 30, 45, 60, 90, 120].map((n) => html`<option value=${n}>${n} minutes</option>`)}</select></label>
          <label class="field"><span class="field-label">Book at least … hours ahead</span><input type="number" min="0" max="720" value=${draft.minNoticeHours} onInput=${set('minNoticeHours')} /></label>
          <label class="field"><span class="field-label">Book up to … days ahead</span><input type="number" min="1" max="365" value=${draft.maxDaysAhead} onInput=${set('maxDaysAhead')} /></label>
          <label class="field"><span class="field-label">Cancel online until … hours before</span><input type="number" min="0" max="720" value=${draft.cancelHours} onInput=${set('cancelHours')} />
            <span class="field-hint">After that they have to message you.</span></label>
        </div>
        <div class="switch-list">
          <label class="switch-row"><span class="switch"><input type="checkbox" checked=${!draft.autoConfirm} onChange=${(e) => setDraft({ ...draft, autoConfirm: !e.target.checked })} /><span></span></span>
            <span>Approve online bookings yourself <span class="muted small">(otherwise they're confirmed straight away)</span></span></label>
          <label class="switch-row"><span class="switch"><input type="checkbox" checked=${draft.waitlist} onChange=${set('waitlist')} /><span></span></span>
            <span>Waitlist for full classes <span class="muted small">(people move up automatically when someone cancels)</span></span></label>
          <label class="switch-row"><span class="switch"><input type="checkbox" checked=${draft.askEmail} onChange=${set('askEmail')} /><span></span></span>
            <span>Also ask for an email address</span></label>
        </div>
      </section>
    </div>
    <${SaveBar} dirty=${dirty} busy=${busy} onSave=${() => save({ ...draft, slotStep: Number(draft.slotStep) })} onReset=${reset} />`;
}

// ── Packages ──────────────────────────────────────────────────────────────
function Packages() {
  const { s, draft, setDraft, dirty, busy, save, reset } = useDraft((st) => ({ passTypes: (st.passTypes || []).map((p) => ({ ...p })) }));
  const set = (i, patch) => setDraft({ passTypes: draft.passTypes.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  return html`<section class="card">
      ${draft.passTypes.length ? html`<ul class="bk-team">${draft.passTypes.map((p, i) => html`<li key=${p.id || i}>
        <div class="form-grid bk-pack-grid">
          <label class="field"><span class="field-label">Name</span><input value=${p.name} placeholder="e.g. 10-Class Pass" onInput=${(e) => set(i, { name: e.target.value })} /></label>
          <label class="field"><span class="field-label">Credits</span><input type="number" min="1" value=${p.credits ?? ''} placeholder="Unlimited" onInput=${(e) => set(i, { credits: e.target.value === '' ? null : e.target.value })} /></label>
          <label class="field"><span class="field-label">Valid for (days)</span><input type="number" min="1" value=${p.validDays ?? ''} placeholder="No expiry" onInput=${(e) => set(i, { validDays: e.target.value === '' ? null : e.target.value })} /></label>
          <label class="field"><span class="field-label">Price (${s.settings.currency || 'RM'})</span><input type="number" min="0" step="0.01" value=${p.price ?? ''} onInput=${(e) => set(i, { price: e.target.value })} /></label>
          <label class="field"><span class="field-label">For</span><select value=${p.for_kind || 'all'} onChange=${(e) => set(i, { for_kind: e.target.value })}>
            <option value="all">Everything</option><option value="class">Classes</option><option value="appointment">Appointments</option></select></label>
          <button class="btn btn-sm btn-ghost-danger bk-pack-del" aria-label="Remove" onClick=${() => setDraft({ passTypes: draft.passTypes.filter((_, j) => j !== i) })}><${Icon} name="trash" size=${14} /></button>
        </div></li>`)}</ul>` : html`<p class="muted">No packages yet — e.g. "10-Class Pass" (10 credits, 90 days) or "Monthly Unlimited" (unlimited, 30 days).</p>`}
      <button class="btn" onClick=${() => setDraft({ passTypes: [...draft.passTypes, { name: '', credits: 10, validDays: 90, price: '', for_kind: 'class' }] })}><${Icon} name="plus" size=${16} />Add a package</button>
      <p class="muted small">Customers pay you as usual (cash, transfer…). Then open their customer page → New pass. Each booking paid with a pass uses one credit per person; cancelling gives it back.</p>
    </section>
    <${SaveBar} dirty=${dirty} busy=${busy} onSave=${() => save()} onReset=${reset} />`;
}

// ── Booking page & link ──────────────────────────────────────────────────
function PageSetup() {
  const { s, draft, setDraft, dirty, busy, save, reset } = useDraft((st) => ({ businessName: st.businessName || '', about: st.about || '', address: st.address || '',
    whatsapp: st.whatsapp ? R.fmtPhone(st.whatsapp) : '', currency: st.currency || 'RM', policy: st.policy || '' }));
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const link = bookLink();
  const newLink = async () => {
    if (!(await confirmDialog({ title: 'Make a new booking link?', message: 'The old link stops working straight away — anyone who has it (Instagram bio, old messages) will see "not active". Customers\' own booking links keep working.', confirmLabel: 'New link', danger: true }))) return;
    saveSettings({ newLink: true }, 'New link made — share it again.');
  };
  return html`<div class="dash-grid">
      <section class="card">
        <header class="card-head"><h2>Your booking link</h2>${s.settings.bookActive ? html`<span class="pill pill-good pill-sm">On</span>` : html`<span class="pill pill-bad pill-sm">Off</span>`}</header>
        <div class="url-box"><code class="break">${link}</code></div>
        <div class="page-actions bk-link-acts">
          <button class="btn btn-primary" onClick=${async () => { await copyText(link); toast('Booking link copied.'); }}><${Icon} name="copy" size=${16} />Copy</button>
          <a class="btn" href=${link} target="_blank" rel="noopener"><${Icon} name="external" size=${16} />Open</a>
          <a class="btn btn-wa btn-wa-soft" href=${'https://wa.me/?text=' + encodeURIComponent('Book your next class or appointment here: ' + link)} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Share</a>
        </div>
        <p class="muted small">Put it in your Instagram / TikTok bio, WhatsApp Business profile and Google listing.</p>
        <div class="page-actions">
          <button class="btn btn-sm btn-ghost" onClick=${() => saveSettings({ bookActive: !s.settings.bookActive }, s.settings.bookActive ? 'Booking link turned off.' : 'Booking link turned on.')}>
            <${Icon} name="power" size=${14} />${s.settings.bookActive ? 'Turn off (pause online booking)' : 'Turn on'}</button>
          <button class="btn btn-sm btn-ghost-danger" onClick=${newLink}><${Icon} name="refresh" size=${14} />New link</button>
        </div>
      </section>
      <section class="card">
        <header class="card-head"><h2>Cover photo</h2></header>
        <${PhotoField} value=${s.settings.cover} ratio="16 / 9" label="The big photo at the top of your booking page"
          onChange=${(v) => saveSettings({ cover: v }, v ? 'Cover photo saved.' : 'Cover photo removed.')}
          hint="Your studio or shop as customers see it — the room, the counter, the space. Wide (landscape) photos work best." />
      </section>
      <section class="card">
        <header class="card-head"><h2>Shown on the booking page</h2></header>
        <div class="form-grid">
          <label class="field field-wide"><span class="field-label">Business name</span><input value=${draft.businessName} placeholder="e.g. GIG Studio" onInput=${set('businessName')} /></label>
          <label class="field field-wide"><span class="field-label">About <span class="muted">(one or two lines)</span></span><textarea rows="2" value=${draft.about} onInput=${set('about')}></textarea></label>
          <label class="field field-wide"><span class="field-label">Address</span><input value=${draft.address} onInput=${set('address')} /></label>
          <label class="field"><span class="field-label">WhatsApp number</span><input type="tel" value=${draft.whatsapp} placeholder="012-345 6789" onInput=${set('whatsapp')} />
            <span class="field-hint">Customers tap “WhatsApp us” to reach this number.</span></label>
          <label class="field"><span class="field-label">Currency</span><input value=${draft.currency} maxLength="5" onInput=${set('currency')} /></label>
          <label class="field field-wide"><span class="field-label">Note for customers <span class="muted">(shown before they book)</span></span>
            <textarea rows="2" value=${draft.policy} placeholder="e.g. Please arrive 10 minutes early. Bring a towel." onInput=${set('policy')}></textarea></label>
        </div>
      </section>
    </div>
    <${SaveBar} dirty=${dirty} busy=${busy} onSave=${() => save()} onReset=${reset} />`;
}

// ── WhatsApp messages ────────────────────────────────────────────────────
function Messages() {
  const { s, draft, setDraft, dirty, busy, save, reset } = useDraft((st) => ({ messages: { ...st.messages } }));
  const t = today();
  const sample = { customer_name: 'Siti Aminah', booking_no: 'B-1042', service_name: s.services[0]?.name || 'Morning Yoga', date: R.addDays(t, 1), start: '07:30', staff_name: (s.settings.team || [])[0]?.name || 'Aina', people: 1 };
  return html`<div class="bk-msgs">${Object.keys(R.DEFAULT_MESSAGES).map((k) => html`<section class="card" key=${k}>
      <header class="card-head"><h2>${R.MESSAGE_KINDS[k].label}</h2>
        ${draft.messages[k] !== R.DEFAULT_MESSAGES[k] && html`<button class="btn btn-sm btn-ghost" onClick=${() => setDraft({ messages: { ...draft.messages, [k]: R.DEFAULT_MESSAGES[k] } })}>Use the original</button>`}</header>
      <textarea rows="3" value=${draft.messages[k]} onInput=${(e) => setDraft({ messages: { ...draft.messages, [k]: e.target.value } })}></textarea>
      <p class="msg-preview small"><span class="muted">Preview: </span>${R.fillMessage(draft.messages[k], sample, { business: s.settings.businessName, link: 'https://…/book.html#m=…' })}</p>
    </section>`)}
    <p class="muted small">Fill-ins: ${R.MESSAGE_TAGS.map((x) => html`<code key=${x}>${x}</code> `)} — {link} is the customer's own page to check or cancel their booking.</p>
  </div>
  <${SaveBar} dirty=${dirty} busy=${busy} onSave=${() => save()} onReset=${reset} />`;
}

export function Setup({ tab }) {
  const cur = SETUP_TABS.find((x) => x.id === tab) || SETUP_TABS[0];
  return html`
    <${PageHead} title=${cur.label} sub=${cur.sub} />
    ${cur.id === 'services' ? html`<${Services} />` : cur.id === 'team' ? html`<${Team} />` : cur.id === 'hours' ? html`<${Hours} />`
      : cur.id === 'packages' ? html`<${Packages} />` : cur.id === 'page' ? html`<${PageSetup} />` : html`<${Messages} />`}`;
}

// ── Reports ──────────────────────────────────────────────────────────────
function Bars({ rows, unit = '' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return html`<div class="bars">${rows.map((r) => html`<div class="bar-row" key=${r.label} data-tip=${r.tip || ''}>
    <span class="bar-label">${r.color && html`<span class="dot" style=${{ background: r.color }}></span>`}${r.label}</span>
    <span class="bar-track"><span class="bar" style=${{ width: `calc((100% - 44px) * ${r.value / max})` }}><span class="seg seg-used" style=${{ flexGrow: 1 }}></span></span>
      <span class="bar-value">${r.text ?? r.value}${unit}</span></span></div>`)}</div>`;
}

export function Reports({ query }) {
  const s = useS();
  const t = today();
  const days = [7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 30;
  const from = R.addDays(t, -(days - 1));
  const inRange = s.bookings.filter((b) => b.date >= from && b.date <= t);
  const ppl = (l) => l.reduce((n, b) => n + (Number(b.people) || 1), 0);
  const came = inRange.filter((b) => b.status === 'checked_in'), noshow = inRange.filter((b) => b.status === 'no_show'), cancelled = inRange.filter((b) => b.status === 'cancelled');
  const attendance = came.length + noshow.length ? Math.round((100 * ppl(came)) / (ppl(came) + ppl(noshow))) : null;
  const paid = inRange.filter((b) => b.paid && b.pay_method !== 'pass').reduce((n, b) => n + (Number(b.price) || 0) * (Number(b.people) || 1), 0);
  const passSales = s.passes.filter((p) => p.created_at.slice(0, 10) >= from).reduce((n, p) => n + (Number(p.price) || 0), 0);
  const online = inRange.filter((b) => b.source === 'online' && b.status !== 'cancelled').length;
  const live = inRange.filter((b) => b.status !== 'cancelled');
  // Classes: how full they were on average.
  const sessions = s.sessions.filter((x) => x.date >= from && x.date <= t && x.status !== 'cancelled');
  const byClass = s.services.filter((x) => x.kind === 'class').map((svc) => {
    const list = sessions.filter((x) => x.service_id === svc.id);
    const fill = list.length ? list.reduce((n, x) => n + Math.min(1, R.sessionTaken(x.id, s.bookings) / (x.capacity || 1)), 0) / list.length : 0;
    return { label: svc.name, color: svc.color, value: Math.round(fill * 100), text: Math.round(fill * 100) + '%', tip: `${list.length} classes`, n: list.length };
  }).filter((r) => r.n).sort((a, b) => b.value - a.value);
  const byService = Object.values(live.reduce((m, b) => { (m[b.service_id] ||= { label: b.service_name, color: svc(b.service_id)?.color, value: 0 }).value += Number(b.people) || 1; return m; }, {})).sort((a, b) => b.value - a.value).slice(0, 8);
  function svc(id) { return s.services.find((x) => x.id === id); }
  const byDay = R.WEEK.map((d) => ({ label: R.WEEKDAY_NAMES[d], value: ppl(live.filter((b) => R.weekdayOf(b.date) === d)) }));
  const byStaff = (s.settings.team || []).map((m) => ({ label: m.name, value: ppl(live.filter((b) => b.staff_id === m.id)) })).filter((r) => r.value).sort((a, b) => b.value - a.value);
  const byHour = Array.from({ length: 24 }, (_, h) => ({ label: R.fmtTime(R.fromMin(h * 60)), value: ppl(live.filter((b) => Math.floor(R.toMin(b.start) / 60) === h)) })).filter((r) => r.value);
  const regulars = Object.values(came.reduce((m, b) => { (m[b.customer_id] ||= { label: b.customer_name, value: 0 }).value += 1; return m; }, {})).sort((a, b) => b.value - a.value).slice(0, 8);
  return html`
    <${PageHead} title="Reports" sub=${`${R.fmtDay(from, { day: 'numeric', month: 'short' })} – ${R.fmtDay(t, { day: 'numeric', month: 'short', year: 'numeric' })}`}>
      <div class="segmented-toggle">${[7, 30, 90].map((n) => html`<button key=${n} class=${days === n ? 'on' : ''} onClick=${() => go('reports', { days: n }, { replace: true })}>${n} days</button>`)}</div>
    <//>
    <div class="stats">
      <div class="stat"><span class="stat-label">Bookings</span><span class="stat-value">${live.length}</span><span class="stat-sub">${ppl(live)} people · ${online} online</span></div>
      <div class="stat"><span class="stat-label">Showed up</span><span class="stat-value">${attendance == null ? '—' : attendance + '%'}</span><span class="stat-sub">${ppl(came)} came · ${ppl(noshow)} no-show</span></div>
      <div class="stat"><span class="stat-label">Cancelled</span><span class="stat-value">${cancelled.length}</span><span class="stat-sub">${inRange.length ? Math.round((100 * cancelled.length) / inRange.length) : 0}% of bookings</span></div>
      <div class="stat"><span class="stat-label">Takings</span><span class="stat-value bk-money">${money(paid + passSales) || '—'}</span><span class="stat-sub">${money(paid) || 'RM 0'} bookings · ${money(passSales) || 'RM 0'} passes</span></div>
    </div>
    ${!inRange.length ? html`<${Empty} icon="star" title="Nothing to show yet">Reports fill in as bookings happen.<//>` : html`<div class="dash-grid">
      ${byClass.length > 0 && html`<section class="card"><header class="card-head"><h2>How full classes were</h2><span class="muted small">average</span></header><${Bars} rows=${byClass} /></section>`}
      <section class="card"><header class="card-head"><h2>Most booked</h2><span class="muted small">people</span></header><${Bars} rows=${byService} /></section>
      <section class="card"><header class="card-head"><h2>Busiest days</h2><span class="muted small">people</span></header><${Bars} rows=${byDay} /></section>
      ${byHour.length > 0 && html`<section class="card"><header class="card-head"><h2>Busiest times</h2><span class="muted small">people</span></header><${Bars} rows=${byHour} /></section>`}
      ${byStaff.length > 0 && html`<section class="card"><header class="card-head"><h2>By team member</h2><span class="muted small">people</span></header><${Bars} rows=${byStaff} /></section>`}
      ${regulars.length > 0 && html`<section class="card"><header class="card-head"><h2>Regulars</h2><span class="muted small">visits</span></header><${Bars} rows=${regulars} /></section>`}
    </div>`}`;
}
