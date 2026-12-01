// Booking Hub rules, shared by the server (cloudflare/worker.js), the demo and the screens.
// Plain functions only — no screen code — so the same rules decide what can be booked everywhere.
//
// Dates are 'YYYY-MM-DD' and times 'HH:MM', always in the business's own time zone (settings.tz).

export const DEFAULT_TZ = 'Asia/Kuala_Lumpur';
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']; // the order the screens show them
export const WEEKDAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

export const KINDS = {
  class:       { label: 'Class', plural: 'Classes', hint: 'A set time with a number of spots — e.g. Yoga Flow, Mon 7 pm, 12 spots' },
  appointment: { label: 'Appointment', plural: 'Appointments', hint: 'Customers pick a free time — e.g. a 60-min massage or a 1-to-1 session' },
};

export const BOOKING_STATUS = {
  pending:    { label: 'To approve', long: 'Waiting for your approval', tone: 'warn', icon: 'clock' },
  confirmed:  { label: 'Confirmed', long: 'Confirmed', tone: 'info', icon: 'check' },
  waitlist:   { label: 'Waitlist', long: 'On the waitlist', tone: 'serious', icon: 'list' },
  checked_in: { label: 'Checked in', long: 'Checked in — came', tone: 'good', icon: 'check' },
  no_show:    { label: 'No-show', long: "Didn't come", tone: 'bad', icon: 'x' },
  cancelled:  { label: 'Cancelled', long: 'Cancelled', tone: 'neutral', icon: 'x' },
};
export const STATUSES = Object.keys(BOOKING_STATUS);
// How a status reads to the customer (on their own booking page).
export const CUSTOMER_STATUS = { pending: 'Waiting for confirmation', confirmed: 'Confirmed', waitlist: 'On the waitlist', checked_in: 'Attended', no_show: 'Missed', cancelled: 'Cancelled' };
// Bookings that take a spot in a class / a staff member's time.
export const HOLDS = ['pending', 'confirmed', 'checked_in'];
export const holds = (b) => HOLDS.includes(b.status);

export const PAY_METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'transfer', label: 'Bank transfer' },
  { id: 'ewallet', label: 'E-wallet / QR' },
  { id: 'pass', label: 'Pass credit' },
];
export const payLabel = (id) => PAY_METHODS.find((p) => p.id === id)?.label || '';

// Muted to sit with the beige and old-mauve booking pages: mauve, dusty blue, sage, clay, rosewood, teal, ochre, warm grey.
export const COLORS = ['#7a4e62', '#5b7896', '#6b8a5c', '#b9784e', '#a4565b', '#4f7a74', '#a8873f', '#6b6164'];

// ── Messages the team sends on WhatsApp (editable in Setup → Messages) ─────
export const DEFAULT_MESSAGES = {
  confirmed: 'Hi {name}! Your booking {booking_no} is confirmed: {what} on {date} at {time}. See you then! Check or cancel your booking here: {link}',
  reminder: 'Hi {name}, a friendly reminder of your {what} on {date} at {time}. Reply here if you can\'t make it. See you soon!',
  spot: 'Good news, {name}! A spot opened up — you\'re now booked for {what} on {date} at {time}. Reply here if you can\'t make it.',
  cancelled: 'Hi {name}, your booking {booking_no} ({what} on {date} at {time}) has been cancelled. Message us any time to book again.',
};
export const MESSAGE_KINDS = {
  confirmed: { label: 'Booking confirmed', button: 'Confirmation' },
  reminder: { label: 'Reminder', button: 'Reminder' },
  spot: { label: 'Off the waitlist', button: 'Spot opened' },
  cancelled: { label: 'Cancelled', button: 'Cancelled' },
};
export const MESSAGE_TAGS = ['{name}', '{full_name}', '{booking_no}', '{what}', '{date}', '{time}', '{with}', '{people}', '{business}', '{link}'];

