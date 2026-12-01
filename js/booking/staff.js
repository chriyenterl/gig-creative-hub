// Booking Hub staff app: the shared data, helpers and small pieces every screen uses.
import { html, useState, useEffect } from '../lib.js';
import { Icon, toast, toastError, confirmDialog } from '../ui.js';
import * as R from './rules.js';
import { bookingBackend, pageUrl, photoSrc } from './backend.js';

export const B = await bookingBackend();
export const photo = (p) => photoSrc(B.booking, p);

// ── The data, kept in step with every change the server reports ────────────
let S = { loaded: false, me: null, now: null, since: null, settings: null, services: [], sessions: [], bookings: [], customers: [], passes: [] };
const subs = new Set();
export const getS = () => S;
export const setS = (patch) => { S = { ...S, ...patch }; subs.forEach((f) => f(S)); };
export function useS() {
  const [s, set] = useState(S);
  useEffect(() => { subs.add(set); set(S); return () => subs.delete(set); }, []);
  return s;
}

function merge(changes = {}, removed = {}) {
  const patch = {};
  for (const [k, rows] of Object.entries(changes || {})) {
    if (!Array.isArray(S[k])) continue;
    const map = new Map(S[k].map((x) => [x.id, x]));
    rows.forEach((r) => map.set(r.id, r));
    patch[k] = [...map.values()];
  }
  for (const [k, ids] of Object.entries(removed || {})) {
    if (Array.isArray(S[k])) patch[k] = (patch[k] || S[k]).filter((x) => !ids.includes(x.id));
  }
  if (Object.keys(patch).length) setS(patch);
}

// Calls the server (or the demo) and folds what changed into the screens. Resolves to { data, events }.
export async function bk(action, args = {}) {
  const r = await B.booking.call(action, args);
  merge(r.changes, r.removed);
  const promoted = (r.events || []).filter((e) => e.type === 'promoted').map((e) => S.bookings.find((b) => b.id === (e.id || e.booking?.id))).filter(Boolean);
  if (promoted.length) {
    toast(promoted.length === 1 ? `${promoted[0].customer_name} moved up from the waitlist — WhatsApp them to let them know.` : `${promoted.length} people moved up from the waitlist — WhatsApp them to let them know.`);
  }
  return r;
}

// Tries a change; if the class is full or the time taken, asks whether to go ahead anyway.
export async function bkForce(action, args, what = 'Book anyway') {
  try { return await bk(action, args); }
  catch (e) {
    if (!['FULL', 'TAKEN'].includes(e.code)) throw e;
    if (!(await confirmDialog({ title: e.code === 'FULL' ? 'The class is full' : 'That time is taken', message: `${e.message} Do it anyway?`, confirmLabel: what }))) return null;
    return bk(action, { ...args, force: true });
  }
}

export async function loadAll() {
  const r = await B.booking.call('bkLoad');
  setS({ loaded: true, ...r.data });
  return r.data;
}

// ── Look-ups ───────────────────────────────────────────────────────────────
export const today = () => S.now?.date || R.localNow(S.settings?.tz).date;
export const svcOf = (id) => S.services.find((x) => x.id === id) || null;
export const sessionOf = (id) => S.sessions.find((x) => x.id === id) || null;
export const customerOf = (id) => S.customers.find((x) => x.id === id) || null;
export const passesOf = (customerId) => S.passes.filter((p) => p.customer_id === customerId);
export const phoneOf = (b) => customerOf(b.customer_id)?.phone || b.phone || null;
export const isOwner = () => S.me?.role === 'owner';
export const bookLink = () => (S.settings?.bookKey ? pageUrl('book.html', S.settings.bookKey) : '');
export const manageLink = (b) => (b.manage_key ? pageUrl('book.html', 'm=' + b.manage_key) : '');
export const money = (n) => R.fmtPrice(n, S.settings?.currency || 'RM');
export const byWhen = (a, b) => (a.date + a.start < b.date + b.start ? -1 : a.date + a.start > b.date + b.start ? 1 : 0);
export const sessionName = (x) => svcOf(x.service_id)?.name || 'Class';
export const colorOf = (serviceId) => svcOf(serviceId)?.color || 'var(--accent)';
export const whenText = (b) => `${R.relDay(b.date, today())}, ${R.fmtTime(b.start)}`;
export const waText = (kind, b) => R.fillMessage(S.settings?.messages?.[kind] || R.DEFAULT_MESSAGES[kind], { ...b, customer_name: customerOf(b.customer_id)?.name || b.customer_name },
  { business: S.settings?.businessName || '', link: manageLink(b) });

// ── Small pieces ───────────────────────────────────────────────────────────
export function StatusPill({ status, small }) {
  const s = R.BOOKING_STATUS[status] || R.BOOKING_STATUS.confirmed;
  return html`<span class=${'pill pill-' + s.tone + (small ? ' pill-sm' : '')}>${s.label}</span>`;
}
export function PaidPill({ b }) {
  if (b.status === 'cancelled' || b.status === 'waitlist') return null;
  if (b.paid) return html`<span class="pill pill-good pill-sm" data-tip=${'Paid · ' + R.payLabel(b.pay_method)}>${b.pay_method === 'pass' ? 'Pass' : 'Paid'}</span>`;
  return b.price ? html`<span class="pill pill-neutral pill-sm">Unpaid</span>` : null;
}
export const Swatch = ({ id, color }) => html`<i class="bk-swatch" style=${{ background: color || colorOf(id) }}></i>`;

