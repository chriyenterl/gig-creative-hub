// Booking Hub — the customer booking page (booking/book.html#<booking link key>).
// Customers pick a class from the timetable, or an appointment and a free time, type their name and
// WhatsApp number, and get a booking number plus a private link to check or cancel it (book.html#m=<key>).
//
// Design (tasteskill, a place): the studio's photograph leads, its name set large; then the class timetable,
// the appointments and where to find it, each a section of its own. Photographs zoom 1.03 and rows lift 2px
// under the pointer; the hero arrives once on load. Nothing moves on scroll.
import { html, render, useState, useEffect, useMemo, useRef } from '../lib.js';
import { CONFIG } from '../../config.js';
import { Icon, ToastHost, toast, toastError, DialogHost, confirmDialog } from '../ui.js';
import * as R from './rules.js';
import { bookingBackend, pageUrl, photoSrc, DEMO } from './backend.js';

const B = await bookingBackend({ portal: true });
const call = (action, args) => B.booking.call(action, args);
const photo = (p) => photoSrc(B.booking, p);
const DEMO_CREDITS = DEMO ? (await import('./demo-backend.js')).DEMO_CREDITS : '';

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

const initialsOf = (name) => {
  const words = String(name || CONFIG.BRAND_NAME || 'Book').trim().split(/\s+/);
  return /^[A-Z0-9]{2,3}$/.test(words[0]) ? words[0] : words.map((w) => w[0]).join('').slice(0, 2).toUpperCase();
};
function Brand({ name }) {
  const n = (name || CONFIG.BRAND_NAME || 'Book').trim();
  return html`<span class="brand">${CONFIG.LOGO_URL ? html`<img src=${CONFIG.LOGO_URL} alt="" />` : html`<span class="brand-mark">${initialsOf(n)}</span>`}
    <span class="brand-name">${n}</span></span>`;
}

