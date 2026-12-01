// Booking Hub staff app: the class timetable and one class (its roster: check-ins, waitlist).
import { html, useState, useEffect } from '../lib.js';
import { hrefFor, go } from '../util.js';
import { Icon, PageHead, Empty, Modal, toast, toastError } from '../ui.js';
import * as R from './rules.js';
import { useS, bk, bkForce, today, svcOf, sessionOf, isOwner, byWhen, sessionName, colorOf, StatusPill, PaidPill, Swatch, WaButton, setStatus, DayNav, phoneOf } from './staff.js';

// ── Add classes to the timetable (one, or a weekly series) ────────────────
function AddClasses({ onClose, preset = {} }) {
  const s = useS();
  const t = today();
  const classes = s.services.filter((x) => x.kind === 'class');
  const first = classes.find((x) => x.id === preset.service_id) || classes[0];
  const [f, setF] = useState(() => ({ service_id: first?.id || '', date: t, start: '09:00', days: [R.weekdayOf(t)], weeks: 8,
    staff_id: (first?.staff || [])[0] || '', capacity: first?.capacity || 10, duration_min: first?.duration_min || 60, location: '' }));
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const pickService = (id) => { const x = classes.find((c) => c.id === id); setF((o) => ({ ...o, service_id: id, staff_id: (x?.staff || [])[0] || '', capacity: x?.capacity || 10, duration_min: x?.duration_min || 60 })); };
  const dates = [];
  if (R.isDate(f.date)) {
    const monday = R.mondayOf(f.date);
    for (let w = 0; w < (Number(f.weeks) || 1); w++) for (const d of f.days) { const date = R.addDays(monday, 7 * w + R.WEEK.indexOf(d)); if (date >= f.date) dates.push(date); }
    dates.sort();
  }
  const save = async () => {
    if (!f.service_id) return toast('Pick a class.', 'error');
    if (!dates.length) return toast('Pick at least one day.', 'error');
    setBusy(true);
    try {
      const r = await bk('bkSessionAdd', { session: { ...f, staff_id: f.staff_id || null } });
      toast(`${r.data.length} class${r.data.length === 1 ? '' : 'es'} added to the timetable.`);
      onClose(r.data);
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  if (!classes.length) {
    return html`<${Modal} title="Add classes" onClose=${() => onClose()} size="sm" footer=${html`<button class="btn" onClick=${() => onClose()}>Close</button>`}>
      <p>First add the kinds of class you run (e.g. “Morning Yoga”, 60 min, 12 spots) in ${isOwner() ? html`<a class="link" href=${hrefFor('setup/services')}>Setup → Classes & services</a>` : 'Setup (ask an owner)'}.</p><//>`;
  }
  return html`<${Modal} title="Add classes to the timetable" onClose=${() => onClose()} footer=${html`
      <span class="muted small bk-modal-note">${dates.length ? `${dates.length} class${dates.length === 1 ? '' : 'es'}, ${R.fmtDay(dates[0])}${dates.length > 1 ? ' – ' + R.fmtDay(dates[dates.length - 1]) : ''}` : 'No days picked'}</span>
      <button class="btn" onClick=${() => onClose()}>Cancel</button>
      <button class="btn btn-primary" disabled=${busy || !dates.length} onClick=${save}><${Icon} name="plus" size=${16} />Add ${dates.length || ''} class${dates.length === 1 ? '' : 'es'}</button>`}>
    <div class="form-grid">
      <label class="field field-wide"><span class="field-label">Class</span><select value=${f.service_id} onChange=${(e) => pickService(e.target.value)}>
        ${classes.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
      <label class="field"><span class="field-label">Starting from</span><input type="date" value=${f.date} onChange=${(e) => R.isDate(e.target.value) && setF((o) => ({ ...o, date: e.target.value, days: o.days.length ? o.days : [R.weekdayOf(e.target.value)] }))} /></label>
      <label class="field"><span class="field-label">Start time</span><input type="time" value=${f.start} onInput=${(e) => set('start', e.target.value)} /></label>
      <div class="field field-wide"><span class="field-label">Every</span><div class="chip-picker">
        ${R.WEEK.map((d) => { const on = f.days.includes(d); return html`<button type="button" key=${d} class=${'chip' + (on ? ' on' : '')} aria-pressed=${on}
          onClick=${() => set('days', on ? f.days.filter((x) => x !== d) : [...f.days, d])}>${R.WEEKDAY_NAMES[d].slice(0, 3)}</button>`; })}</div></div>
      <label class="field"><span class="field-label">For how many weeks</span><input type="number" min="1" max="26" value=${f.weeks} onInput=${(e) => set('weeks', e.target.value)} />
        <span class="field-hint">1 = just this week. Up to 26 (add more later).</span></label>
      <label class="field"><span class="field-label">Coach</span><select value=${f.staff_id} onChange=${(e) => set('staff_id', e.target.value)}>
        <option value="">—</option>${(s.settings.team || []).map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select></label>
      <label class="field"><span class="field-label">Spots</span><input type="number" min="1" max="500" value=${f.capacity} onInput=${(e) => set('capacity', e.target.value)} /></label>
      <label class="field"><span class="field-label">Minutes</span><input type="number" min="5" max="720" step="5" value=${f.duration_min} onInput=${(e) => set('duration_min', e.target.value)} /></label>
      <label class="field field-wide"><span class="field-label">Room / place <span class="muted">(optional)</span></span><input value=${f.location} placeholder="e.g. Studio B" onInput=${(e) => set('location', e.target.value)} /></label>
    </div>
  <//>`;
}

export function Timetable({ query }) {
  const s = useS();
  const t = today();
  const [adding, setAdding] = useState(!!query.add);
  const date = R.isDate(query.date) ? query.date : t;
  const monday = R.mondayOf(date);
  const days = Array.from({ length: 7 }, (_, i) => R.addDays(monday, i));
  const set = (d) => go('timetable', { date: d }, { replace: true });
  const classes = s.services.filter((x) => x.kind === 'class');
  const count = (x) => R.sessionTaken(x.id, s.bookings);
  return html`
    <${PageHead} title="Timetable" sub="Your classes, week by week. Customers book them from your booking page.">
      <button class="btn btn-primary" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${16} />Add classes</button>
    <//>
    ${!classes.length ? html`<${Empty} icon="calendar" title="No classes yet">
        ${isOwner() ? html`Add the kinds of class you run in <a class="link" href=${hrefFor('setup/services')}>Setup → Classes & services</a>, then put them on the timetable here.` : 'Ask an owner to add your classes in Setup.'}<//>`
    : html`<div class="filters"><${DayNav} date=${date} step=${7} onChange=${set}
          label=${`${R.fmtDay(days[0], { day: 'numeric', month: 'short' })} – ${R.fmtDay(days[6], { day: 'numeric', month: 'short' })}`} /></div>
      <div class="bk-tt">${days.map((d) => {
        const list = s.sessions.filter((x) => x.date === d).sort(byWhen);
        return html`<section key=${d} class=${'bk-tt-day' + (d === t ? ' today' : '')}>
          <h3>${R.fmtDay(d, { weekday: 'long' })} <span class="muted">${R.fmtDay(d, { day: 'numeric', month: 'short' })}</span></h3>
          ${list.length ? html`<ul class="bk-agenda">${list.map((x) => {
            const n = count(x);
            return html`<li key=${x.id}><a class=${'bk-ag' + (x.status === 'cancelled' ? ' off' : '')} href=${hrefFor('class/' + x.id)}>
              <span class="bk-ag-time"><b>${R.fmtTime(x.start)}</b><span>${R.fmtDuration(x.duration_min)}</span></span>
              <span class="bk-ag-bar" style=${{ background: colorOf(x.service_id) }}></span>
              <span class="bk-ag-main"><b>${sessionName(x)}</b><span class="muted small">${x.status === 'cancelled' ? 'Cancelled' : [R.teamName(s.settings, x.staff_id), x.location].filter(Boolean).join(' · ') || ' '}
                ${x.repeat_id && html` <span data-tip="Repeats weekly"><${Icon} name="refresh" size=${11} /></span>`}</span></span>
              <span class="bk-ag-side">${x.status !== 'cancelled' && html`<span class="bk-fill"><b>${n}</b>/${x.capacity}</span>
                <span class="bk-meter"><span style=${{ width: Math.min(100, (100 * n) / (x.capacity || 1)) + '%' }}></span></span>`}</span>
            </a></li>`;
          })}</ul>` : html`<p class="muted small bk-tt-none">${R.hoursFor(d, s.settings) ? 'No classes' : 'Closed'}</p>`}
        </section>`;
      })}</div>`}
    ${adding && html`<${AddClasses} onClose=${(made) => { setAdding(false); if (query.add) go('timetable', made?.length ? { date: made[0].date } : {}, { replace: true }); else if (made?.length) set(made[0].date); }} />`}`;
}

// ── One class: who's coming, check-ins, waitlist ──────────────────────────
function EditClass({ x, onClose }) {
  const s = useS();
  const [f, setF] = useState({ date: x.date, start: x.start, duration_min: x.duration_min, staff_id: x.staff_id || '', capacity: x.capacity, location: x.location || '', note: x.note || '' });
  const [scope, setScope] = useState('one');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const later = x.repeat_id ? s.sessions.filter((y) => y.repeat_id === x.repeat_id && y.date > x.date && y.status !== 'cancelled').length : 0;
  const save = async () => {
    setBusy(true);
    try {
      const patch = { ...f, staff_id: f.staff_id || null };
      if (scope === 'future') delete patch.date;
      const r = await bk('bkSessionUpdate', { id: x.id, patch, scope });
      toast(r.data.length > 1 ? `${r.data.length} classes updated.` : 'Class updated.');
      onClose();
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  return html`<${Modal} title=${'Edit ' + sessionName(x)} onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button>
      <button class="btn btn-primary" disabled=${busy} onClick=${save}>Save</button>`}>
    <div class="form-grid">
      <label class="field"><span class="field-label">Date</span><input type="date" value=${f.date} disabled=${scope === 'future'} onChange=${(e) => R.isDate(e.target.value) && set('date', e.target.value)} /></label>
      <label class="field"><span class="field-label">Start time</span><input type="time" value=${f.start} onInput=${(e) => set('start', e.target.value)} /></label>
      <label class="field"><span class="field-label">Minutes</span><input type="number" min="5" max="720" step="5" value=${f.duration_min} onInput=${(e) => set('duration_min', e.target.value)} /></label>
      <label class="field"><span class="field-label">Spots</span><input type="number" min="1" max="500" value=${f.capacity} onInput=${(e) => set('capacity', e.target.value)} /></label>
      <label class="field"><span class="field-label">Coach</span><select value=${f.staff_id} onChange=${(e) => set('staff_id', e.target.value)}>
        <option value="">—</option>${(s.settings.team || []).map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select></label>
      <label class="field"><span class="field-label">Room / place</span><input value=${f.location} onInput=${(e) => set('location', e.target.value)} /></label>
      <label class="field field-wide"><span class="field-label">Team note</span><input value=${f.note} placeholder="e.g. Bring the foam rollers" onInput=${(e) => set('note', e.target.value)} /></label>
    </div>
    ${later > 0 && html`<div class="segmented-toggle bk-scope">
      <button class=${scope === 'one' ? 'on' : ''} onClick=${() => setScope('one')}>Only this class</button>
      <button class=${scope === 'future' ? 'on' : ''} onClick=${() => setScope('future')}>This and the ${later} after it</button></div>`}
    <p class="muted small">People already booked keep their spot${f.capacity < x.capacity ? ' (fewer spots doesn\'t remove anyone)' : ''}. More spots move people up from the waitlist.</p>
  <//>`;
}

function TellThem({ list, onClose }) {
  return html`<${Modal} title="Let them know" onClose=${onClose} footer=${html`<button class="btn btn-primary" onClick=${onClose}>Done</button>`}>
    <p>${list.length} booking${list.length === 1 ? ' was' : 's were'} cancelled${list.some((b) => b.pay_method === 'pass' || b.pass_id) ? ' (pass credits went back)' : ''}. Tap each to send the message on WhatsApp:</p>
    <ul class="bk-remind">${list.map((b) => html`<li key=${b.id}><span><b>${b.customer_name}</b><span class="muted small"> · ${R.fmtDay(b.date)}, ${R.fmtTime(b.start)}</span></span>
      ${phoneOf(b) ? html`<${WaButton} b=${b} kind="cancelled" small label="Tell them" />` : html`<span class="muted small">No phone</span>`}</li>`)}</ul>
  <//>`;
}

export function ClassPage({ id }) {
  const s = useS();
  const x = sessionOf(id);
  const [editing, setEditing] = useState(false);
  const [told, setTold] = useState(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [ask, setAsk] = useState(null); // 'cancel' | 'delete'
  if (!x) return html`<${Empty} icon="calendar" title="Class not found">It may have been deleted. <a class="link" href=${hrefFor('timetable')}>Timetable</a><//>`;
  const t = today();
  const svc = svcOf(x.service_id);
  const list = s.bookings.filter((b) => b.session_id === x.id);
  const going = list.filter((b) => ['confirmed', 'pending', 'checked_in', 'no_show'].includes(b.status)).sort((a, b) => a.customer_name.localeCompare(b.customer_name));
  const waiting = list.filter((b) => b.status === 'waitlist').sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const cancelled = list.filter((b) => b.status === 'cancelled');
  const ppl = (l) => l.reduce((n, b) => n + (Number(b.people) || 1), 0);
  const booked = ppl(list.filter(R.holds));
  const came = ppl(list.filter((b) => b.status === 'checked_in'));
  const later = x.repeat_id ? s.sessions.filter((y) => y.repeat_id === x.repeat_id && y.date > x.date && y.status !== 'cancelled').length : 0;
  const off = x.status === 'cancelled';
  const cancelClass = async (scope) => {
    try {
      const r = await bk('bkSessionCancel', { id: x.id, scope });
      setAsk(null);
      toast(scope === 'future' ? `${later + 1} classes cancelled.` : 'Class cancelled.');
      if (r.data.length) setTold(r.data);
    } catch (e) { toastError(e); }
  };
  const remove = async (scope) => {
    try {
      const r = await bk('bkSessionDelete', { id: x.id, scope });
      setAsk(null);
      toast(r.data.kept ? `Deleted — ${r.data.kept} with bookings were kept (cancel those instead).` : 'Deleted.');
      go('timetable', { date: x.date });
    } catch (e) { toastError(e); }
  };
  const checkInAll = async () => {
    const todo = going.filter((b) => b.status === 'confirmed');
    for (const b of todo) { try { await bk('bkBookingUpdate', { id: b.id, patch: { status: 'checked_in' } }); } catch (e) { toastError(e); break; } }
    toast(`${todo.length} checked in.`);
  };
  const row = (b) => html`<li key=${b.id} class=${'bk-roster-row st-' + b.status}>
    <a href=${hrefFor('booking/' + b.id)} class="bk-roster-who"><b>${b.customer_name}${b.people > 1 ? ` +${b.people - 1}` : ''}</b>
      <span class="muted small">${[b.source === 'online' && 'online', b.notes].filter(Boolean).join(' · ') || ' '}</span></a>
    <span class="bk-pills"><${PaidPill} b=${b} />${b.status !== 'confirmed' && html`<${StatusPill} status=${b.status} small />`}</span>
    <span class="bk-roster-acts">
      ${b.status === 'confirmed' && html`<button class="btn btn-sm btn-good" onClick=${() => setStatus(b, 'checked_in')}><${Icon} name="check" size=${14} />Check in</button>
        <button class="btn btn-sm btn-ghost" onClick=${() => setStatus(b, 'no_show')} data-tip="Didn't come">No-show</button>`}
      ${b.status === 'pending' && html`<button class="btn btn-sm" onClick=${() => setStatus(b, 'confirmed')}>Approve</button>`}
      ${['checked_in', 'no_show'].includes(b.status) && html`<button class="btn btn-sm btn-ghost" onClick=${() => setStatus(b, 'confirmed')}>Undo</button>`}
    </span></li>`;
  return html`
    <${PageHead} title=${sessionName(x)} sub=${`${R.fmtLongDay(x.date)}, ${R.fmtTime(x.start)} – ${R.fmtTime(R.endOf(x.start, x.duration_min))}${x.staff_id ? ' · ' + R.teamName(s.settings, x.staff_id) : ''}${x.location ? ' · ' + x.location : ''}`}
        back=${{ href: hrefFor('timetable', { date: x.date }), label: 'Timetable' }}>
      ${!off && html`<a class="btn btn-primary" href=${hrefFor('new', { session: x.id })}><${Icon} name="plus" size=${16} />Add someone</a>
        <button class="btn" onClick=${() => setEditing(true)}><${Icon} name="edit" size=${16} />Edit</button>
        <button class="btn btn-ghost-danger" onClick=${() => setAsk('cancel')}><${Icon} name="x" size=${16} />Cancel class</button>`}
      ${off && html`<button class="btn" onClick=${async () => { try { await bk('bkSessionRestore', { id: x.id }); toast('Back on the timetable. Cancelled bookings stay cancelled.'); } catch (e) { toastError(e); } }}>
        <${Icon} name="refresh" size=${16} />Put back on the timetable</button>`}
      ${!list.length && html`<button class="btn btn-ghost-danger" onClick=${() => setAsk('delete')}><${Icon} name="trash" size=${16} />Delete</button>`}
    <//>
    ${off && html`<div class="bk-alert bad"><${Icon} name="x" size=${18} /><span><b>This class is cancelled.</b> It's hidden from your booking page.</span></div>`}
    ${x.note && html`<div class="info-box"><${Icon} name="alert" size=${16} /><span>${x.note}</span></div>`}
    <div class="stats stats-3">
      <div class="stat"><span class="stat-top"><span class="stat-label">Booked</span><span class="stat-icon"><${Swatch} id=${x.service_id} /></span></span>
        <span class="stat-value">${booked}<span class="bk-of">/${x.capacity}</span></span><span class="stat-sub">${booked >= x.capacity ? 'Full' : `${x.capacity - booked} spot${x.capacity - booked === 1 ? '' : 's'} free`}</span></div>
      <div class="stat"><span class="stat-top"><span class="stat-label">Checked in</span><span class="stat-icon"><${Icon} name="check" /></span></span>
        <span class="stat-value">${came}</span><span class="stat-sub">${ppl(going.filter((b) => b.status === 'no_show'))} no-show</span></div>
      <div class="stat"><span class="stat-top"><span class="stat-label">Waitlist</span><span class="stat-icon"><${Icon} name="list" /></span></span>
        <span class="stat-value">${ppl(waiting)}</span><span class="stat-sub">${waiting.length ? 'move up automatically when a spot opens' : 'nobody waiting'}</span></div>
    </div>
    <section class="card">
      <header class="card-head"><h2>Who's coming</h2>${going.some((b) => b.status === 'confirmed') && x.date <= t && html`<button class="btn btn-sm btn-good" onClick=${checkInAll}><${Icon} name="check" size=${14} />Check in everyone</button>`}</header>
      ${going.length ? html`<ul class="bk-roster">${going.map(row)}</ul>` : html`<p class="muted">Nobody booked yet.${svc?.is_active === false ? ' (This class is hidden from your booking page.)' : ''}</p>`}
    </section>
    ${waiting.length > 0 && html`<section class="card">
      <header class="card-head"><h2>Waitlist</h2><span class="muted small">First come, first in</span></header>
      <ul class="bk-roster">${waiting.map((b, i) => html`<li key=${b.id} class="bk-roster-row">
        <a href=${hrefFor('booking/' + b.id)} class="bk-roster-who"><b>${i + 1}. ${b.customer_name}${b.people > 1 ? ` +${b.people - 1}` : ''}</b><span class="muted small">joined ${R.fmtDay(b.created_at.slice(0, 10))}</span></a>
        <span></span>
        <span class="bk-roster-acts"><button class="btn btn-sm" onClick=${() => setStatus(b, 'confirmed')}><${Icon} name="plus" size=${14} />Move in</button>
          <${WaButton} b=${b} kind="spot" small label="Tell them" /></span></li>`)}</ul>
    </section>`}
    ${cancelled.length > 0 && html`<button class="link small" onClick=${() => setShowCancelled(!showCancelled)}>${showCancelled ? 'Hide' : 'Show'} ${cancelled.length} cancelled</button>
      ${showCancelled && html`<ul class="bk-roster bk-roster-cancelled">${cancelled.map((b) => html`<li key=${b.id} class="bk-roster-row"><a href=${hrefFor('booking/' + b.id)} class="bk-roster-who"><b>${b.customer_name}</b></a><span></span>
        <span class="bk-roster-acts"><button class="btn btn-sm btn-ghost" onClick=${() => setStatus(b, 'confirmed')}>Restore</button></span></li>`)}</ul>`}`}
    ${editing && html`<${EditClass} x=${x} onClose=${() => setEditing(false)} />`}
    ${told && html`<${TellThem} list=${told} onClose=${() => setTold(null)} />`}
    ${ask && html`<${ScopeDialog} x=${x} later=${later} what=${ask} holding=${list.filter((b) => R.holds(b) || b.status === 'waitlist').length}
      onClose=${() => setAsk(null)} onGo=${(scope) => (ask === 'cancel' ? cancelClass(scope) : remove(scope))} />`}`;
}

// "Cancel / delete this class" — and, for a weekly class, whether the later ones go too.
function ScopeDialog({ x, later, what, holding, onClose, onGo }) {
  const [scope, setScope] = useState('one');
  const [busy, setBusy] = useState(false);
  const verb = what === 'cancel' ? 'Cancel' : 'Delete';
  const n = scope === 'future' ? later + 1 : 1;
  return html`<${Modal} title=${`${verb} ${sessionName(x)}?`} size="sm" onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Keep it</button>
      <button class="btn btn-danger" disabled=${busy} onClick=${async () => { setBusy(true); await onGo(scope); setBusy(false); }}>${verb} ${n > 1 ? n + ' classes' : 'class'}</button>`}>
    <p class="dialog-msg">${R.fmtLongDay(x.date)}, ${R.fmtTime(x.start)}.
      ${what === 'cancel' ? (holding ? ` ${holding} booking${holding === 1 ? '' : 's'} will be cancelled (pass credits go back) — you can WhatsApp each person next.` : ' Nobody is booked yet.')
        : ' It disappears from the timetable. Classes with bookings are kept — cancel those instead.'}</p>
    ${later > 0 && html`<div class="segmented-toggle bk-scope">
      <button class=${scope === 'one' ? 'on' : ''} onClick=${() => setScope('one')}>Only this one</button>
      <button class=${scope === 'future' ? 'on' : ''} onClick=${() => setScope('future')}>This and the ${later} after it</button></div>`}
  <//>`;
}