// Opens WhatsApp with the customer's number and the message typed out, and notes it in the booking's history.
export function WaButton({ b, kind, label, small, soft = true }) {
  const phone = phoneOf(b);
  const text = waText(kind, b);
  const href = R.waLink(phone, text);
  if (!href) return small ? null : html`<span class="muted small" data-tip="Add their phone number on the customer page">No phone number</span>`;
  const sent = (b.history || []).some((h) => h.event === 'whatsapp' && h.kind === kind);
  const logIt = () => bk('bkBookingUpdate', { id: b.id, patch: { whatsapp: kind } }).catch(() => {});
  return html`<a class=${'btn btn-wa' + (soft ? ' btn-wa-soft' : '') + (small ? ' btn-sm' : '')} href=${href} target="_blank" rel="noopener" onClick=${logIt}
      data-tip=${'Opens WhatsApp with: “' + text + '”'}>
    <${Icon} name=${sent ? 'check' : 'whatsapp'} size=${small ? 14 : 16} />${label || R.MESSAGE_KINDS[kind].button}</a>`;
}

// Check in / no-show / approve… the one obvious next step for a booking.
export async function setStatus(b, status, { confirmFirst = false } = {}) {
  if (confirmFirst) {
    const label = R.BOOKING_STATUS[status].label;
    if (!(await confirmDialog({ title: `${label}: ${b.customer_name}?`, message: `${b.service_name}, ${whenText(b)}.${status === 'cancelled' && b.pay_method === 'pass' ? ' The pass credit goes back to them.' : ''}`,
      confirmLabel: status === 'cancelled' ? 'Cancel booking' : label, danger: status === 'cancelled' }))) return null;
  }
  try {
    const r = await bkForce('bkBookingUpdate', { id: b.id, patch: { status } }, status === 'waitlist' ? 'Move anyway' : 'Add anyway');
    if (r) toast(`${b.customer_name}: ${R.BOOKING_STATUS[status].label.toLowerCase()}`);
    return r?.data || null;
  } catch (e) { toastError(e); return null; }
}
export function QuickAction({ b, small }) {
  const cls = 'btn' + (small ? ' btn-sm' : '');
  const stop = (f) => (e) => { e.preventDefault(); e.stopPropagation(); f(); };
  if (b.status === 'pending') return html`<button class=${cls} onClick=${stop(() => setStatus(b, 'confirmed'))}><${Icon} name="check" size=${14} />Approve</button>`;
  if (b.status === 'confirmed') return html`<button class=${cls + ' btn-good'} onClick=${stop(() => setStatus(b, 'checked_in'))}><${Icon} name="check" size=${14} />Check in</button>`;
  if (b.status === 'waitlist') return html`<button class=${cls} onClick=${stop(() => setStatus(b, 'confirmed'))}><${Icon} name="plus" size=${14} />Move in</button>`;
  if (b.status === 'checked_in') return html`<span class="bk-came"><${Icon} name="check" size=${14} />Came</span>`;
  return null;
}

// A row of day buttons for staff screens (prev / today / next).
export function DayNav({ date, onChange, step = 1, label }) {
  const t = today();
  return html`<div class="bk-daynav">
    <button class="icon-btn" aria-label="Earlier" onClick=${() => onChange(R.addDays(date, -step))}><${Icon} name="back" /></button>
    <input type="date" value=${date} onChange=${(e) => R.isDate(e.target.value) && onChange(e.target.value)} aria-label="Pick a date" />
    <button class="icon-btn" aria-label="Later" onClick=${() => onChange(R.addDays(date, step))}><${Icon} name="chevron" /></button>
    ${label && html`<b class="bk-daynav-label">${label}</b>`}
    ${(step === 1 ? date !== t : R.mondayOf(date) !== R.mondayOf(t)) && html`<button class="btn btn-sm btn-ghost" onClick=${() => onChange(t)}>${step === 1 ? 'Today' : 'This week'}</button>`}
  </div>`;
}

// A photo for the booking page: shrunk in the browser (up to 1600 px, JPEG) and uploaded; onChange gets its key.
export function PhotoField({ value, onChange, label = 'Photo', hint, ratio = '4 / 3' }) {
  const [busy, setBusy] = useState(false);
  const src = photo(value);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) return toast('Pick a photo (JPEG, PNG or HEIC from your phone).', 'error');
    setBusy(true);
    try {
      const { imagePreviews } = await import('../previews.js');
      const { preview } = await imagePreviews(file);
      const jpg = new File([preview], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
      onChange(await B.booking.upload(jpg));
    } catch (err) { toastError(err); }
    setBusy(false);
  };
  return html`<div class="field bk-photo-field"><span class="field-label">${label}</span>
    <div class="bk-photo-box" style=${{ aspectRatio: ratio }}>
      ${src ? html`<img src=${src} alt="" />` : html`<span class="bk-photo-empty"><${Icon} name="image" size=${26} /><span>No photo yet</span></span>`}
      ${busy && html`<span class="bk-photo-busy"><span class="spinner"></span></span>`}
    </div>
    <div class="bk-photo-acts">
      <label class=${'btn btn-sm' + (busy ? ' disabled' : '')}><${Icon} name="upload" size=${14} />${src ? 'Change photo' : 'Add a photo'}
        <input type="file" accept="image/*" hidden disabled=${busy} onChange=${pick} /></label>
      ${src && html`<button type="button" class="btn btn-sm btn-ghost-danger" disabled=${busy} onClick=${() => onChange(null)}>Remove</button>`}
    </div>
    ${hint && html`<span class="field-hint">${hint}</span>`}
  </div>`;
}