function downloadIcs(b, business, tz, address) {
  const blob = new Blob([R.icsFor(b, { business, tz, address })], { type: 'text/calendar' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `booking-${b.booking_no || 'gig'}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const mapsLink = (address) => (address ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address) : null);
const area = (address) => String(address || '').split(',').map((x) => x.trim()).filter(Boolean).slice(-2).join(', ');
const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

// A class or service's photograph, square; without one, its colour and initial.
function Thumb({ s, size = 'sm' }) {
  const src = photo(s?.photo);
  return html`<span class=${'bk-thumb bk-thumb-' + size} style=${{ '--c': s?.color || 'var(--accent)' }}>
    ${src ? html`<img src=${src} alt="" loading="lazy" decoding="async" />` : html`<b>${initialsOf(s?.name)}</b>`}</span>`;
}

// ── A row of days to pick from ─────────────────────────────────────────────
function DateStrip({ dates, value, onChange, today, count, isOff }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current?.querySelector('[aria-pressed="true"]');
    if (el && ref.current) ref.current.scrollTo({ left: el.offsetLeft - ref.current.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [value]);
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
  if (x.left <= 0) return { text: waitlistOn ? 'Full · waitlist' : 'Full', tone: 'bad' };
  if (x.left <= 3) return { text: `${x.left} spot${x.left === 1 ? '' : 's'} left`, tone: 'warn' };
  return { text: `${x.left} spots`, tone: 'good' };
}

// ── The first screen: the studio's photograph and its name ────────────────
let entered = false; // the hero arrives once a visit
function Hero({ page, hasClasses, hasAppts }) {
  const { business: biz, rules, now, services } = page;
  const [enter] = useState(() => { const first = !entered; entered = true; return first; });
  const cover = photo(biz.cover);
  const hrs = R.hoursFor(now.date, rules);
  let open = hrs ? `Open today ${R.fmtTime(R.fromMin(hrs.open))} – ${R.fmtTime(R.fromMin(hrs.close))}` : null;
  if (!hrs) {
    const next = Array.from({ length: 7 }, (_, i) => R.addDays(now.date, i + 1)).find((d) => R.hoursFor(d, rules));
    open = next ? `Closed today · opens ${R.relDay(next, now.date)} ${R.fmtTime(R.fromMin(R.hoursFor(next, rules).open))}` : 'Closed today';
  }
  const prices = services.map((s) => Number(s.price)).filter((n) => n > 0);
  const facts = [open, area(biz.address), prices.length ? `From ${R.fmtPrice(Math.min(...prices), biz.currency)}` : null].filter(Boolean);
  const name = biz.name || CONFIG.BRAND_NAME;
  return html`<section class=${'bk-hero' + (cover ? '' : ' no-photo')} data-enter=${enter ? '' : undefined} aria-labelledby="bk-name">
    ${cover && html`<div class="bk-hero-media"><img src=${cover} alt=${name} fetchpriority="high" decoding="async" /></div>`}
    <div class="bk-wrap bk-hero-body">
      <h1 id="bk-name" class="bk-hero-name"><span>${name}</span></h1>
      <div class="bk-hero-side">
        ${biz.about && html`<p class="bk-hero-lead">${biz.about}</p>`}
        ${facts.length > 0 && html`<ul class="bk-facts">${facts.map((f) => html`<li key=${f}>${f}</li>`)}</ul>`}
        <div class="bk-hero-acts">
          ${hasClasses && html`<button class="btn btn-primary btn-lg" onClick=${() => jump('bk-classes')}>Book a class</button>`}
          ${hasAppts && html`<button class=${'btn btn-lg' + (hasClasses ? '' : ' btn-primary')} onClick=${() => jump('bk-appts')}>Book an appointment</button>`}
        </div>
      </div>
    </div>
  </section>`;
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
    ${classes.length > 1 && html`<div class="bk-filter" role="group" aria-label="Which class">
      <button class=${'bk-choice' + (!only ? ' on' : '')} aria-pressed=${!only} onClick=${() => setOnly('')}>All classes</button>
      ${classes.map((c) => html`<button key=${c.id} class=${'bk-choice' + (only === c.id ? ' on' : '')} aria-pressed=${only === c.id} onClick=${() => setOnly(only === c.id ? '' : c.id)}>
        <i class="bk-swatch" style=${{ background: c.color || 'var(--accent)' }}></i>${c.name}</button>`)}
    </div>`}
    <${DateStrip} dates=${dates} value=${date} onChange=${setDate} today=${now.date} count=${(d) => list.filter((x) => x.date === d).length} />
    <h3 class="bk-day-title">${R.relDay(date, now.date) === R.fmtDay(date) ? R.fmtLongDay(date) : html`${R.relDay(date, now.date)} <span>${R.fmtLongDay(date)}</span>`}</h3>
    ${day.length ? html`<ul class="bk-sessions">${day.map((x) => {
      const s = svc.get(x.service_id);
      const sp = spotsText(x, rules.waitlist);
      const can = !x.closed && (x.left > 0 || rules.waitlist);
      return html`<li key=${x.id}><button class="bk-session" disabled=${!can} onClick=${() => onPick({ service: s, session: x })}>
        <span class="bk-time"><b>${R.fmtTime(x.start)}</b><span>${R.fmtDuration(x.duration_min)}</span></span>
        <${Thumb} s=${s} />
        <span class="bk-session-main">
          <span class="bk-session-name">${s.name}</span>
          <span class="bk-session-sub">${[x.staff_name && 'with ' + x.staff_name, x.location].filter(Boolean).join(' · ') || ' '}</span>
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
  const [service, setService] = useState(null);
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState(null);
  const pickRef = useRef(null);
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
  const choose = (s) => { setService(s); setStaffId(''); requestAnimationFrame(() => pickRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  const withNames = (s) => page.team.filter((t) => (s.staff || []).includes(t.id)).map((t) => t.name);

  if (!service) {
    return html`<ul class="bk-services">${services.map((s) => {
      const src = photo(s.photo);
      const names = withNames(s);
      return html`<li key=${s.id}><button class=${'bk-service' + (src ? '' : ' no-photo')} onClick=${() => choose(s)} style=${{ '--c': s.color || 'var(--accent)' }}>
        ${src && html`<span class="bk-service-media"><img src=${src} alt="" loading="lazy" decoding="async" /></span>`}
        <span class="bk-service-body">
          <span class="bk-service-top"><b>${s.name}</b>${R.fmtPrice(s.price, page.business.currency) && html`<span class="bk-price">${R.fmtPrice(s.price, page.business.currency)}</span>`}</span>
          <span class="bk-service-meta">${R.fmtDuration(s.duration_min)}${names.length ? ' · with ' + (names.length > 2 ? names.slice(0, 2).join(', ') + ' and more' : names.join(' or ')) : ''}</span>
          ${s.description && html`<span class="bk-desc">${s.description}</span>`}
          <span class="bk-service-cta">Choose a time<${Icon} name="chevron" size=${16} /></span>
        </span>
      </button></li>`;
    })}</ul>`;
  }
  const groups = slots ? [['Morning', (t) => R.toMin(t) < 720], ['Afternoon', (t) => R.toMin(t) >= 720 && R.toMin(t) < 1020], ['Evening', (t) => R.toMin(t) >= 1020]]
    .map(([label, f]) => [label, slots.filter((x) => f(x.start))]).filter(([, l]) => l.length) : [];
  return html`<div class="bk-picker" ref=${pickRef}>
    <div class="bk-picked">
      <${Thumb} s=${service} size="lg" />
      <div>
        ${services.length > 1 && html`<button class="back-link" onClick=${() => setService(null)}><${Icon} name="back" size=${16} />All appointments</button>`}
        <h3>${service.name}</h3>
        <p class="bk-service-meta">${R.fmtDuration(service.duration_min)}${R.fmtPrice(service.price, page.business.currency) ? ' · ' + R.fmtPrice(service.price, page.business.currency) : ''}</p>
        ${service.description && html`<p class="bk-desc">${service.description}</p>`}
      </div>
    </div>
    ${team.length > 1 && html`<div class="bk-step"><h4>Who with?</h4><div class="bk-filter">
      <button class=${'bk-choice' + (!staffId ? ' on' : '')} aria-pressed=${!staffId} onClick=${() => setStaffId('')}>Anyone</button>
      ${team.map((t) => html`<button key=${t.id} class=${'bk-choice' + (staffId === t.id ? ' on' : '')} aria-pressed=${staffId === t.id} onClick=${() => setStaffId(t.id)}>${t.name}${t.role ? html`<span>${t.role}</span>` : ''}</button>`)}
    </div></div>`}
    <div class="bk-step"><h4>Pick a day</h4>
      <${DateStrip} dates=${dates} value=${date} onChange=${setDate} today=${now.date} isOff=${(d) => !worksOn(d)} /></div>
    ${date && html`<div class="bk-step"><h4>Free times · ${R.fmtLongDay(date)}</h4>
      ${slots === undefined ? html`<div class="bk-slots-loading"><div class="spinner"></div></div>`
        : slots && slots.length ? groups.map(([label, list]) => html`<div class="bk-slot-group" key=${label}><span class="bk-slot-label">${label}</span>
            <div class="bk-slots">${list.map((x) => html`<button key=${x.start} class="bk-slot" onClick=${() => onPick({ service, date, start: x.start, staffId: staffId || null,
              staffName: staffId ? team.find((t) => t.id === staffId)?.name : x.staff.length === 1 && x.staff[0] ? page.team.find((t) => t.id === x.staff[0])?.name : '' })}>${R.fmtTime(x.start)}</button>`)}</div></div>`)
        : html`<div class="bk-empty"><p>No free times this day — please try another day.</p></div>`}
    </div>`}
  </div>`;
}

// ── Where to find the studio ──────────────────────────────────────────────
function Visit({ page }) {
  const { business: biz, rules, now } = page;
  const todayWd = R.weekdayOf(now.date);
  const closedSoon = (rules.closedDates || []).filter((d) => d >= now.date && d <= R.addDays(now.date, 30)).slice(0, 4);
  const wa = R.waLink(biz.whatsapp, 'Hi! ');
  return html`<section id="bk-visit" class="bk-sec bk-visit" aria-labelledby="bk-visit-h">
    <div class="bk-wrap bk-visit-grid">
      <div class="bk-visit-where">
        <h2 id="bk-visit-h" class="bk-eyebrow">Where to find us</h2>
        ${biz.address ? html`<p class="bk-address">${biz.address}</p>` : html`<p class="bk-address">${biz.name || CONFIG.BRAND_NAME}</p>`}
        <div class="bk-visit-acts">
          ${mapsLink(biz.address) && html`<a class="btn btn-primary" href=${mapsLink(biz.address)} target="_blank" rel="noopener"><${Icon} name="external" size=${16} />Get directions</a>`}
          ${wa && html`<a class="btn" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />WhatsApp us</a>`}
        </div>
        ${rules.policy && html`<p class="bk-visit-note">${rules.policy}</p>`}
      </div>
      <div class="bk-hours-card">
        <h3>Opening hours</h3>
        <dl class="bk-week-hours">${R.WEEK.map((d) => {
          const h = rules.hours?.[d];
          return html`<div key=${d} class=${d === todayWd ? 'today' : ''}><dt>${R.WEEKDAY_NAMES[d]}</dt>
            <dd>${h ? `${R.fmtTime(h.open)} – ${R.fmtTime(h.close)}` : 'Closed'}</dd></div>`;
        })}</dl>
        ${closedSoon.length > 0 && html`<p class="bk-visit-note">Closed on ${closedSoon.map((d) => R.fmtDay(d)).join(', ')}.</p>`}
      </div>
    </div>
  </section>`;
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
  const src = photo(service.photo);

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
  return html`<div class="bk-wrap bk-flow">
    <button type="button" class="back-link" onClick=${() => onBack()}><${Icon} name="back" size=${16} />Back to the ${session ? 'timetable' : 'appointments'}</button>
    <div class="bk-flow-grid">
      <aside class="bk-summary">
        ${src ? html`<span class="bk-summary-media"><img src=${src} alt="" /></span>` : html`<span class="bk-summary-band" style=${{ background: service.color || 'var(--accent)' }}></span>`}
        <div class="bk-summary-body">
          <span class="bk-eyebrow">${session ? 'Class' : 'Appointment'}</span>
          <h2>${service.name}</h2>
          <p class="bk-summary-when">${R.fmtLongDay(when.date)}<br />${R.fmtTime(when.start)} – ${R.fmtTime(when.finish)}</p>
          <p class="bk-service-meta">${[withWho && 'with ' + withWho, session?.location, price].filter(Boolean).join(' · ')}</p>
          ${waitlist && html`<p class="bk-wait-note"><${Icon} name="list" size=${14} />This class is full. Join the waitlist and you'll be booked in automatically if a spot opens up.</p>`}
        </div>
      </aside>
      <form class="bk-details" onSubmit=${submit} novalidate>
        <h1 class="bk-form-title">Your details</h1>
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
        <p class="bk-policy">${Number(rules.cancelHours) > 0 ? `Free to cancel online until ${rules.cancelHours} hour${Number(rules.cancelHours) === 1 ? '' : 's'} before.` : 'You can cancel online any time before it starts.'}
          ${!rules.autoConfirm && ' We\'ll confirm your booking on WhatsApp.'}</p>
        <button class="btn btn-primary btn-lg btn-block" disabled=${busy}>
          <${Icon} name=${waitlist ? 'list' : 'check'} size=${18} />${busy ? 'One moment…' : waitlist ? 'Join the waitlist' : rules.autoConfirm ? 'Confirm booking' : 'Send booking request'}</button>
      </form>
    </div>
  </div>`;
}

// The booking as a ticket: its photograph, its number, when and where.
function Ticket({ b, business, children }) {
  const src = photo(b.photo);
  return html`<section class=${'bk-ticket' + (src ? '' : ' no-photo')}>
    ${src ? html`<span class="bk-ticket-media"><img src=${src} alt="" /></span>` : html`<span class="bk-summary-band" style=${{ background: b.color || 'var(--accent)' }}></span>`}
    <div class="bk-ticket-body">
      <div class="bk-ticket-top"><span class="bk-ticket-no">${b.booking_no}</span><span class=${'pill pill-' + (R.BOOKING_STATUS[b.status]?.tone || 'info')}>${R.CUSTOMER_STATUS[b.status] || 'Booked'}</span></div>
      <h2>${b.service_name}</h2>
      <p class="bk-summary-when">${R.fmtLongDay(b.date)} · ${R.fmtTime(b.start)} – ${R.fmtTime(b.finish)}</p>
      <dl class="facts">
        ${b.staff_name && html`<dt>With</dt><dd>${b.staff_name}</dd>`}
        ${b.location && html`<dt>Room</dt><dd>${b.location}</dd>`}
        ${business?.address && html`<dt>Where</dt><dd>${business.address}</dd>`}
        ${b.people > 1 && html`<dt>People</dt><dd>${b.people}</dd>`}
        ${R.fmtPrice(b.price, b.currency) && html`<dt>Price</dt><dd>${R.fmtPrice(b.price, b.currency)}${b.people > 1 && b.price ? ' each' : ''}</dd>`}
        <dt>Name</dt><dd>${b.customer_name}</dd>
      </dl>
    </div>
    ${children && html`<div class="bk-ticket-foot">${children}</div>`}
  </section>`;
}

function Done({ page, result, onAgain }) {
  const b = result.booking;
  const link = pageUrl('book.html', 'm=' + result.manageKey);
  const first = String(b.customer_name || '').split(/\s+/)[0];
  const title = b.status === 'waitlist' ? `You're on the waitlist${first ? ', ' + first : ''}` : b.status === 'pending' ? `Request sent${first ? ', ' + first : ''}` : `You're booked${first ? ', ' + first : ''}`;
  const sub = b.status === 'waitlist' ? 'If a spot opens up you\'ll be booked in automatically, and we\'ll let you know on WhatsApp.'
    : b.status === 'pending' ? 'We\'ll confirm your booking on WhatsApp shortly.' : 'See you there. Keep your booking number handy.';
  const wa = R.waLink(page.business.whatsapp, `Hi! About my booking ${b.booking_no} (${b.service_name}, ${R.fmtDay(b.date)} ${R.fmtTime(b.start)}): `);
  return html`<div class="bk-wrap bk-flow bk-done">
    <div class="bk-done-head" data-enter>
      <span class="done-icon"><${Icon} name=${b.status === 'waitlist' ? 'list' : 'check'} size=${28} /></span>
      <h1>${title}</h1>
      <p>${sub}</p>
    </div>
    <${Ticket} b=${b} business=${page.business}>
      <div class="bk-ticket-actions">
        ${b.status !== 'waitlist' && html`<button class="btn" onClick=${() => downloadIcs(b, page.business.name, page.rules.tz, page.business.address)}><${Icon} name="calendar" size=${16} />Add to calendar</button>`}
        <a class="btn" href=${link}><${Icon} name="edit" size=${16} />View or cancel</a>
        ${wa && html`<a class="btn" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Message us</a>`}
      </div>
      <p class="bk-ticket-link">Your booking link: <a class="link break" href=${link}>${link.replace(/^https?:\/\//, '')}</a></p>
    <//>
    <button class="btn btn-ghost bk-again" onClick=${onAgain}><${Icon} name="plus" size=${16} />Book something else</button>
  </div>`;
}

function MyBookings({ today }) {
  const [list, setList] = useState(() => readMine().filter((x) => x.date >= today && x.status !== 'cancelled'));
  if (!list.length) return null;
  return html`<div class="bk-wrap"><section class="bk-mine" aria-label="Your bookings"><h2 class="bk-eyebrow">Your bookings</h2>
    <ul>${list.slice(0, 4).map((x) => html`<li key=${x.key}><a href=${pageUrl('book.html', 'm=' + x.key)}>
      <span><b>${x.what}</b><span class="muted"> · ${R.relDay(x.date, today)}, ${R.fmtTime(x.start)}</span></span><${Icon} name="chevron" size=${16} /></a></li>`)}</ul>
    <button class="link small" onClick=${() => { saveMine([]); setList([]); }}>Clear this list</button></section></div>`;
}

function Top({ business, sections }) {
  const wa = R.waLink(business.whatsapp, 'Hi! ');
  return html`<header class="bk-top"><div class="bk-wrap bk-top-row">
    <a class="bk-top-brand" href=${location.pathname + location.search + location.hash} onClick=${(e) => { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); }}><${Brand} name=${business.name} /></a>
    ${sections && html`<nav class="bk-top-nav" aria-label="Sections">${sections.map(([id, label]) => html`<button key=${id} class="bk-top-link" onClick=${() => jump(id)}>${label}</button>`)}</nav>`}
    ${wa && html`<a class="btn btn-sm bk-top-wa" href=${wa} target="_blank" rel="noopener" aria-label="WhatsApp us"><${Icon} name="whatsapp" size=${16} /><span>WhatsApp</span></a>`}
  </div></header>`;
}

function Foot({ business }) {
  return html`<footer class="bk-foot"><div class="bk-wrap">
    <p><b>${business.name || CONFIG.BRAND_NAME}</b>${business.address ? ' · ' + area(business.address) : ''}</p>
    <p class="bk-foot-small">Online booking by ${CONFIG.BRAND_NAME}${DEMO_CREDITS ? html`<br />${DEMO_CREDITS}` : ''}</p>
  </div></footer>`;
}

function DemoNote() {
  return DEMO ? html`<div class="bk-demo" role="note"><${Icon} name="alert" size=${14} /><span><b>Demo</b> — a sample studio. Bookings are saved only in this browser.</span></div>` : null;
}

// ── The page ───────────────────────────────────────────────────────────────
function BookPage({ bookKey }) {
  const [page, setPage] = useState(undefined);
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
  if (done || pick) {
    return html`<div class="portal bk-portal">
      <${DemoNote} />
      <${Top} business=${page.business} />
      <main class="bk-main">
        ${done ? html`<${Done} page=${page} result=${done} onAgain=${() => { setDone(null); setPick(null); load(); scrollTo({ top: 0 }); }} />`
          : html`<${Details} page=${page} bookKey=${bookKey} pick=${pick} onBack=${back}
              onDone=${(r) => { setDone(r); if (history.state?.bk === 'details') history.replaceState(null, ''); scrollTo({ top: 0, behavior: 'smooth' }); }} />`}
      </main>
      <${Foot} business=${page.business} />
    </div>`;
  }
  const sections = [hasClasses && ['bk-classes', 'Classes'], hasAppts && ['bk-appts', 'Appointments'], ['bk-visit', 'Visit']].filter(Boolean);
  return html`<div class="portal bk-portal">
    <${DemoNote} />
    <${Top} business=${page.business} sections=${sections} />
    <main class="bk-main">
      <${Hero} page=${page} hasClasses=${hasClasses} hasAppts=${hasAppts} />
      <${MyBookings} today=${page.now.date} />
      ${!hasClasses && !hasAppts && html`<div class="bk-wrap"><div class="bk-empty"><p>Nothing to book just yet — please check back soon.</p></div></div>`}
      ${hasClasses && html`<section id="bk-classes" class="bk-sec" aria-labelledby="bk-classes-h"><div class="bk-wrap">
        <header class="bk-sec-head"><h2 id="bk-classes-h">Class timetable</h2>
          <p>Pick a day, then a class. Book up to ${page.rules.maxDaysAhead} days ahead.</p></header>
        <${Timetable} key=${'t' + nonce} page=${page} onPick=${choose} />
      </div></section>`}
      ${hasAppts && html`<section id="bk-appts" class="bk-sec" aria-labelledby="bk-appts-h"><div class="bk-wrap">
        <header class="bk-sec-head"><h2 id="bk-appts-h">Appointments</h2>
          <p>Choose a service, then a free time${page.team.length > 1 ? ' with the person you like' : ''}.</p></header>
        <${Appointments} key=${'a' + nonce} page=${page} bookKey=${bookKey} onPick=${choose} />
      </div></section>`}
      <${Visit} page=${page} />
    </main>
    <${Foot} business=${page.business} />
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
    <${DemoNote} />
    <${Top} business=${m.business} />
    <main class="bk-main">
      <div class="bk-wrap bk-flow bk-done">
        <h1 class="bk-manage-title">Your booking</h1>
        <${Ticket} b=${b} business=${m.business}>
          ${b.status !== 'cancelled' && !over && html`<div class="bk-ticket-actions">
            <button class="btn" onClick=${() => downloadIcs(b, m.business.name, m.tz, m.business.address)}><${Icon} name="calendar" size=${16} />Add to calendar</button>
            ${wa && html`<a class="btn" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Message us</a>`}
            ${m.canCancel && html`<button class="btn btn-ghost-danger" disabled=${busy} onClick=${cancel}><${Icon} name="x" size=${16} />Cancel booking</button>`}
          </div>`}
          ${b.status !== 'cancelled' && !over && !m.canCancel && html`<p class="bk-ticket-link">It's too late to cancel online (${m.cancelHours} hour${Number(m.cancelHours) === 1 ? '' : 's'} before). Please message us instead.</p>`}
          ${(b.status === 'cancelled' || over) && wa && html`<div class="bk-ticket-actions"><a class="btn" href=${wa} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />Message us</a></div>`}
        <//>
        ${m.bookKey && html`<a class="btn btn-ghost bk-again" href=${pageUrl('book.html', m.bookKey)}><${Icon} name="plus" size=${16} />${b.status === 'cancelled' ? 'Book another time' : 'Book something else'}</a>`}
      </div>
    </main>
    <${Foot} business=${m.business} />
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
