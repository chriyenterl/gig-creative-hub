// Booking Hub — the staff app (booking/index.html). The team signs in with their name + passcode
// (owners through the Creative Hub); everyone runs the day, owners also change the setup.
import { html, render, useState, useEffect, useMemo } from '../lib.js';
import { CONFIG } from '../../config.js';
import { hrefFor, go, parseHash, copyText, timeAgo, downloadCSV } from '../util.js';
import { Icon, PageHead, Empty, Tabs, Modal, DialogHost, ToastHost, TooltipHost, InstallButton, InstallHelpHost, PasscodeInput, confirmDialog, toast, toastError, isInstalledApp } from '../ui.js';
import * as R from './rules.js';
import { DEMO, pageUrl } from './backend.js';
import {
  B, getS, setS, useS, bk, bkForce, loadAll, today, svcOf, sessionOf, customerOf, passesOf, phoneOf, isOwner, bookLink, manageLink, money, byWhen,
  sessionName, colorOf, whenText, StatusPill, PaidPill, Swatch, WaButton, setStatus, QuickAction, DayNav,
} from './staff.js';
import { Timetable, ClassPage } from './app-schedule.js';
import { Customers, CustomerPage } from './app-customers.js';
import { Setup, Reports, SETUP_TABS } from './app-setup.js';

const TITLE = 'Booking Hub';

// ── Alerts: a chime + pop-up for new online bookings, and push notifications with the app closed ──
const ALERT_KEY = 'gig-booking-alerts';
const alertChoice = () => { try { return localStorage.getItem(ALERT_KEY); } catch { return null; } };
const alertsOn = () => alertChoice() === 'on';
const swReady = !DEMO && 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
const isIPhone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const deviceName = () => {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  return /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Computer';
};
const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
let pushActive = false;
async function syncPush(create) {
  const key = getS().me?.pushKey;
  if (!key || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return null;
  try {
    const reg = await swReady;
    if (!reg) return null;
    let sub = await reg.pushManager.getSubscription();
    const want = keyBytes(key);
    const have = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
    if (sub && have && (have.length !== want.length || have.some((b, i) => b !== want[i]))) { await sub.unsubscribe(); sub = null; }
    if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
    if (!sub) return null;
    await B.booking.call('bkPushSubscribe', { subscription: sub.toJSON(), device: deviceName() });
    pushActive = true;
    return sub;
  } catch { return null; }
}
async function stopPush() {
  pushActive = false;
  try {
    const sub = await (await swReady)?.pushManager.getSubscription();
    if (!sub) return;
    await B.booking.call('bkPushUnsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe();
  } catch {}
}
let audio = null;
const unlockAudio = () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch {} };
addEventListener('pointerdown', unlockAudio, { once: true });
function chime() {
  try {
    unlockAudio();
    const t = audio.currentTime;
    [[784, 0], [1175, 0.16]].forEach(([f, d]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
      o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.3);
    });
  } catch {}
}
async function turnOnAlerts() {
  if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} }
  try { localStorage.setItem(ALERT_KEY, 'on'); } catch {}
  chime();
  const sub = await syncPush(true);
  if (sub) {
    const r = await B.booking.call('bkPushTest', { endpoint: sub.endpoint }).catch(() => ({ ok: false }));
    return toast(r.ok ? "Alerts on — you'll get a notification for every new online booking, even when the app is closed." : 'Alerts on while the Booking Hub is open.');
  }
  if (getS().me?.pushKey && isIPhone() && !isInstalledApp()) return toast('Alerts on while this page is open. For alerts with the app closed, add the Booking Hub to your Home Screen (Share → Add to Home Screen) and turn alerts on there.');
  toast('Alerts on — this device will chime when a new booking comes in while the Booking Hub is open.');
}
async function turnOffAlerts() { try { localStorage.setItem(ALERT_KEY, 'off'); } catch {} await stopPush(); }

function popup(b) {
  if (pushActive || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`New booking ${b.booking_no}`, { body: `${b.customer_name} — ${b.service_name}, ${whenText(b)}`, tag: b.id });
    n.onclick = () => { window.focus(); go('booking/' + b.id); n.close(); };
  } catch {}
}

// Every 30 seconds: fetch the latest, and say so when new online bookings came in.
async function refresh(quiet = true) {
  const before = new Set(getS().bookings.map((b) => b.id));
  const d = await loadAll();
  const fresh = d.bookings.filter((b) => !before.has(b.id) && b.source === 'online');
  if (fresh.length && before.size) {
    if (alertsOn()) { chime(); fresh.forEach(popup); }
    toast(fresh.length === 1 ? `New booking: ${fresh[0].customer_name} — ${fresh[0].service_name}, ${whenText(fresh[0])}` : `${fresh.length} new bookings`);
  } else if (!quiet) toast('Up to date.');
}

// ── Today (or any one day) ───────────────────────────────────────────────
// Everything on a date, in time order: classes (with how full they are) and appointments.
function dayItems(s, date) {
  const classes = s.sessions.filter((x) => x.date === date).map((x) => ({ type: 'class', id: x.id, start: x.start, x }));
  const appts = s.bookings.filter((b) => b.date === date && b.kind === 'appointment' && !['cancelled'].includes(b.status)).map((b) => ({ type: 'appt', id: b.id, start: b.start, b }));
  return [...classes, ...appts].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}
function classCounts(s, x) {
  const list = s.bookings.filter((b) => b.session_id === x.id);
  const n = (f) => list.filter(f).reduce((t, b) => t + (Number(b.people) || 1), 0);
  return { booked: n(R.holds), came: n((b) => b.status === 'checked_in'), waiting: n((b) => b.status === 'waitlist'), noshow: n((b) => b.status === 'no_show') };
}

function AgendaRow({ it, s, compact }) {
  if (it.type === 'class') {
    const x = it.x;
    const c = classCounts(s, x);
    const off = x.status === 'cancelled';
    return html`<li><a class=${'bk-ag' + (off ? ' off' : '')} href=${hrefFor('class/' + x.id)}>
      <span class="bk-ag-time"><b>${R.fmtTime(x.start)}</b><span>${R.fmtDuration(x.duration_min)}</span></span>
      <span class="bk-ag-bar" style=${{ background: colorOf(x.service_id) }}></span>
      <span class="bk-ag-main"><b>${sessionName(x)}</b>
        <span class="muted small">${off ? 'Cancelled' : [R.teamName(s.settings, x.staff_id), x.location, 'Class'].filter(Boolean).join(' · ')}</span></span>
      <span class="bk-ag-side">${!off && html`<span class="bk-fill" data-tip="Booked / spots"><b>${c.booked}</b>/${x.capacity}</span>
        <span class="muted small">${[c.came && `${c.came} came`, c.waiting && `${c.waiting} waiting`].filter(Boolean).join(' · ') || (c.booked >= x.capacity ? 'Full' : `${x.capacity - c.booked} free`)}</span>`}</span>
    </a></li>`;
  }
  const b = it.b;
  return html`<li><a class="bk-ag" href=${hrefFor('booking/' + b.id)}>
    <span class="bk-ag-time"><b>${R.fmtTime(b.start)}</b><span>${R.fmtDuration(R.toMin(b.finish) - R.toMin(b.start))}</span></span>
    <span class="bk-ag-bar" style=${{ background: colorOf(b.service_id) }}></span>
    <span class="bk-ag-main"><b>${b.customer_name}${b.people > 1 ? ` +${b.people - 1}` : ''}</b>
      <span class="muted small">${[b.service_name, b.staff_name && 'with ' + b.staff_name].filter(Boolean).join(' · ')}</span></span>
    <span class="bk-ag-side">${compact ? html`<${StatusPill} status=${b.status} small />` : html`<span class="bk-ag-acts"><${PaidPill} b=${b} /><${StatusPill} status=${b.status} small /><${QuickAction} b=${b} small /></span>`}</span>
  </a></li>`;
}

