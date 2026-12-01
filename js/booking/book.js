// Booking Hub — the customer booking page (booking/book.html#<booking link key>).
// Customers pick a class from the timetable, or an appointment and a free time, type their name and
// WhatsApp number, and get a booking number plus a private link to check or cancel it (book.html#m=<key>).
import { html, render, useState, useEffect, useMemo, useRef } from '../lib.js';
import { CONFIG } from '../../config.js';
import { Icon, ToastHost, toast, toastError, DialogHost, confirmDialog } from '../ui.js';
import * as R from './rules.js';
import { bookingBackend, pageUrl, DEMO } from './backend.js';

const B = await bookingBackend({ portal: true });
const call = (action, args) => B.booking.call(action, args);

function where() {
  const h = decodeURIComponent(location.hash.replace(/^#/, '')).trim();
  const m = h.match(/^m=([A-Za-z0-9]+)/);
  if (m) return { manage: m[1] };
  return { key: h.split(/[/?&]/)[0] || (DEMO ? 'demo' : '') };
}

// Bookings made on this phone, so customers find them again ("Your bookings").
const MINE = 'gig-my-bookings';
const readMine = () => { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch { return []; } };
const saveMine = (list) => { try { localStorage.setItem(MINE, JSON.stringify(list.slice(0, 20))); } catch {} };
const rememberMine = (b, manageKey) => saveMine([{ key: manageKey, no: b.booking_no, what: b.service_name, date: b.date, start: b.start, status: b.status },
  ...readMine().filter((x) => x.key !== manageKey)]);

function Brand({ name }) {
  const n = (name || CONFIG.BRAND_NAME || 'Book').trim();
  const words = n.split(/\s+/);
  const initials = /^[A-Z0-9]{2,3}$/.test(words[0]) ? words[0] : words.map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return html`<span class="brand">${CONFIG.LOGO_URL ? html`<img src=${CONFIG.LOGO_URL} alt="" />` : html`<span class="brand-mark">${initials}</span>`}
    <span class="brand-name">${n}</span></span>`;
}

function downloadIcs(b, business, tz, address) {
  const blob = new Blob([R.icsFor(b, { business, tz, address })], { type: 'text/calendar' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `booking-${b.booking_no || 'gig'}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ── A row of days to pick from ─────────────────────────────────────────────
function DateStrip({ dates, value, onChange, today, count, isOff }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [value]);
  return html`<div class="bk-dates" ref=${ref} role="group" aria-label="Pick a day">
    ${dates.map((d, i) => {
      const off = isOff?.(d);
      const n = count?.(d) || 0;
      const first = i === 0 || d.endsWith('-01');
      return html`<button key=${d} class=${'bk-date' + (value === d ? ' on' : '') + (off ? ' off' : '')} aria-pressed=${value === d} disabled=${off}
          onClick=${() => onChange(d)} aria-label=${R.fmtLongDay(d) + (off ? ' — closed' : '')}>
        <span class="bk-date-wd">${d === today ? 'Today' : R.fmtDay(d, { weekday: 'short' })}</span>
        <span class="bk-date-n">${Number(d.slice(8))}</span>
        <span class="bk-date-m">${first ? R.fmtDay(d, { month: 'short' }) : ''}${count ? html`<i class=${'bk-dot' + (n ? '' : ' none')}></i>` : ''}</span>
      </button>`;
    })}
  </div>`;
}

function spotsText(x, waitlistOn) {
  if (x.closed) return { text: 'Booking closed', tone: 'neutral' };
  if (x.left <= 0) return { text: waitlistOn ? 'Full · join waitlist' : 'Full', tone: 'bad' };
  if (x.left <= 3) return { text: `${x.left} spot${x.left === 1 ? '' : 's'} left`, tone: 'warn' };
  return { text: `${x.left} spots`, tone: 'good' };
}

// ── Classes: the timetable ─────────────────────────────────────────────────
function Timetable({ page, onPick }) {
  const { now, rules } = page;
  const svc = useMemo(() => new Map(page.services.map((s) => [s.id, s])), [page]);
  const classes = page.services.filter((s) => s.kind === 'class');
  const [only, setOnly] = useState('');
  const list = page.sessions.filter((x) => !only || x.service_id === only);
  const dates = useMemo(() => Array.from({ length: Math.min(Number(rules.maxDaysAhead) || 30, 60) + 1 }, (_, i) => R.addDays(now.date, i)), [page]);
  const firstWith = list.find((x) => x.date >= now.date)?.date || now.date;
  const [date, setDate] = useState(firstWith);
  useEffect(() => { if (!list.some((x) => x.date === date) && list.length) setDate(list[0].date); }, [only]);
  const day = list.filter((x) => x.date === date);
  const next = list.find((x) => x.date > date);
  return html`
    ${classes.length > 1 && html`<div class="chips bk-filter">
      <button class=${'chip' + (!only ? ' on' : '')} onClick=${() => setOnly('')}>All classes</button>
      ${classes.map((c) => html`<button key=${c.id} class=${'chip' + (only === c.id ? ' on' : '')} onClick=${() => setOnly(only === c.id ? '' : c.id)}>
        <i class="bk-swatch" style=${{ background: c.color || 'var(--accent)' }}></i>${c.name}</button>`)}
    </div>`}
    <${DateStrip} dates=${dates} value=${date} onChange=${setDate} today=${now.date} count=${(d) => list.filter((x) => x.date === d).length} />
    <h2 class="bk-day-title">${R.relDay(date, now.date) === R.fmtDay(date) ? R.fmtLongDay(date) : `${R.relDay(date, now.date)} · ${R.fmtLongDay(date)}`}</h2>
    ${day.length ? html`<ul class="bk-sessions">${day.map((x) => {
      const s = svc.get(x.service_id);
      const sp = spotsText(x, rules.waitlist);
      const can = !x.closed && (x.left > 0 || rules.waitlist);
      return html`<li key=${x.id}><button class="bk-session" disabled=${!can} onClick=${() => onPick({ service: s, session: x })}>
        <span class="bk-time"><b>${R.fmtTime(x.start)}</b><span>${R.fmtDuration(x.duration_min)}</span></span>
        <span class="bk-session-main">
          <span class="bk-session-name"><i class="bk-swatch" style=${{ background: s.color || 'var(--accent)' }}></i>${s.name}</span>
          <span class="muted small">${[x.staff_name && 'with ' + x.staff_name, x.location].filter(Boolean).join(' · ') || ' '}</span>
        </span>
        <span class="bk-session-side">
          ${R.fmtPrice(s.price, page.business.currency) && html`<span class="bk-price">${R.fmtPrice(s.price, page.business.currency)}</span>`}
          <span class=${'bk-spots tone-' + sp.tone}>${sp.text}</span>
        </span>
        <span class="bk-go" aria-hidden="true">${can ? html`<${Icon} name="chevron" size=${18} />` : null}</span>
      </button></li>`;
    })}</ul>`
    : html`<div class="bk-empty"><p>No classes on this day.</p>
        ${next && html`<button class="btn btn-sm" onClick=${() => setDate(next.date)}>Next class: ${R.relDay(next.date, now.date)}, ${R.fmtTime(next.start)}<${Icon} name="chevron" size=${14} /></button>`}</div>`}`;
}

// ── Appointments: service → who → day → time ──────────────────────────────
function Appointments({ page, bookKey, onPick }) {
  const { now, rules } = page;
  const services = page.services.filter((s) => s.kind === 'appointment');
  const [service, setService] = useState(services.length === 1 ? services[0] : null);
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState(null);
  const team = service ? page.team.filter((t) => (service.staff || []).includes(t.id)) : [];
  const worksOn = (d) => {
    if (!R.hoursFor(d, rules)) return false;
    if (!(service?.staff || []).length) return true;
    return R.teamFor(service, d, { team: page.team.map((t) => ({ ...t, active: true })) }).some((t) => !staffId || t.id === staffId);
  };
  const dates = useMemo(() => Array.from({ length: Math.min(Number(rules.maxDaysAhead) || 30, 60) + 1 }, (_, i) => R.addDays(now.date, i)), [page]);
  useEffect(() => { if (service) setDate(dates.find(worksOn) || null); }, [service?.id, staffId]);
  useEffect(() => {
    if (!service || !date) return setSlots(null);
    let live = true;
    setSlots(undefined);
    call('bookingSlots', { bookKey, serviceId: service.id, date, staffId: staffId || null }).then((x) => live && setSlots(x)).catch((e) => { if (live) { setSlots([]); toastError(e); } });
    return () => { live = false; };
  }, [service?.id, staffId, date]);

  if (!service) {
    return html`<ul class="bk-services">${services.map((s) => html`<li key=${s.id}><button class="bk-service" onClick=${() => { setService(s); setStaffId(''); }}>
      <span class="bk-service-top"><b><i class="bk-swatch" style=${{ background: s.color || 'var(--accent)' }}></i>${s.name}</b>
        ${R.fmtPrice(s.price, page.business.currency) && html`<span class="bk-price">${R.fmtPrice(s.price, page.business.currency)}</span>`}</span>
      <span class="muted small">${R.fmtDuration(s.duration_min)}${(s.staff || []).length ? ' · ' + page.team.filter((t) => s.staff.includes(t.id)).map((t) => t.name).join(', ') : ''}</span>
      ${s.description && html`<span class="bk-desc">${s.description}</span>`}
      <span class="bk-service-cta">Choose a time<${Icon} name="chevron" size=${16} /></span>
    </button></li>`)}</ul>`;
  }
  const groups = slots ? [['Morning', (t) => R.toMin(t) < 720], ['Afternoon', (t) => R.toMin(t) >= 720 && R.toMin(t) < 1020], ['Evening', (t) => R.toMin(t) >= 1020]]
    .map(([label, f]) => [label, slots.filter((x) => f(x.start))]).filter(([, l]) => l.length) : [];
  return html`
    <div class="bk-picked">
      ${services.length > 1 && html`<button class="back-link" onClick=${() => setService(null)}><${Icon} name="back" size=${16} />All services</button>`}
      <h2>${service.name}</h2>
      <p class="muted small">${R.fmtDuration(service.duration_min)}${R.fmtPrice(service.price, page.business.currency) ? ' · ' + R.fmtPrice(service.price, page.business.currency) : ''}</p>
      ${service.description && html`<p class="bk-desc">${service.description}</p>`}
    </div>
    ${team.length > 1 && html`<div class="bk-step"><h3>Who with?</h3><div class="choice-row">
      <button class=${'choice' + (!staffId ? ' on' : '')} onClick=${() => setStaffId('')}>Anyone</button>
      ${team.map((t) => html`<button key=${t.id} class=${'choice' + (staffId === t.id ? ' on' : '')} onClick=${() => setStaffId(t.id)}>${t.name}</button>`)}
    </div></div>`}
    <div class="bk-step"><h3>Pick a day</h3>
      <${DateStrip} dates=${dates} value=${date} onChange=${setDate} today=${now.date} isOff=${(d) => !worksOn(d)} /></div>
    ${date && html`<div class="bk-step"><h3>${R.fmtLongDay(date)}</h3>
      ${slots === undefined ? html`<div class="bk-slots-loading"><div class="spinner"></div></div>`
        : slots && slots.length ? groups.map(([label, list]) => html`<div class="bk-slot-group" key=${label}><span class="bk-slot-label">${label}</span>
            <div class="bk-slots">${list.map((x) => html`<button key=${x.start} class="bk-slot" onClick=${() => onPick({ service, date, start: x.start, staffId: staffId || null,
              staffName: staffId ? team.find((t) => t.id === staffId)?.name : x.staff.length === 1 && x.staff[0] ? page.team.find((t) => t.id === x.staff[0])?.name : '' })}>${R.fmtTime(x.start)}</button>`)}</div></div>`)
        : html`<div class="bk-empty"><p>No free times this day — please try another day.</p></div>`}
    </div>`}`;
}

// ── Your details → confirm ────────────────────────────────────────────────
function Details({ page, bookKey, pick, onBack, onDone }) {
  const { business, rules } = page;
  const { service, session } = pick;
  const fresh = session ? page.sessions.find((x) => x.id === session.id) || session : null;
  const full = fresh && fresh.left <= 0;
  const maxPeople = Math.max(1, Math.min(service.max_people || 1, fresh && !full ? fresh.left : service.max_people || 1));
  const saved = (() => { try { return JSON.parse(localStorage.getItem('gig-booking-me')) || {}; } catch { return {}; } })();
  const [f, setF] = useState({ name: saved.name || '', phone: saved.phone || '', email: saved.email || '', people: 1, notes: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [waitlist, setWaitlist] = useState(!!full);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setErrors({ ...errors, [k]: null }); };
  const when = session ? { date: session.date, start: session.start, finish: R.endOf(session.start, session.duration_min) } : { date: pick.date, start: pick.start, finish: R.endOf(pick.start, service.duration_min) };
  const withWho = session ? session.staff_name : pick.staffName;
  const price = R.fmtPrice(service.price, business.currency);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!f.name.trim()) errs.name = 'Please type your name.';
    if (!R.normPhone(f.phone)) errs.phone = 'Please type your WhatsApp number, e.g. 012-345 6789.';
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) errs.email = 'That email doesn\'t look right.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      try { localStorage.setItem('gig-booking-me', JSON.stringify({ name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim() })); } catch {}
      const r = await call('bookingCreate', { bookKey, booking: { service_id: service.id, session_id: session?.id, date: pick.date, start: pick.start, staff_id: pick.staffId,
        name: f.name, phone: f.phone, email: f.email, people: Number(f.people) || 1, notes: f.notes, waitlist } });
      rememberMine(r.booking, r.manageKey);
      onDone(r);
    } catch (err) {
      if (err.code === 'FULL' && rules.waitlist && session && !waitlist) { setWaitlist(true); toast('This class just filled up — you can still join the waitlist.', 'error'); }
      else if (err.code === 'TAKEN') { toast(err.message, 'error'); onBack(true); }
      else toastError(err);
    }
    setBusy(false);
  };
  return html`<form class="bk-details" onSubmit=${submit} novalidate>
    <button type="button" class="back-link" onClick=${() => onBack()}><${Icon} name="back" size=${16} />Back</button>
    <section class="bk-summary">
      <span class="bk-summary-swatch" style=${{ background: service.color || 'var(--accent)' }}></span>
      <div>
        <h2>${service.name}</h2>
        <p><b>${R.fmtLongDay(when.date)}</b>, ${R.fmtTime(when.start)} – ${R.fmtTime(when.finish)}</p>
        <p class="muted small">${[withWho && 'with ' + withWho, session?.location, price].filter(Boolean).join(' · ')}</p>
        ${waitlist && html`<p class="bk-wait-note"><${Icon} name="list" size=${14} />This class is full. Join the waitlist and you'll be booked in automatically if a spot opens up.</p>`}
      </div>
    </section>
    <h3 class="bk-form-title">Your details</h3>
    <label class="field"><span class="field-label">Your name</span>
      <input autocomplete="name" value=${f.name} onInput=${set('name')} aria-invalid=${!!errors.name} />
      ${errors.name && html`<span class="error-text small">${errors.name}</span>`}</label>
    <label class="field"><span class="field-label">WhatsApp number</span>
      <input type="tel" inputmode="tel" autocomplete="tel" placeholder="012-345 6789" value=${f.phone} onInput=${set('phone')} aria-invalid=${!!errors.phone} />
      ${errors.phone ? html`<span class="error-text small">${errors.phone}</span>` : html`<span class="field-hint">We'll message you here about your booking.</span>`}</label>
    ${rules.askEmail && html`<label class="field"><span class="field-label">Email <span class="muted">(optional)</span></span>
      <input type="email" autocomplete="email" value=${f.email} onInput=${set('email')} />
      ${errors.email && html`<span class="error-text small">${errors.email}</span>`}</label>`}
    ${(service.max_people || 1) > 1 && html`<div class="field"><span class="field-label">How many people?</span>
      <div class="bk-stepper">
        <button type="button" class="icon-btn" aria-label="Fewer" disabled=${f.people <= 1} onClick=${() => setF({ ...f, people: Math.max(1, f.people - 1) })}>−</button>
        <b>${f.people}</b>
        <button type="button" class="icon-btn" aria-label="More" disabled=${f.people >= (waitlist ? service.max_people : maxPeople)} onClick=${() => setF({ ...f, people: f.people + 1 })}>+</button>
        <span class="muted small">${waitlist ? `up to ${service.max_people}` : `up to ${maxPeople}${fresh && maxPeople < (service.max_people || 1) ? ' (spots left)' : ''}`}</span>
      </div></div>`}
    <label class="field"><span class="field-label">Anything we should know? <span class="muted">(optional)</span></span>
      <textarea rows="2" value=${f.notes} onInput=${set('notes')} placeholder=${service.kind === 'class' ? 'e.g. first time, any injuries' : 'e.g. what you\'d like to focus on'}></textarea></label>
    ${(rules.policy || rules.cancelHours != null) && html`<div class="bk-policy">
      ${rules.policy && html`<p>${rules.policy}</p>`}
      <p class="muted small">${Number(rules.cancelHours) > 0 ? `Free to cancel online until ${rules.cancelHours} hour${Number(rules.cancelHours) === 1 ? '' : 's'} before.` : 'You can cancel online any time before it starts.'}
        ${!rules.autoConfirm && ' We\'ll confirm your booking on WhatsApp.'}</p></div>`}
    <button class="btn btn-primary btn-lg btn-block" disabled=${busy}>
      <${Icon} name=${waitlist ? 'list' : 'check'} size=${18} />${busy ? 'One moment…' : waitlist ? 'Join the waitlist' : rules.autoConfirm ? 'Confirm booking' : 'Send booking request'}</button>
  </form>`;
}

function BookingCard({ b, business, children }) {
  const st = R.BOOKING_STATUS[b.status] || R.BOOKING_STATUS.confirmed;
  return html`<section class="bk-ticket">
    <div class="bk-ticket-top"><span class="bk-ticket-no">${b.booking_no}</span><span class=${'pill pill-' + st.tone}>${R.CUSTOMER_STATUS[b.status] || st.label}</span></div>
    <h2>${b.service_name}</h2>
    <dl class="facts">
      <dt>When</dt><dd><b>${R.fmtLongDay(b.date)}</b><br />${R.fmtTime(b.start)} – ${R.fmtTime(b.finish)}</dd>
      ${b.staff_name && html`<dt>With</dt><dd>${b.staff_name}</dd>`}
      ${b.location && html`<dt>Where</dt><dd>${b.location}</dd>`}
      ${business?.address && html`<dt>Address</dt><dd>${business.address}</dd>`}
      ${b.people > 1 && html`<dt>People</dt><dd>${b.people}</dd>`}
      ${R.fmtPrice(b.price, b.currency) && html`<dt>Price</dt><dd>${R.fmtPrice(b.price, b.currency)}${b.people > 1 && b.price ? ' each' : ''}</dd>`}
      <dt>Name</dt><dd>${b.customer_name}</dd>
    </dl>
    ${children}
  </section>`;
}

function Done({ page, result, onAgain }) {
  const b = result.booking;
  const link = pageUrl('book.html', 'm=' + result.manageKey);
  const first = String(b.customer_name || '').split(/\s+/)[0];
  const title = b.status === 'waitlist' ? `You're on the waitlist${first ? ', ' + first : ''}` : b.status === 'pending' ? `Request sent${first ? ', ' + first : ''}!` : `You're booked${first ? ', ' + first : ''}!`;
  const sub = b.status === 'waitlist' ? 'If a spot opens up you\'ll be booked in automatically, and we\'ll let you know on WhatsApp.'
    : b.status === 'pending' ? 'We\'ll confirm your booking on WhatsApp shortly.' : 'See you there. Keep your booking number handy.';
  const wa = R.waLink(page.business.whatsapp, `Hi! About my booking ${b.booking_no} (${b.service_name}, ${R.fmtDay(b.date)} ${R.fmtTime(b.start)}): `);
  return html`<div class="bk-done">
    <div class="done-icon"><${Icon} name=${b.status === 'waitlist' ? 'list' : 'check'} size=${30} /></div>
    <h1>${title}</h1>
    <p class="muted">${sub}</p>
    <${BookingCard} b=${b} business=${page.business}>
      <div class="bk-ticket-actions">
        ${b.status !== 'waitlist' && html`<button class="btn" onClick=${() => downloadIcs(b, page.business.name, page.rules.tz, page.business.address)}><${Icon} name="calendar" size=${16} />Add to calendar</button>`}
        <a class="btn" href=${link}><${Icon} name="edit" size=${16} />View or cancel</a>
      </div>
      <p class="muted small">Your booking link (to check or cancel later): <a class="link break" href=${link}>${link.replace(/^https?:\/\//, '')}</a></p>
    <//>
    ${wa && html`<a class="btn btn-wa btn-block" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Message us on WhatsApp</a>`}
    <button class="btn btn-ghost btn-block" onClick=${onAgain}><${Icon} name="plus" size=${16} />Book something else</button>
  </div>`;
}

function MyBookings({ today }) {
  const [list, setList] = useState(() => readMine().filter((x) => x.date >= today && x.status !== 'cancelled'));
  if (!list.length) return null;
  return html`<section class="bk-mine"><h3>Your bookings</h3>
    <ul>${list.slice(0, 4).map((x) => html`<li key=${x.key}><a href=${pageUrl('book.html', 'm=' + x.key)}>
      <span><b>${x.what}</b><span class="muted small"> · ${R.relDay(x.date, today)}, ${R.fmtTime(x.start)}</span></span><${Icon} name="chevron" size=${16} /></a></li>`)}</ul>
    <button class="link small" onClick=${() => { saveMine([]); setList([]); }}>Clear this list</button></section>`;
}

function Header({ business }) {
  const wa = R.waLink(business.whatsapp, 'Hi! ');
  return html`<header class="bk-head">
    <${Brand} name=${business.name} />
    ${wa && html`<a class="btn btn-sm btn-ghost" href=${wa} target="_blank" rel="noopener" aria-label="WhatsApp us"><${Icon} name="whatsapp" size=${16} />WhatsApp</a>`}
  </header>`;
}

function DemoNote() {
  return DEMO ? html`<div class="demo-banner"><${Icon} name="alert" size=${16} /><span><b>Demo</b> — sample studio. Bookings are saved only in this browser.</span></div>` : null;
}

// ── The page ───────────────────────────────────────────────────────────────
function BookPage({ bookKey }) {
  const [page, setPage] = useState(undefined);
  const [tab, setTab] = useState(null);
  const [pick, setPick] = useState(null);
  const [done, setDone] = useState(null);
  const [nonce, setNonce] = useState(0);
  const load = () => call('bookingPage', { bookKey }).then((p) => { setPage(p); document.title = `Book · ${p.business.name || CONFIG.BRAND_NAME}`; }).catch((e) => setPage({ error: e.message }));
  useEffect(() => { load(); }, []);
  // The phone's back button steps back from "Your details" instead of leaving the page.
  useEffect(() => { const f = () => { setPick(null); }; addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  const choose = (p) => { setPick(p); history.pushState({ bk: 'details' }, ''); scrollTo({ top: 0 }); };
  const back = (reload) => { if (history.state?.bk === 'details') history.back(); else setPick(null); if (reload) { load(); setNonce(nonce + 1); } };

  if (page === undefined) return html`<div class="loading"><div class="spinner"></div></div>`;
  if (page.error) {
    return html`<div class="auth-page"><div class="auth-card card center"><${Brand} />
      <h1>This booking link isn't active</h1><p class="muted">${page.error}</p></div></div>`;
  }
  const hasClasses = page.services.some((s) => s.kind === 'class');
  const hasAppts = page.services.some((s) => s.kind === 'appointment');
  const current = tab || (hasClasses ? 'class' : 'appointment');
  let body;
  if (done) body = html`<${Done} page=${page} result=${done} onAgain=${() => { setDone(null); setPick(null); load(); scrollTo({ top: 0 }); }} />`;
  else if (pick) body = html`<${Details} page=${page} bookKey=${bookKey} pick=${pick} onBack=${back}
    onDone=${(r) => { setDone(r); if (history.state?.bk === 'details') history.replaceState(null, ''); scrollTo({ top: 0, behavior: 'smooth' }); }} />`;
  else if (!hasClasses && !hasAppts) body = html`<div class="bk-empty"><p>Nothing to book just yet — please check back soon.</p></div>`;
  else {
    body = html`
      ${page.business.about && html`<p class="bk-about">${page.business.about}</p>`}
      <${MyBookings} today=${page.now.date} />
      ${hasClasses && hasAppts && html`<div class="segmented-toggle bk-tabs" role="tablist">
        <button role="tab" aria-selected=${current === 'class'} class=${current === 'class' ? 'on' : ''} onClick=${() => setTab('class')}><${Icon} name="calendar" size=${16} />Classes</button>
        <button role="tab" aria-selected=${current === 'appointment'} class=${current === 'appointment' ? 'on' : ''} onClick=${() => setTab('appointment')}><${Icon} name="clock" size=${16} />Appointments</button>
      </div>`}
      ${current === 'class' ? html`<${Timetable} key=${'t' + nonce} page=${page} onPick=${choose} />` : html`<${Appointments} key=${'a' + nonce} page=${page} bookKey=${bookKey} onPick=${choose} />`}`;
  }
  return html`<div class="portal bk-portal">
    <${Header} business=${page.business} />
    <main class="bk-main"><${DemoNote} />${body}
      ${page.business.address && !pick && !done && html`<p class="muted small center bk-foot"><${Icon} name="tag" size=${12} /> ${page.business.address}</p>`}</main>
  </div>`;
}

// The customer's own booking: check it, add it to their calendar, cancel it.
function ManagePage({ manageKey }) {
  const [m, setM] = useState(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (m?.booking) rememberMine(m.booking, manageKey); }, [m]);
  useEffect(() => { call('bookingManage', { manageKey }).then((x) => { setM(x); document.title = `Booking ${x.booking.booking_no} · ${x.business.name || CONFIG.BRAND_NAME}`; }).catch((e) => setM({ error: e.message })); }, []);
  if (m === undefined) return html`<div class="loading"><div class="spinner"></div></div>`;
  if (m.error) return html`<div class="auth-page"><div class="auth-card card center"><${Brand} /><h1>Booking not found</h1><p class="muted">${m.error}</p></div></div>`;
  const b = m.booking;
  const cancel = async () => {
    if (!(await confirmDialog({ title: 'Cancel this booking?', message: `${b.service_name} on ${R.fmtLongDay(b.date)} at ${R.fmtTime(b.start)}. Your spot goes to someone else.`, confirmLabel: 'Yes, cancel it', danger: true }))) return;
    setBusy(true);
    try { setM(await call('bookingCancel', { manageKey })); toast('Your booking is cancelled.'); } catch (e) { toastError(e); }
    setBusy(false);
  };
  const wa = R.waLink(m.business.whatsapp, `Hi! About my booking ${b.booking_no} (${b.service_name}, ${R.fmtDay(b.date)} ${R.fmtTime(b.start)}): `);
  const over = ['checked_in', 'no_show'].includes(b.status) || b.date < m.now.date;
  return html`<div class="portal bk-portal">
    <${Header} business=${m.business} />
    <main class="bk-main"><${DemoNote} />
      <h1 class="bk-manage-title">Your booking</h1>
      <${BookingCard} b=${b} business=${m.business}>
        ${b.status !== 'cancelled' && !over && html`<div class="bk-ticket-actions">
          <button class="btn" onClick=${() => downloadIcs(b, m.business.name, m.tz, m.business.address)}><${Icon} name="calendar" size=${16} />Add to calendar</button>
          ${m.canCancel && html`<button class="btn btn-ghost-danger" disabled=${busy} onClick=${cancel}><${Icon} name="x" size=${16} />Cancel booking</button>`}
        </div>`}
        ${b.status !== 'cancelled' && !over && !m.canCancel && html`<p class="muted small">It's too late to cancel online (${m.cancelHours} hour${Number(m.cancelHours) === 1 ? '' : 's'} before). Please message us instead.</p>`}
      <//>
      ${wa && html`<a class="btn btn-wa btn-block" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Message us on WhatsApp</a>`}
      ${m.bookKey && html`<a class="btn btn-ghost btn-block" href=${pageUrl('book.html', m.bookKey)}><${Icon} name="plus" size=${16} />${b.status === 'cancelled' ? 'Book another time' : 'Book something else'}</a>`}
    </main>
  </div>`;
}

function App() {
  const [loc, setLoc] = useState(where());
  useEffect(() => { const f = () => setLoc(where()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  let body;
  if (!B.booking) body = html`<div class="auth-page"><div class="auth-card card"><${Brand} /><h1>Not available</h1><p class="muted">Bookings need the Cloudflare setup. See README.md.</p></div></div>`;
  else if (loc.manage) body = html`<${ManagePage} key=${loc.manage} manageKey=${loc.manage} />`;
  else if (!loc.key) body = html`<div class="auth-page"><div class="auth-card card center"><${Brand} /><h1>This booking link isn't complete</h1><p class="muted">Please use the full link you were sent.</p></div></div>`;
  else body = html`<${BookPage} key=${loc.key} bookKey=${loc.key} />`;
  return html`${body}<${DialogHost} /><${ToastHost} />`;
}

render(html`<${App} />`, document.getElementById('app'));