export function defaultSettings() {
  const day = (open, close) => ({ open, close });
  return {
    businessName: '', about: '', address: '', whatsapp: '', currency: 'RM', tz: DEFAULT_TZ,
    hours: { mon: day('09:00', '21:00'), tue: day('09:00', '21:00'), wed: day('09:00', '21:00'), thu: day('09:00', '21:00'),
             fri: day('09:00', '21:00'), sat: day('09:00', '18:00'), sun: null },
    closedDates: [],
    slotStep: 30,          // appointment start times every … minutes
    minNoticeHours: 2,     // customers can't book later than this before the start
    maxDaysAhead: 30,      // how far ahead customers can book
    cancelHours: 12,       // customers can cancel themselves until this many hours before
    autoConfirm: true,     // false = online bookings wait for the team to approve them
    waitlist: true,        // full classes offer a waitlist
    askEmail: false,       // also ask for an email address
    policy: '',            // extra note shown on the booking page (e.g. "Please arrive 10 minutes early")
    cover: null,           // the booking page's big photograph (an uploaded file's key)
    team: [],              // instructors / staff who take bookings: { id, name, role, days: ['mon',…], active }
    passTypes: [],         // packages: { id, name, credits (null = unlimited), validDays, price, for_kind: 'all'|'class'|'appointment' }
    messages: { ...DEFAULT_MESSAGES },
  };
}

// ── Time helpers ────────────────────────────────────────────────────────────
export const toMin = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m || +m[1] > 24 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
};
export const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z'));
export const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export const weekdayOf = (date) => WEEKDAYS[new Date(date + 'T00:00:00Z').getUTCDay()];
export const mondayOf = (date) => addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const endOf = (start, minutes) => fromMin(Math.min(toMin(start) + (Number(minutes) || 0), 24 * 60));