function SetupSteps() {
  const s = useS();
  const steps = [
    { done: !!s.settings.businessName, label: 'Add your business name, address and WhatsApp', href: hrefFor('setup/page') },
    { done: (s.settings.team || []).length > 0, label: 'Add the coaches / staff customers book with', href: hrefFor('setup/team') },
    { done: s.services.length > 0, label: 'Add your classes and appointment services', href: hrefFor('setup/services') },
    { done: !s.services.some((x) => x.kind === 'class') || s.sessions.length > 0, label: 'Put your classes on the timetable', href: hrefFor('timetable') },
    { done: s.bookings.length > 0, label: 'Share your booking link with customers', href: hrefFor('setup/page') },
  ];
  if (steps.every((x) => x.done)) return null;
  return html`<section class="card bk-setup">
    <header class="card-head"><h2>Get your Booking Hub ready</h2><span class="muted small">${steps.filter((x) => x.done).length} of ${steps.length} done</span></header>
    <ol class="bk-setup-steps">${steps.map((x, i) => html`<li class=${x.done ? 'done' : ''}><a href=${isOwner() || i > 2 ? x.href : undefined}>
      <span class="bk-setup-n">${x.done ? html`<${Icon} name="check" size=${14} />` : i + 1}</span><span>${x.label}</span>${!x.done && html`<${Icon} name="chevron" size=${16} />`}</a></li>`)}</ol>
    ${!isOwner() && html`<p class="muted small">Ask an owner to do the setup steps.</p>`}
  </section>`;
}