// The date and minute-of-day right now in the business's time zone.
export function localNow(tz = DEFAULT_TZ, at = Date.now()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || DEFAULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(at));
  } catch {
    return localNow(DEFAULT_TZ, at);
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
// Minutes from now until a date + time (negative = already started).
export const minutesUntil = (date, start, now) => diffDays(now.date, date) * 1440 + (toMin(start) ?? 0) - now.min;

export function fmtTime(hhmm) {
  const n = toMin(hhmm);
  if (n == null) return '';
  const h = Math.floor(n / 60) % 24, m = n % 60;
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}
export const fmtDay = (date, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  isDate(date) ? new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' }) : '';
export const fmtLongDay = (date) => fmtDay(date, { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtDuration = (min) => { min = Number(min) || 0; const h = Math.floor(min / 60), m = min % 60; return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min'; };
export function fmtPrice(price, currency = 'RM') {
  if (price === null || price === undefined || price === '') return '';
  const n = Number(price);
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'Free';
  return `${currency || ''} ${Number.isInteger(n) ? n : n.toFixed(2)}`.trim();
}
// "Today", "Tomorrow" or "Tue, 2 Dec".
export function relDay(date, today) {
  const d = diffDays(today, date);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : fmtDay(date);
}

// ── Phone numbers (stored as digits with the country code, e.g. 60123456789) ─
export function normPhone(p, cc = '60') {
  const raw = String(p || '').trim();
  let d = raw.replace(/\D/g, '');
  if (!d) return null;
  if (raw.startsWith('+')) { /* already international */ }
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = cc + d.slice(1);
  else if (!(d.startsWith(cc) && d.length >= 10)) d = cc + d;
  return d.length >= 8 && d.length <= 15 ? d : null;
}
export function fmtPhone(digits) {
  const d = String(digits || '');
  if (!d) return '';
  const m = /^60(1\d)(\d{3,4})(\d{4})$/.exec(d); // Malaysian mobile: +60 12-345 6789
  return m ? `+60 ${m[1]}-${m[2]} ${m[3]}` : '+' + d;
}
export const waLink = (digits, text = '') => (digits ? `https://wa.me/${digits}${text ? '?text=' + encodeURIComponent(text) : ''}` : null);

// ── What a booking is ───────────────────────────────────────────────────────
export const teamName = (s, id) => (s.team || []).find((t) => t.id === id)?.name || '';
export function bookingWhat(b) {
  return b.service_name || (b.kind === 'class' ? 'class' : 'appointment');
}
export function fillMessage(template, b, { business = '', link = '' } = {}) {
  const first = b.customer_name ? String(b.customer_name).trim().split(/\s+/)[0] : 'there';
  const people = Number(b.people) > 1 ? `${b.people} people` : '1 person';
  let t = String(template || '');
  if (!link) t = t.replace(/[^.!?]*\{link\}[^.!?]*[.!?]?/g, ''); // no link to share: leave that sentence out
  return t
    .replace(/\{name\}/g, first).replace(/\{full_name\}/g, b.customer_name || '')
    .replace(/\{booking_no\}/g, b.booking_no || '').replace(/\{what\}/g, bookingWhat(b))
    .replace(/\{date\}/g, fmtDay(b.date, { weekday: 'long', day: 'numeric', month: 'short' })).replace(/\{time\}/g, fmtTime(b.start))
    .replace(/\{with\}/g, b.staff_name || '').replace(/\{people\}/g, people)
    .replace(/\{business\}/g, business || '').replace(/\{link\}/g, link || '')
    .replace(/[ \t]+([.,!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

// ── Opening hours and free times ────────────────────────────────────────────
// Opening hours on a date ({ open, close } in minutes), or null when closed.
export function hoursFor(date, s) {
  if ((s.closedDates || []).includes(date)) return null;
  const h = (s.hours || {})[weekdayOf(date)];
  const open = h && toMin(h.open), close = h && toMin(h.close);
  if (open == null || close == null || close <= open) return null;
  return { open, close };
}

// Booking-window checks for customers. Returns null when fine, or the reason it can't be booked.
export function tooLateOrFar(date, start, s, now) {
  if (!isDate(date) || toMin(start) == null) return 'Pick a date and time.';
  const ahead = diffDays(now.date, date);
  if (ahead > (Number(s.maxDaysAhead) || 30)) return `Bookings open ${Number(s.maxDaysAhead) || 30} days ahead — please pick an earlier date.`;
  if (minutesUntil(date, start, now) < (Number(s.minNoticeHours) || 0) * 60) {
    return minutesUntil(date, start, now) < 0 ? 'That time has already passed.' : `Please book at least ${s.minNoticeHours} hour${Number(s.minNoticeHours) === 1 ? '' : 's'} ahead.`;
  }
  return null;
}

// Can the customer still cancel this booking themselves?
export function canSelfCancel(b, s, now) {
  if (!['pending', 'confirmed', 'waitlist'].includes(b.status)) return false;
  return minutesUntil(b.date, b.start, now) >= (Number(s.cancelHours) || 0) * 60;
}

// Staff who can do an appointment service on a date (working that weekday, switched on).
export function teamFor(service, date, s) {
  const wd = weekdayOf(date);
  const ids = service.staff || [];
  return (s.team || []).filter((t) => t.active !== false && ids.includes(t.id) && (!t.days || !t.days.length || t.days.includes(wd)));
}

const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

// When a staff member is busy on a date: their appointments (plus the service's buffer) and the classes they teach.
function busyTimes(staffId, date, { bookings, sessions, services, ignoreBookingId }) {
  const buf = (id) => Number(services.find((x) => x.id === id)?.buffer_min) || 0;
  const out = [];
  for (const b of bookings) {
    if (b.date === date && b.kind === 'appointment' && b.staff_id === staffId && holds(b) && b.id !== ignoreBookingId) {
      out.push([toMin(b.start), toMin(b.finish) + buf(b.service_id)]);
    }
  }
  for (const x of sessions) {
    if (x.date === date && x.staff_id === staffId && x.status !== 'cancelled') out.push([toMin(x.start), toMin(x.start) + (Number(x.duration_min) || 0)]);
  }
  return out;
}

// Which staff are free for [start, start + duration + buffer) — or, for a service without staff,
// [null] while fewer than `capacity` bookings overlap. Returns [] when the time is taken.
export function freeAt(service, date, startMin, ctx, s, staffId = null) {
  const end = startMin + (Number(service.duration_min) || 0) + (Number(service.buffer_min) || 0);
  if ((service.staff || []).length) {
    return teamFor(service, date, s)
      .filter((t) => !staffId || t.id === staffId)
      .filter((t) => !busyTimes(t.id, date, ctx).some(([a, b]) => overlaps(startMin, end, a, b)))
      .map((t) => t.id);
  }
  const taken = ctx.bookings
    .filter((b) => b.date === date && b.service_id === service.id && holds(b) && b.id !== ctx.ignoreBookingId)
    .filter((b) => overlaps(startMin, end, toMin(b.start), toMin(b.finish) + (Number(service.buffer_min) || 0)))
    .reduce((n, b) => n + (Number(b.people) || 1), 0);
  return taken < (Number(service.capacity) || 1) ? [null] : [];
}

// Free start times for an appointment service on a date: [{ start: 'HH:MM', staff: [ids] }].
// Staff (staffView) may book any time of the day, including outside the booking window.
export function appointmentSlots({ service, date, staffId = null, settings: s, bookings = [], sessions = [], services = [], now, ignoreBookingId = null, staffView = false }) {
  const hrs = hoursFor(date, s);
  if (!hrs || !service || service.kind !== 'appointment') return [];
  const dur = Number(service.duration_min) || 0;
  const step = Math.max(5, Number(s.slotStep) || 30);
  const ctx = { bookings, sessions, services: services.length ? services : [service], ignoreBookingId };
  const out = [];
  for (let t = hrs.open; t + dur <= hrs.close; t += step) {
    if (!staffView && tooLateOrFar(date, fromMin(t), s, now)) continue;
    const staff = freeAt(service, date, t, ctx, s, staffId);
    if (staff.length) out.push({ start: fromMin(t), staff });
  }
  return out;
}

// ── Classes ─────────────────────────────────────────────────────────────────
export const sessionTaken = (sessionId, bookings) =>
  bookings.filter((b) => b.session_id === sessionId && holds(b)).reduce((n, b) => n + (Number(b.people) || 1), 0);
export const sessionWaiting = (sessionId, bookings) =>
  bookings.filter((b) => b.session_id === sessionId && b.status === 'waitlist').reduce((n, b) => n + (Number(b.people) || 1), 0);
export const spotsLeft = (session, bookings) => Math.max(0, (Number(session.capacity) || 0) - sessionTaken(session.id, bookings));

// ── Passes (packages and memberships) ───────────────────────────────────────
export const passLeft = (p) => (p.credits == null ? Infinity : Math.max(0, Number(p.credits) - (Number(p.used) || 0)));
// Can this pass pay for a booking (people = credits needed)? Returns null when fine, or why not.
export function passProblem(p, booking, today) {
  if (!p || p.status === 'void') return 'This pass has been cancelled.';
  if (p.expires_on && p.expires_on < (booking?.date || today)) return `This pass expired on ${fmtDay(p.expires_on)}.`;
  if (p.for_kind && p.for_kind !== 'all' && booking && p.for_kind !== booking.kind) return `This pass is for ${p.for_kind === 'class' ? 'classes' : 'appointments'} only.`;
  if (passLeft(p) < (Number(booking?.people) || 1)) return 'Not enough credits left on this pass.';
  return null;
}
export const passActive = (p, today) => p.status !== 'void' && (!p.expires_on || p.expires_on >= today) && passLeft(p) > 0;

// ── Calendar file (.ics) for the customer's "Add to calendar" ───────────────
export function icsFor(b, { business = '', tz = DEFAULT_TZ, address = '' } = {}) {
  const stamp = (date, hhmm) => date.replace(/-/g, '') + 'T' + hhmm.replace(':', '') + '00';
  const esc = (t) => String(t || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GIG Booking Hub//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${b.booking_no || Math.random().toString(36).slice(2)}@gig-booking`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=${tz}:${stamp(b.date, b.start)}`, `DTEND;TZID=${tz}:${stamp(b.date, b.finish || b.start)}`,
    `SUMMARY:${esc(bookingWhat(b) + (business ? ' · ' + business : ''))}`,
    address ? `LOCATION:${esc(address)}` : '',
    `DESCRIPTION:${esc(`Booking ${b.booking_no || ''}${b.staff_name ? ' with ' + b.staff_name : ''}`)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
}