function Today({ query }) {
  const s = useS();
  const t = today();
  const date = R.isDate(query.date) ? query.date : t;
  const items = dayItems(s, date);
  const day = s.bookings.filter((b) => b.date === date && R.holds(b));
  const ppl = (list) => list.reduce((n, b) => n + (Number(b.people) || 1), 0);
  const pending = s.bookings.filter((b) => b.status === 'pending' && b.date >= t).sort(byWhen);
  const waiting = s.bookings.filter((b) => b.status === 'waitlist' && b.date >= t);
  const week = s.bookings.filter((b) => b.date > date && b.date <= R.addDays(date, 7) && R.holds(b));
  const tomorrow = R.addDays(t, 1);
  const remind = s.bookings.filter((b) => b.date === tomorrow && ['confirmed', 'pending'].includes(b.status)).sort(byWhen);
  const reminded = remind.filter((b) => b.reminded_at).length;
  const set = (d) => go('', d === t ? {} : { date: d }, { replace: true });
  return html`
    <${PageHead} title=${date === t ? 'Today' : R.relDay(date, t)} sub=${R.fmtLongDay(date) + (s.settings.businessName ? ' · ' + s.settings.businessName : '')}>
      <a class="btn btn-primary" href=${hrefFor('new', { date })}><${Icon} name="plus" size=${16} />New booking</a>
      ${bookLink() && html`<button class="btn" onClick=${async () => { await copyText(bookLink()); toast('Booking link copied — paste it in WhatsApp, Instagram bio…'); }}>
        <${Icon} name="link" size=${16} />Copy booking link</button>`}
    <//>
    <${SetupSteps} />
    ${pending.length > 0 && html`<a class="bk-alert" href=${hrefFor('bookings', { tab: 'approve' })}><${Icon} name="clock" size=${18} />
      <span><b>${pending.length} online booking${pending.length === 1 ? '' : 's'} to approve</b> — ${pending.slice(0, 3).map((b) => b.customer_name).join(', ')}${pending.length > 3 ? '…' : ''}</span><${Icon} name="chevron" size=${16} /></a>`}
    <div class="stats">
      <div class="stat"><span class="stat-top"><span class="stat-label">${date === t ? 'Booked today' : 'Booked'}</span><span class="stat-icon"><${Icon} name="calendar" /></span></span>
        <span class="stat-value">${ppl(day)}</span><span class="stat-sub">${day.length} booking${day.length === 1 ? '' : 's'}</span></div>
      <div class="stat"><span class="stat-top"><span class="stat-label">Checked in</span><span class="stat-icon"><${Icon} name="check" /></span></span>
        <span class="stat-value">${ppl(day.filter((b) => b.status === 'checked_in'))}</span><span class="stat-sub">of ${ppl(day)} people</span></div>
      <a class="stat" href=${hrefFor('calendar', { date })}><span class="stat-top"><span class="stat-label">Next 7 days</span><span class="stat-icon"><${Icon} name="grid" /></span></span>
        <span class="stat-value">${week.length}</span><span class="stat-sub">bookings coming up</span></a>
      <a class=${'stat' + (pending.length ? ' stat-warn' : '')} href=${hrefFor('bookings', { tab: pending.length ? 'approve' : 'waitlist' })}>
        <span class="stat-top"><span class="stat-label">${pending.length ? 'To approve' : 'Waitlist'}</span><span class="stat-icon"><${Icon} name=${pending.length ? 'clock' : 'list'} /></span></span>
        <span class="stat-value">${pending.length || waiting.length}</span><span class="stat-sub">${pending.length ? `${waiting.length} on waitlists` : 'people waiting for a spot'}</span></a>
    </div>
    <div class="dash-grid bk-today-grid">
      <section class="card card-wide">
        <header class="card-head"><h2>Schedule</h2><${DayNav} date=${date} onChange=${set} /></header>
        ${items.length ? html`<ul class="bk-agenda">${items.map((it) => html`<${AgendaRow} key=${it.id} it=${it} s=${s} />`)}</ul>`
          : html`<${Empty} icon="calendar" title="Nothing booked">${R.hoursFor(date, s.settings) ? 'No classes or appointments on this day yet.' : 'You\'re closed on this day.'}<//>`}
      </section>
      <section class="card">
        <header class="card-head"><h2>Reminders for tomorrow</h2><span class="muted small">${remind.length ? `${reminded} of ${remind.length} sent` : ''}</span></header>
        ${remind.length ? html`<ul class="bk-remind">${remind.map((b) => html`<li key=${b.id}>
            <a href=${hrefFor('booking/' + b.id)}><b>${b.customer_name}</b><span class="muted small">${R.fmtTime(b.start)} · ${b.service_name}</span></a>
            ${b.reminded_at ? html`<span class="bk-sent"><${Icon} name="check" size=${14} />Sent</span>` : html`<${WaButton} b=${b} kind="reminder" small label="Remind" />`}
          </li>`)}</ul>
          <p class="muted small">Each button opens WhatsApp with the reminder typed out — just press send.</p>`
          : html`<p class="muted">Nobody booked for tomorrow yet.</p>`}
      </section>
      <section class="card">
        <header class="card-head"><h2>Latest online bookings</h2><a class="link small" href=${hrefFor('bookings')}>All bookings →</a></header>
        ${(() => {
          const latest = s.bookings.filter((b) => b.source === 'online').sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 6);
          return latest.length ? html`<ul class="order-mini">${latest.map((b) => html`<li key=${b.id}><a href=${hrefFor('booking/' + b.id)}>
              <span><b>${b.customer_name}</b><span class="muted small"> — ${b.service_name}, ${whenText(b)}</span></span>
              <span class="order-mini-right"><span class="muted">${timeAgo(b.created_at)}</span><${StatusPill} status=${b.status} small /></span></a></li>`)}</ul>`
            : html`<p class="muted">Bookings customers make with your booking link show up here.</p>`;
        })()}
      </section>
    </div>`;
}

// ── Calendar: a week at a glance ─────────────────────────────────────────
function Calendar({ query }) {
  const s = useS();
  const t = today();
  const date = R.isDate(query.date) ? query.date : t;
  const monday = R.mondayOf(date);
  const days = Array.from({ length: 7 }, (_, i) => R.addDays(monday, i));
  const [staff, setStaff] = useState('');
  const set = (d) => go('calendar', { date: d }, { replace: true });
  const team = (s.settings.team || []);
  const show = (it) => !staff || (it.type === 'class' ? it.x.staff_id === staff : it.b.staff_id === staff);
  return html`
    <${PageHead} title="Calendar" sub=${`${R.fmtDay(days[0], { day: 'numeric', month: 'short' })} – ${R.fmtDay(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`}>
      <a class="btn btn-primary" href=${hrefFor('new')}><${Icon} name="plus" size=${16} />New booking</a>
      <a class="btn" href=${hrefFor('timetable', { add: 1 })}><${Icon} name="calendar" size=${16} />Add classes</a>
    <//>
    <div class="filters bk-cal-bar">
      <${DayNav} date=${date} step=${7} onChange=${set} />
      ${team.length > 1 && html`<select value=${staff} onChange=${(e) => setStaff(e.target.value)} aria-label="Whose diary">
        <option value="">Everyone</option>${team.map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select>`}
    </div>
    <div class="bk-week">${days.map((d) => {
      const items = dayItems(s, d).filter(show);
      const closed = !R.hoursFor(d, s.settings);
      return html`<section key=${d} class=${'bk-week-day' + (d === t ? ' today' : '') + (closed ? ' closed' : '')}>
        <a class="bk-week-head" href=${hrefFor('', { date: d })}><span>${R.fmtDay(d, { weekday: 'short' })}</span><b>${Number(d.slice(8))}</b>
          ${items.length > 0 && html`<span class="muted small">${items.length}</span>`}</a>
        ${items.length ? html`<ul class="bk-week-items">${items.map((it) => {
          if (it.type === 'class') {
            const c = classCounts(s, it.x);
            return html`<li key=${it.id}><a class=${'bk-chip' + (it.x.status === 'cancelled' ? ' off' : '')} href=${hrefFor('class/' + it.id)} style=${{ '--c': colorOf(it.x.service_id) }}>
              <span class="bk-chip-time">${R.fmtTime(it.start)}</span><b>${sessionName(it.x)}</b><span class="bk-chip-sub">${it.x.status === 'cancelled' ? 'Cancelled' : `${c.booked}/${it.x.capacity} booked`}</span></a></li>`;
          }
          return html`<li key=${it.id}><a class=${'bk-chip appt st-' + it.b.status} href=${hrefFor('booking/' + it.id)} style=${{ '--c': colorOf(it.b.service_id) }}>
            <span class="bk-chip-time">${R.fmtTime(it.start)}</span><b>${it.b.customer_name}</b><span class="bk-chip-sub">${it.b.service_name}${it.b.staff_name ? ' · ' + it.b.staff_name : ''}</span></a></li>`;
        })}</ul>` : html`<p class="bk-week-none">${closed ? 'Closed' : '—'}</p>`}
      </section>`;
    })}</div>`;
}

// ── Bookings list ─────────────────────────────────────────────────────────
const LIST_TABS = [
  { id: 'upcoming', label: 'Upcoming', f: (b, t) => b.date >= t && ['confirmed', 'checked_in', 'pending'].includes(b.status) },
  { id: 'approve', label: 'To approve', f: (b, t) => b.status === 'pending' && b.date >= t },
  { id: 'waitlist', label: 'Waitlist', f: (b, t) => b.status === 'waitlist' && b.date >= t },
  { id: 'past', label: 'Past', f: (b, t) => b.date < t && b.status !== 'cancelled' && b.status !== 'waitlist' },
  { id: 'cancelled', label: 'Cancelled', f: (b) => b.status === 'cancelled' },
];
function Bookings({ query }) {
  const s = useS();
  const t = today();
  const tab = LIST_TABS.find((x) => x.id === query.tab) || LIST_TABS[0];
  const q = (query.q || '').toLowerCase().trim();
  const qd = q.replace(/\D/g, '');
  const rows = s.bookings.filter((b) => tab.f(b, t))
    .filter((b) => !q || [b.booking_no, b.customer_name, b.service_name, b.staff_name, b.email].join(' ').toLowerCase().includes(q) || (qd.length >= 4 && (phoneOf(b) || '').includes(qd)))
    .sort((a, b) => (tab.id === 'past' || tab.id === 'cancelled' ? -byWhen(a, b) : byWhen(a, b)));
  const set = (patch) => go('bookings', { ...query, ...patch }, { replace: true });
  const exportCsv = () => downloadCSV(`bookings-${tab.id}-${t}.csv`, rows, [
    { label: 'Booking', value: 'booking_no' }, { label: 'Date', value: 'date' }, { label: 'Start', value: 'start' }, { label: 'End', value: 'finish' },
    { label: 'What', value: 'service_name' }, { label: 'With', value: 'staff_name' }, { label: 'Customer', value: 'customer_name' },
    { label: 'Phone', value: (b) => (phoneOf(b) ? '+' + phoneOf(b) : '') }, { label: 'Email', value: 'email' }, { label: 'People', value: 'people' },
    { label: 'Status', value: (b) => R.BOOKING_STATUS[b.status]?.label }, { label: 'Paid', value: (b) => (b.paid ? R.payLabel(b.pay_method) : '') },
    { label: 'Price', value: 'price' }, { label: 'Booked by', value: 'created_by' }, { label: 'Notes', value: 'notes' },
  ]);
  return html`
    <${PageHead} title="Bookings" sub="Every booking — from your booking link, or added by the team.">
      <a class="btn btn-primary" href=${hrefFor('new')}><${Icon} name="plus" size=${16} />New booking</a>
      <button class="btn btn-ghost" onClick=${exportCsv} disabled=${!rows.length}><${Icon} name="download" size=${16} />Export</button>
    <//>
    <${Tabs} value=${tab.id} onChange=${(id) => set({ tab: id })} items=${LIST_TABS.map((x) => ({ id: x.id, label: x.label, count: s.bookings.filter((b) => x.f(b, t)).length }))} />
    <div class="filters">
      <label class="search"><${Icon} name="search" size=${16} />
        <input type="search" placeholder="Search name, phone, booking no., class…" value=${query.q || ''} onInput=${(e) => set({ q: e.target.value })} /></label>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table">
      <thead><tr><th>When</th><th>What</th><th>Customer</th><th class="num">People</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.slice(0, 300).map((b) => html`<tr key=${b.id} onClick=${() => go('booking/' + b.id)}>
        <td data-label="When"><b>${R.relDay(b.date, t)}</b><div class="muted small">${R.fmtTime(b.start)} · ${b.booking_no}</div></td>
        <td data-label="What"><${Swatch} id=${b.service_id} />${b.service_name}${b.staff_name && html`<div class="muted small">with ${b.staff_name}</div>`}</td>
        <td data-label="Customer">${b.customer_name}${b.source === 'online' && html`<div class="muted small">Booked online</div>`}</td>
        <td data-label="People" class="num">${b.people || 1}</td>
        <td data-label="Status"><span class="bk-pills"><${StatusPill} status=${b.status} small /><${PaidPill} b=${b} /></span></td>
        <td data-label="" class="row-action"><${QuickAction} b=${b} small /></td>
      </tr>`)}</tbody></table></div>
      ${rows.length > 300 && html`<p class="muted small">Showing the first 300 — search to narrow it down.</p>`}`
    : html`<${Empty} icon="calendar" title=${q ? 'No matches' : 'No bookings here'}>${tab.id === 'approve' ? 'Online bookings wait here when "Approve online bookings" is on in Setup.' : ''}<//>`}`;
}

// ── One booking ───────────────────────────────────────────────────────────
function MoveDialog({ b, onClose }) {
  const s = useS();
  const t = today();
  const service = svcOf(b.service_id);
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(b.date >= t ? b.date : t);
  const [staffId, setStaffId] = useState(b.staff_id || '');
  const [other, setOther] = useState(false);
  const [custom, setCustom] = useState(b.start);
  const move = async (m) => {
    setBusy(true);
    try {
      const r = await bkForce('bkBookingUpdate', { id: b.id, patch: { move: m } }, 'Move anyway');
      if (r) { toast(`Moved to ${R.relDay(r.data.date, t)}, ${R.fmtTime(r.data.start)}. WhatsApp them the new time.`); onClose(); }
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  if (b.kind === 'class') {
    const list = s.sessions.filter((x) => x.date >= t && x.status !== 'cancelled' && x.id !== b.session_id && (other || x.service_id === b.service_id)).sort(byWhen).slice(0, 40);
    return html`<${Modal} title="Move to another class" onClose=${onClose}>
      <label class="switch-row"><span class="switch"><input type="checkbox" checked=${other} onChange=${(e) => setOther(e.target.checked)} /><span></span></span><span>Show all classes, not only ${b.service_name}</span></label>
      ${list.length ? html`<ul class="bk-pick-list">${list.map((x) => {
        const left = R.spotsLeft(x, s.bookings);
        return html`<li key=${x.id}><button class="bk-pick" disabled=${busy} onClick=${() => move({ session_id: x.id })}>
          <span><b>${R.relDay(x.date, t)}, ${R.fmtTime(x.start)}</b><span class="muted small"> · ${sessionName(x)}${x.staff_id ? ' · ' + R.teamName(s.settings, x.staff_id) : ''}</span></span>
          <span class=${'bk-spots tone-' + (left >= (b.people || 1) ? 'good' : 'bad')}>${left ? `${left} left` : 'Full'}</span></button></li>`;
      })}</ul>` : html`<p class="muted">No other upcoming classes. Add them on the Timetable.</p>`}
    <//>`;
  }
  const team = (s.settings.team || []);
  const slots = service ? R.appointmentSlots({ service: { ...service, staff: staffId ? [staffId] : service.staff }, date, staffId: staffId || null,
    settings: { ...s.settings, team: team.map((m) => ({ ...m, days: [], active: true })) }, bookings: s.bookings, sessions: s.sessions, services: s.services, now: s.now, ignoreBookingId: b.id, staffView: true }) : [];
  return html`<${Modal} title="Change the time" onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Close</button>`}>
    <div class="form-grid">
      <label class="field"><span class="field-label">Date</span><input type="date" value=${date} onChange=${(e) => R.isDate(e.target.value) && setDate(e.target.value)} /></label>
      <label class="field"><span class="field-label">With</span><select value=${staffId} onChange=${(e) => setStaffId(e.target.value)}>
        ${!(service?.staff || []).length && html`<option value="">Nobody in particular</option>`}
        ${team.map((m) => html`<option value=${m.id}>${m.name}${(service?.staff || []).includes(m.id) ? '' : ' (doesn\'t usually do this)'}</option>`)}</select></label>
    </div>
    <p class="field-label">Free times on ${R.fmtLongDay(date)}</p>
    ${slots.length ? html`<div class="bk-slots">${slots.map((x) => html`<button key=${x.start} class=${'bk-slot' + (x.start === b.start && date === b.date ? ' on' : '')} disabled=${busy}
        onClick=${() => move({ date, start: x.start, staff_id: staffId || null })}>${R.fmtTime(x.start)}</button>`)}</div>`
      : html`<p class="muted">${R.hoursFor(date, s.settings) ? 'No free times on this day.' : 'You\'re closed on this day.'}</p>`}
    <div class="inline-form bk-custom-time"><span class="muted small">Or another time:</span>
      <input type="time" value=${custom} onInput=${(e) => setCustom(e.target.value)} />
      <button class="btn btn-sm" disabled=${busy || R.toMin(custom) == null} onClick=${() => move({ date, start: custom, staff_id: staffId || null })}>Move</button></div>
  <//>`;
}

function Payment({ b }) {
  const t = today();
  const total = (Number(b.price) || 0) * (Number(b.people) || 1);
  const passes = passesOf(b.customer_id).filter((p) => p.id === b.pass_id || R.passProblem(p, b, t) === null);
  const [busy, setBusy] = useState(false);
  const pay = async (patch, msg) => {
    setBusy(true);
    try { await bk('bkBookingUpdate', { id: b.id, patch }); toast(msg); } catch (e) { toastError(e); }
    setBusy(false);
  };
  const pass = b.pass_id && getS().passes.find((p) => p.id === b.pass_id);
  if (b.status === 'cancelled' || b.status === 'waitlist') return null;
  return html`<section class="card">
    <header class="card-head"><h2>Payment</h2><span class="bk-total">${total ? money(total) : 'Free'}${b.people > 1 && b.price ? html`<span class="muted small"> · ${b.people} × ${money(b.price)}</span>` : ''}</span></header>
    ${b.paid ? html`<div class="bk-paid"><${Icon} name="check" size=${18} /><span><b>Paid</b> · ${R.payLabel(b.pay_method)}${pass ? ` — ${pass.name} (${R.passLeft(pass) === Infinity ? 'unlimited' : R.passLeft(pass) + ' left'})` : ''}</span>
        <button class="btn btn-sm btn-ghost" disabled=${busy} onClick=${() => pay({ paid: false }, 'Marked unpaid.')}>Mark unpaid</button></div>`
      : html`<p class="muted small">How did they pay?</p>
        <div class="choice-row">${R.PAY_METHODS.filter((m) => m.id !== 'pass').map((m) => html`<button key=${m.id} class="choice" disabled=${busy}
          onClick=${() => pay({ paid: true, pay_method: m.id }, `Paid · ${m.label}`)}>${m.label}</button>`)}</div>
        ${passes.length > 0 && html`<p class="muted small bk-pay-pass">Or use a pass:</p><div class="choice-row">${passes.map((p) => html`<button key=${p.id} class="choice bk-pass-choice" disabled=${busy}
          onClick=${() => pay({ paid: true, pay_method: 'pass', pass_id: p.id }, `${b.people || 1} credit${(b.people || 1) === 1 ? '' : 's'} used from ${p.name}`)}>
          <${Icon} name="tag" size=${14} />${p.name} · ${R.passLeft(p) === Infinity ? 'unlimited' : R.passLeft(p) + ' left'}</button>`)}</div>`}`}
  </section>`;
}

const HISTORY_TEXT = (h, s) => {
  if (h.event === 'created') return `Booked${h.by === 'Customer' ? ' online' : ' by ' + h.by}${h.status && h.status !== 'confirmed' ? ` (${R.BOOKING_STATUS[h.status]?.label.toLowerCase()})` : ''}`;
  if (h.event === 'status') return `${R.BOOKING_STATUS[h.status]?.label || h.status}${h.by ? ' · ' + h.by : ''}`;
  if (h.event === 'promoted') return 'Moved up from the waitlist (a spot opened)';
  if (h.event === 'paid') return h.paid ? `Paid · ${R.payLabel(h.method)} · ${h.by}` : `Marked unpaid · ${h.by}`;
  if (h.event === 'moved') { const [d, t] = String(h.to).split(' '); return `Moved to ${R.fmtDay(d)}, ${R.fmtTime(t)} · ${h.by}`; }
  if (h.event === 'people') return `People: ${h.from} → ${h.to} · ${h.by}`;
  if (h.event === 'whatsapp') return `WhatsApp: ${R.MESSAGE_KINDS[h.kind]?.label.toLowerCase() || h.kind} · ${h.by}`;
  return h.event;
};

function BookingPage({ id }) {
  const s = useS();
  const b = s.bookings.find((x) => x.id === id);
  const [notes, setNotes] = useState(b?.internal_notes || '');
  const [moving, setMoving] = useState(false);
  useEffect(() => setNotes(b?.internal_notes || ''), [b?.id]);
  if (!b) return html`<${Empty} icon="calendar" title="Booking not found">It may have been deleted, or it's older than 4 months. <a class="link" href=${hrefFor('bookings')}>All bookings</a><//>`;
  const t = today();
  const c = customerOf(b.customer_id);
  const phone = phoneOf(b);
  const x = b.session_id && sessionOf(b.session_id);
  const service = svcOf(b.service_id);
  const past = b.date < t;
  const saveNotes = async () => { if ((notes || '') !== (b.internal_notes || '')) { try { await bk('bkBookingUpdate', { id: b.id, patch: { internal_notes: notes } }); toast('Notes saved.'); } catch (e) { toastError(e); } } };
  const people = async (n) => { try { await bkForce('bkBookingUpdate', { id: b.id, patch: { people: n } }, 'Change anyway'); } catch (e) { toastError(e); } };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete ${b.booking_no}?`, message: 'It disappears from every list and report. To keep a record, cancel it instead.', confirmLabel: 'Delete', danger: true }))) return;
    try { await bk('bkBookingDelete', { id: b.id }); toast('Booking deleted.'); go('bookings'); } catch (e) { toastError(e); }
  };
  const act = (label, status, tone = '', icon = 'check') => html`<button class=${'btn ' + tone} onClick=${() => setStatus(b, status, { confirmFirst: status === 'cancelled' })}><${Icon} name=${icon} size=${16} />${label}</button>`;
  return html`
    <${PageHead} title=${b.customer_name} sub=${`${b.booking_no} · booked ${b.source === 'online' ? 'online' : 'by ' + (b.created_by || 'the team')} ${timeAgo(b.created_at)}`}
        back=${x ? { href: hrefFor('class/' + x.id), label: sessionName(x) + ', ' + R.relDay(x.date, t) } : { href: hrefFor('', b.date !== t ? { date: b.date } : {}), label: R.relDay(b.date, t) }}>
      <button class="btn btn-ghost-danger" onClick=${remove}><${Icon} name="trash" size=${16} />Delete</button>
    <//>
    <section class="card bk-status-card">
      <div class="bk-status-now"><${StatusPill} status=${b.status} />${R.BOOKING_STATUS[b.status].long !== R.BOOKING_STATUS[b.status].label && html`<span class="muted small">${R.BOOKING_STATUS[b.status].long}</span>`}</div>
      <div class="page-actions">
        ${b.status === 'pending' && html`${act('Approve', 'confirmed', 'btn-primary')}${act('Decline', 'cancelled', 'btn-ghost-danger', 'x')}`}
        ${b.status === 'confirmed' && html`${act('Check in', 'checked_in', 'btn-good')}${act('No-show', 'no_show', '', 'x')}${act('Cancel booking', 'cancelled', 'btn-ghost-danger', 'x')}`}
        ${b.status === 'waitlist' && html`${act('Move into the class', 'confirmed', 'btn-primary', 'plus')}${act('Remove from waitlist', 'cancelled', 'btn-ghost-danger', 'x')}`}
        ${b.status === 'checked_in' && act('Undo check-in', 'confirmed', '', 'refresh')}
        ${['no_show', 'cancelled'].includes(b.status) && act(b.status === 'no_show' ? 'They came after all' : 'Restore booking', b.status === 'no_show' ? 'checked_in' : 'confirmed', '', 'refresh')}
      </div>
    </section>
    <div class="bk-detail">
      <div class="bk-detail-main">
        <section class="card">
          <header class="card-head"><h2><${Swatch} id=${b.service_id} />${b.service_name}</h2>
            ${!past && !['cancelled', 'checked_in', 'no_show'].includes(b.status) && html`<button class="btn btn-sm" onClick=${() => setMoving(true)}><${Icon} name="calendar" size=${14} />${b.kind === 'class' ? 'Move to another class' : 'Change time'}</button>`}</header>
          <dl class="facts bk-facts">
            <dt>When</dt><dd><b>${R.fmtLongDay(b.date)}</b>, ${R.fmtTime(b.start)} – ${R.fmtTime(b.finish)}${b.date === t ? html` <span class="pill pill-info pill-sm">Today</span>` : ''}</dd>
            ${b.staff_name && html`<dt>With</dt><dd>${b.staff_name}</dd>`}
            ${b.location && html`<dt>Where</dt><dd>${b.location}</dd>`}
            <dt>People</dt><dd>${(service?.max_people || 1) > 1 || b.people > 1 ? html`<span class="bk-stepper small">
              <button class="icon-btn" disabled=${b.people <= 1} onClick=${() => people(b.people - 1)} aria-label="Fewer">−</button><b>${b.people || 1}</b>
              <button class="icon-btn" onClick=${() => people((b.people || 1) + 1)} aria-label="More">+</button></span>` : b.people || 1}</dd>
            ${b.notes && html`<dt>Their note</dt><dd class="bk-note">${b.notes}</dd>`}
          </dl>
        </section>
        <${Payment} b=${b} />
        <section class="card">
          <header class="card-head"><h2>Team notes</h2><span class="muted small">Only the team sees these</span></header>
          <textarea rows="3" value=${notes} placeholder="e.g. Prefers the front row · paid deposit by transfer" onInput=${(e) => setNotes(e.target.value)} onBlur=${saveNotes}></textarea>
        </section>
      </div>
      <aside class="bk-detail-side">
        <section class="card">
          <header class="card-head"><h2>Customer</h2>${c && html`<a class="link small" href=${hrefFor('customer/' + c.id)}>Customer page →</a>`}</header>
          <p class="bk-cust-name"><b>${c?.name || b.customer_name}</b></p>
          <p class="muted">${phone ? R.fmtPhone(phone) : 'No phone number'}${(c?.email || b.email) ? html`<br />${c?.email || b.email}` : ''}</p>
          ${c && (() => {
            const mine = s.bookings.filter((y) => y.customer_id === c.id);
            const active = passesOf(c.id).filter((p) => R.passActive(p, t));
            return html`<p class="muted small">${mine.filter((y) => y.status === 'checked_in').length} visits · ${mine.filter((y) => y.status === 'no_show').length} no-shows
              ${active.length ? html`<br /><${Icon} name="tag" size=${12} /> ${active.map((p) => `${p.name} (${R.passLeft(p) === Infinity ? 'unlimited' : R.passLeft(p) + ' left'})`).join(', ')}` : ''}</p>`;
          })()}
          <div class="bk-wa-stack">
            ${b.status === 'confirmed' && html`<${WaButton} b=${b} kind="confirmed" soft=${false} />`}
            ${['confirmed', 'pending'].includes(b.status) && !past && html`<${WaButton} b=${b} kind="reminder" />`}
            ${(b.history || []).some((h) => h.event === 'promoted') && b.status === 'confirmed' && html`<${WaButton} b=${b} kind="spot" />`}
            ${b.status === 'cancelled' && html`<${WaButton} b=${b} kind="cancelled" />`}
            ${phone && html`<a class="btn btn-ghost btn-sm" href=${R.waLink(phone, '')} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${14} />Open chat</a>`}
          </div>
          ${manageLink(b) && html`<button class="link small bk-copy" onClick=${async () => { await copyText(manageLink(b)); toast('Their booking link is copied.'); }}>Copy their booking link</button>`}
        </section>
        <section class="card">
          <header class="card-head"><h2>History</h2></header>
          <ul class="timeline">${[...(b.history || [])].reverse().map((h, i) => html`<li key=${i} class=${h.event === 'whatsapp' ? 'wa' : h.status ? 'tone-' + (R.BOOKING_STATUS[h.status]?.tone || 'neutral') : ''}>
            <span class="small">${HISTORY_TEXT(h, s)}</span><span class="muted small">${new Date(h.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></li>`)}</ul>
        </section>
      </aside>
    </div>
    ${moving && html`<${MoveDialog} b=${b} onClose=${() => setMoving(false)} />`}`;
}

// ── New booking (walk-ins, phone, WhatsApp, Instagram DMs…) ────────────────
function CustomerPicker({ value, onChange }) {
  const s = useS();
  const [q, setQ] = useState('');
  const picked = value.id && customerOf(value.id);
  if (picked) {
    return html`<div class="bk-cust-picked"><span><b>${picked.name}</b><span class="muted small"> · ${picked.phone ? R.fmtPhone(picked.phone) : 'no phone'}</span></span>
      <button type="button" class="btn btn-sm btn-ghost" onClick=${() => onChange({ name: '', phone: '', email: '' })}>Change</button></div>`;
  }
  const qq = q.toLowerCase().trim(), qd = q.replace(/\D/g, '');
  const matches = qq.length >= 2 ? s.customers.filter((c) => (c.name || '').toLowerCase().includes(qq) || (qd.length >= 3 && (c.phone || '').includes(qd.replace(/^0/, '')))).slice(0, 6) : [];
  return html`<div class="bk-cust-pick">
    <label class="search"><${Icon} name="search" size=${16} /><input type="search" placeholder="Find a customer by name or phone…" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    ${matches.length > 0 && html`<ul class="bk-pick-list">${matches.map((c) => html`<li key=${c.id}><button type="button" class="bk-pick" onClick=${() => onChange({ id: c.id })}>
      <span><b>${c.name}</b><span class="muted small"> · ${c.phone ? R.fmtPhone(c.phone) : 'no phone'}</span></span><${Icon} name="plus" size=${16} /></button></li>`)}</ul>`}
    <p class="muted small">${matches.length ? 'Or a new customer:' : 'New customer:'}</p>
    <div class="form-grid">
      <label class="field"><span class="field-label">Name</span><input value=${value.name || ''} onInput=${(e) => onChange({ ...value, name: e.target.value })} /></label>
      <label class="field"><span class="field-label">WhatsApp number</span><input type="tel" placeholder="012-345 6789" value=${value.phone || ''} onInput=${(e) => onChange({ ...value, phone: e.target.value })} /></label>
    </div>
  </div>`;
}

function NewBooking({ query }) {
  const s = useS();
  const t = today();
  const preset = query.session ? sessionOf(query.session) : null;
  const [cust, setCust] = useState(query.customer ? { id: query.customer } : { name: '', phone: '' });
  const [serviceId, setServiceId] = useState(preset?.service_id || query.service || '');
  const [sessionId, setSessionId] = useState(preset?.id || '');
  const [date, setDate] = useState(R.isDate(query.date) && query.date >= t ? query.date : t);
  const [staffId, setStaffId] = useState('');
  const [start, setStart] = useState('');
  const [people, setPeople] = useState(1);
  const [notes, setNotes] = useState('');
  const [pay, setPay] = useState('');
  const [busy, setBusy] = useState(false);
  const service = svcOf(serviceId);
  const team = s.settings.team || [];
  const classes = s.services.filter((x) => x.kind === 'class'), appts = s.services.filter((x) => x.kind === 'appointment');
  const sessions = service?.kind === 'class' ? s.sessions.filter((x) => x.service_id === service.id && x.status !== 'cancelled' && x.date >= R.addDays(t, -1)).sort(byWhen).slice(0, 30) : [];
  const slots = service?.kind === 'appointment' ? R.appointmentSlots({ service: { ...service, staff: staffId ? [staffId] : service.staff }, date, staffId: staffId || null,
    settings: { ...s.settings, team: team.map((m) => ({ ...m, days: [], active: true })) }, bookings: s.bookings, sessions: s.sessions, services: s.services, now: s.now, staffView: true }) : [];
  const passes = cust.id ? passesOf(cust.id).filter((p) => R.passProblem(p, { kind: service?.kind, people, date }, t) === null) : [];
  const save = async (e) => {
    e.preventDefault();
    if (!cust.id && !String(cust.name || '').trim()) return toast("Type the customer's name, or find them.", 'error');
    if (!service) return toast('Pick a class or service.', 'error');
    if (service.kind === 'class' && !sessionId) return toast('Pick which class.', 'error');
    if (service.kind === 'appointment' && R.toMin(start) == null) return toast('Pick a time.', 'error');
    setBusy(true);
    try {
      const [method, passId] = pay.startsWith('pass:') ? ['pass', pay.slice(5)] : [pay, null];
      const r = await bkForce('bkBookingAdd', { booking: { customer_id: cust.id, name: cust.name, phone: cust.phone, service_id: service.id, session_id: sessionId || undefined,
        date, start, staff_id: staffId || null, people, notes, paid: !!pay, pay_method: method || undefined, pass_id: passId || undefined } });
      if (r) { toast(`Booked: ${r.data.customer_name} — ${r.data.booking_no}`); go('booking/' + r.data.id, {}, { replace: true }); }
    } catch (err) { toastError(err); }
    setBusy(false);
  };
  return html`
    <${PageHead} title="New booking" sub="For walk-ins, calls and WhatsApp messages. Customers can also book themselves with your booking link." back=${{ href: hrefFor(''), label: 'Today' }} />
    <form class="bk-new" onSubmit=${save} novalidate>
      <section class="card"><header class="card-head"><h2>1 · Who</h2></header><${CustomerPicker} value=${cust} onChange=${setCust} /></section>
      <section class="card"><header class="card-head"><h2>2 · What</h2></header>
        ${!s.services.length ? html`<p class="muted">Add your classes and services first (Setup).</p>` : html`
        <select value=${serviceId} onChange=${(e) => { setServiceId(e.target.value); setSessionId(''); setStart(''); setStaffId(''); setPeople(1); }} aria-label="Class or service">
          <option value="">Pick a class or service…</option>
          ${classes.length > 0 && html`<optgroup label="Classes">${classes.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</optgroup>`}
          ${appts.length > 0 && html`<optgroup label="Appointments">${appts.map((x) => html`<option value=${x.id}>${x.name} (${R.fmtDuration(x.duration_min)})</option>`)}</optgroup>`}
        </select>`}
        ${service?.kind === 'class' && (sessions.length ? html`<ul class="bk-pick-list bk-pick-radio">${sessions.map((x) => {
          const left = R.spotsLeft(x, s.bookings);
          return html`<li key=${x.id}><button type="button" class=${'bk-pick' + (sessionId === x.id ? ' on' : '')} onClick=${() => setSessionId(x.id)} aria-pressed=${sessionId === x.id}>
            <span><b>${R.relDay(x.date, t)}, ${R.fmtTime(x.start)}</b><span class="muted small">${x.staff_id ? ' · ' + R.teamName(s.settings, x.staff_id) : ''}</span></span>
            <span class=${'bk-spots tone-' + (left ? 'good' : 'bad')}>${left ? `${left} left` : 'Full'}</span></button></li>`;
        })}</ul>` : html`<p class="muted">No upcoming ${service.name} classes. <a class="link" href=${hrefFor('timetable', { add: 1 })}>Add them to the timetable</a>.</p>`)}
        ${service?.kind === 'appointment' && html`<div class="form-grid bk-new-grid">
            <label class="field"><span class="field-label">Date</span><input type="date" value=${date} onChange=${(e) => { if (R.isDate(e.target.value)) { setDate(e.target.value); setStart(''); } }} /></label>
            <label class="field"><span class="field-label">With</span><select value=${staffId} onChange=${(e) => { setStaffId(e.target.value); setStart(''); }}>
              <option value="">${(service.staff || []).length ? 'Anyone free' : 'Nobody in particular'}</option>
              ${team.filter((m) => (service.staff || []).includes(m.id)).map((m) => html`<option value=${m.id}>${m.name}</option>`)}</select></label>
          </div>
          ${slots.length ? html`<div class="bk-slots">${slots.map((x) => html`<button type="button" key=${x.start} class=${'bk-slot' + (start === x.start ? ' on' : '')} onClick=${() => setStart(x.start)}>${R.fmtTime(x.start)}</button>`)}</div>`
            : html`<p class="muted">${R.hoursFor(date, s.settings) ? 'No free times on this day.' : 'You\'re closed on this day.'}</p>`}
          <div class="inline-form bk-custom-time"><span class="muted small">Or type a time:</span><input type="time" value=${start} onInput=${(e) => setStart(e.target.value)} /></div>`}
      </section>
      ${service && html`<section class="card"><header class="card-head"><h2>3 · Details</h2></header>
        <div class="form-grid">
          ${(service.max_people || 1) > 1 && html`<div class="field"><span class="field-label">People</span><span class="bk-stepper">
            <button type="button" class="icon-btn" disabled=${people <= 1} onClick=${() => setPeople(people - 1)}>−</button><b>${people}</b>
            <button type="button" class="icon-btn" disabled=${people >= service.max_people} onClick=${() => setPeople(people + 1)}>+</button></span></div>`}
          <label class="field"><span class="field-label">Paid?</span><select value=${pay} onChange=${(e) => setPay(e.target.value)}>
            <option value="">Not yet</option>${R.PAY_METHODS.filter((m) => m.id !== 'pass').map((m) => html`<option value=${m.id}>Paid · ${m.label}</option>`)}
            ${passes.map((p) => html`<option value=${'pass:' + p.id}>Use ${p.name} (${R.passLeft(p) === Infinity ? 'unlimited' : R.passLeft(p) + ' left'})</option>`)}</select></label>
          <label class="field field-wide"><span class="field-label">Note</span><input value=${notes} placeholder="e.g. First time, knee injury" onInput=${(e) => setNotes(e.target.value)} /></label>
        </div>
        <div class="page-actions"><button class="btn btn-primary btn-lg" disabled=${busy}><${Icon} name="check" size=${18} />${busy ? 'Saving…' : 'Add booking'}</button>
          <a class="btn btn-ghost" href=${hrefFor('')}>Cancel</a></div>
      </section>`}
    </form>`;
}

// ── Sign-in, menu and pages ────────────────────────────────────────────────
function Brand() {
  const words = (CONFIG.BRAND_NAME || 'GIG').trim().split(/\s+/);
  const initials = /^[A-Z0-9]{2,3}$/.test(words[0]) ? words[0] : words.map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return html`<span class="brand">${CONFIG.LOGO_URL ? html`<img src=${CONFIG.LOGO_URL} alt="" />` : html`<span class="brand-mark">${initials}</span>`}<span class="brand-name">${TITLE}</span></span>`;
}

function SignIn({ message }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await B.auth.signInWithPasscode(name.trim(), code); location.replace(location.pathname + '#/'); location.reload(); }
    catch (err) { toastError(err); setBusy(false); setCode(''); }
  };
  return html`<div class="auth-page"><div class="auth-card card"><${Brand} />
    <h1>Welcome</h1>
    <p class="muted">${message || 'Sign in with your name and passcode.'}</p>
    ${B.auth?.signInWithPasscode && html`<form class="team-signin" onSubmit=${submit}>
      <label class="field"><span class="field-label">Your name</span><input autocomplete="username" value=${name} onInput=${(e) => setName(e.target.value)} /></label>
      <${PasscodeInput} label="Passcode" value=${code} onInput=${setCode} autocomplete="current-password" />
      <button class="btn btn-primary btn-block" disabled=${busy || !name.trim() || code.length !== 6}>${busy ? 'One moment…' : 'Sign in'}</button>
      ${B.auth.requestPasscodeReset && html`<a class="link small center" href="../reset.html">Forgot your passcode?</a>`}
    </form>`}
    <p class="muted small">New to the team? Ask the owner for the join link.</p>
    <a class="btn btn-ghost btn-block" href="../index.html">Owner sign-in (Creative Hub)</a>
    <a class="btn btn-ghost btn-block" href=${pageUrl('index.html') + '?demo'}>Try the demo with sample bookings</a>
  </div></div>`;
}

function AlertToggle() {
  const [on, setOn] = useState(alertsOn());
  useEffect(() => { const f = () => setOn(alertsOn()); addEventListener('gig-bk-alerts', f); return () => removeEventListener('gig-bk-alerts', f); }, []);
  const toggle = async () => {
    if (on) { await turnOffAlerts(); toast('Booking alerts off on this device.'); } else await turnOnAlerts();
    setOn(!on); dispatchEvent(new Event('gig-bk-alerts'));
  };
  return html`<button class=${'nav-item alert-toggle' + (on ? ' on' : '')} onClick=${toggle} aria-pressed=${on}
      data-tip="A notification on this device for every new online booking"><${Icon} name="bell" /><span>Booking alerts</span><span class=${'mini-switch' + (on ? ' on' : '')}></span></button>`;
}

function AlertBanner() {
  const [choice, setChoice] = useState(alertChoice());
  useEffect(() => { const f = () => setChoice(alertChoice()); addEventListener('gig-bk-alerts', f); return () => removeEventListener('gig-bk-alerts', f); }, []);
  if (choice || DEMO) return null;
  const later = () => { try { localStorage.setItem(ALERT_KEY, 'off'); } catch {} setChoice('off'); dispatchEvent(new Event('gig-bk-alerts')); };
  const yes = async () => { await turnOnAlerts(); setChoice('on'); dispatchEvent(new Event('gig-bk-alerts')); };
  return html`<div class="alert-banner no-print">
    <span class="alert-banner-icon"><${Icon} name="bell" size=${20} /></span>
    <div><b>Get a notification for every new online booking?</b>
      <div class="small muted">${isIPhone() && !isInstalledApp() ? 'For alerts with the app closed, add it to your Home Screen first (Share → Add to Home Screen).' : 'Your phone or browser will ask you to allow notifications.'}</div></div>
    <div class="alert-banner-actions"><button class="btn btn-primary btn-sm" onClick=${yes}><${Icon} name="bell" size=${14} />Turn on alerts</button>
      <button class="btn btn-ghost btn-sm" onClick=${later}>Not now</button></div>
  </div>`;
}

function useRoute() {
  const [r, setR] = useState(parseHash);
  useEffect(() => { const on = () => setR(parseHash()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return r;
}

function Shell() {
  const route = useRoute();
  const s = useS();
  const [menuOpen, setMenuOpen] = useState(false);
  const [p0 = '', p1] = route.parts;
  useEffect(() => { setMenuOpen(false); window.scrollTo(0, 0); }, [route.parts.join('/')]);
  const owner = isOwner();
  const t = today();
  const pending = s.bookings.filter((b) => b.status === 'pending' && b.date >= t).length;
  useEffect(() => { document.title = pending ? `(${pending}) ${TITLE}` : TITLE; }, [pending]);
  let page;
  if (p0 === 'calendar') page = html`<${Calendar} query=${route.query} />`;
  else if (p0 === 'bookings') page = html`<${Bookings} query=${route.query} />`;
  else if (p0 === 'booking' && p1) page = html`<${BookingPage} key=${p1} id=${p1} />`;
  else if (p0 === 'new') page = html`<${NewBooking} key=${JSON.stringify(route.query)} query=${route.query} />`;
  else if (p0 === 'timetable') page = html`<${Timetable} query=${route.query} />`;
  else if (p0 === 'class' && p1) page = html`<${ClassPage} key=${p1} id=${p1} />`;
  else if (p0 === 'customers') page = html`<${Customers} query=${route.query} />`;
  else if (p0 === 'customer' && p1) page = html`<${CustomerPage} key=${p1} id=${p1} />`;
  else if (p0 === 'reports') page = html`<${Reports} query=${route.query} />`;
  else if (p0 === 'setup') page = owner ? html`<${Setup} tab=${p1} />` : html`<${Empty} icon="key" title="Owners only">Ask an owner to change the setup.<//>`;
  else page = html`<${Today} query=${route.query} />`;
  const item = (href, icon, label, active, badge) => html`<a href=${href} class=${'nav-item' + (active ? ' active' : '')} aria-current=${active ? 'page' : undefined}>
    <${Icon} name=${icon} /><span>${label}</span>${badge > 0 && html`<span class="nav-badge">${badge}</span>`}</a>`;
  const signOut = async () => { await stopPush(); await B.auth?.signOut(); location.replace(location.pathname + '#/'); location.reload(); };
  return html`<div class=${'shell' + (menuOpen ? ' menu-open' : '')}>
    <header class="topbar no-print"><button class="icon-btn" aria-label="Menu" onClick=${() => setMenuOpen(!menuOpen)}><${Icon} name="menu" /></button><${Brand} /></header>
    <aside class="sidebar no-print">
      <a href=${hrefFor('')} class="sidebar-brand"><${Brand} /></a>
      <nav>
        ${item(hrefFor(''), 'grid', 'Today', !p0, pending)}
        ${item(hrefFor('calendar'), 'calendar', 'Calendar', p0 === 'calendar')}
        ${item(hrefFor('bookings'), 'list', 'Bookings', p0 === 'bookings' || p0 === 'booking' || p0 === 'new')}
        ${item(hrefFor('timetable'), 'clock', 'Timetable', p0 === 'timetable' || p0 === 'class')}
        ${item(hrefFor('customers'), 'users', 'Customers', p0 === 'customers' || p0 === 'customer')}
        ${item(hrefFor('reports'), 'star', 'Reports', p0 === 'reports')}
        ${owner && html`<div class="nav-divider"></div><span class="nav-label">Setup</span>
          ${SETUP_TABS.map((x) => html`<a key=${x.id} href=${hrefFor('setup/' + x.id)} class=${'nav-item nav-sub-flat' + (p0 === 'setup' && (p1 || 'services') === x.id ? ' active' : '')}>
            <${Icon} name=${x.icon} /><span>${x.label}</span></a>`)}`}
      </nav>
      <div class="sidebar-foot">
        ${bookLink() && html`<a class="nav-item" href=${bookLink()} target="_blank" rel="noopener"><${Icon} name="external" /><span>Your booking page</span></a>`}
        <${InstallButton} appName=${TITLE} />
        ${!DEMO && html`<${AlertToggle} />`}
        ${s.me?.hub && !DEMO && html`<a class="nav-item" href="../index.html"><${Icon} name="back" /><span>Back to Creative Hub</span></a>`}
        <div class="user-chip"><span class="avatar">${(s.me?.name || 'A').trim().charAt(0).toUpperCase()}</span>
          <span class="user-email">${s.me?.name || 'Team'} · ${owner ? 'Owner' : 'Team'}</span>
          ${B.auth && !DEMO && html`<button class="icon-btn" data-tip="Sign out" aria-label="Sign out" onClick=${signOut}><${Icon} name="logout" size=${16} /></button>`}
        </div>
      </div>
    </aside>
    <div class="scrim" onClick=${() => setMenuOpen(false)}></div>
    <main class="main">
      ${DEMO && html`<div class="demo-banner no-print"><${Icon} name="alert" size=${16} /><span><b>Demo</b> — a sample studio, saved only in this browser. Nothing here reaches your real bookings. ${' '}
        <a class="link" href=${pageUrl('book.html', 'demo')} target="_blank" rel="noopener">Open the demo booking page</a></span>
        <button class="btn btn-sm btn-ghost" onClick=${() => { B.booking.reset?.(); location.reload(); }}>Start over</button></div>`}
      <${AlertBanner} />
      ${page}
    </main>
  </div>`;
}

function App() {
  const [phase, setPhase] = useState({ id: 'loading' });
  useEffect(() => {
    if (!B.booking) return setPhase({ id: 'unsupported' });
    (async () => {
      try {
        const me = DEMO ? { role: 'owner', name: 'Demo owner', hub: false } : await B.booking.call('bkMe');
        setS({ me });
        await loadAll();
        setPhase({ id: 'ready' });
        if (alertsOn()) syncPush(true);
      } catch (e) {
        setPhase({ id: 'signin', message: e.code === 'AUTH' ? null : e.message });
      }
    })();
    const timer = setInterval(() => { if (getS().loaded && !document.hidden) refresh().catch(() => {}); }, 30000);
    const onShow = () => { if (getS().loaded && !document.hidden) refresh().catch(() => {}); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, []);
  let body;
  if (phase.id === 'loading') body = html`<div class="loading"><div class="spinner"></div></div>`;
  else if (phase.id === 'unsupported') body = html`<div class="auth-page"><div class="auth-card card"><${Brand} /><h1>Not available</h1>
    <p class="muted">The Booking Hub works with the Cloudflare setup. <a class="link" href=${pageUrl('index.html') + '?demo'}>Try the demo</a>.</p></div></div>`;
  else if (phase.id === 'signin') body = html`<${SignIn} message=${phase.message} />`;
  else body = html`<${Shell} />`;
  return html`${body}<${DialogHost} /><${InstallHelpHost} /><${ToastHost} /><${TooltipHost} />`;
}

render(html`<${App} />`, document.getElementById('app'));
