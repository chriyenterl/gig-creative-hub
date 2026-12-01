// Booking Hub: classes with spots + waitlist, appointments with free times, the customer's own booking page,
// passes, who may change what, and two people booking the last spot at once. See run.sh.
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
let pass = 0, failN = 0;
const ok = (c, label, extra) => { if (c) { pass++; console.log('  ✓', label); } else { failN++; console.log('  ✗', label, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const api = async (action, args = {}) => (await fetch(BASE + '/api', { method: 'POST', body: JSON.stringify({ action, ...args }) })).json();
const data = async (action, args) => { const j = await api(action, args); if (!j.ok) throw new Error(action + ': ' + j.error); return j.data; };
const kl = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const TODAY = kl(), TOMORROW = addDays(TODAY, 1), LATER = addDays(TODAY, 5);
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(TOMORROW + 'T00:00:00Z').getUTCDay()];

await data('setupAdmin', { email: 'owner@example.test', name: 'Owner', password: 'booking-test-pass' });
const T = (await data('login', { email: 'owner@example.test', password: 'booking-test-pass' })).token;
const bk = async (action, args = {}) => data(action, { token: T, ...args });

console.log('Setup');
let L = (await bk('bkLoad')).data;
ok(L.settings.bookKey && L.settings.bookActive === true && L.now.date === TODAY, 'the booking link exists and "today" is Kuala Lumpur time', L.now);
const open = { open: '09:00', close: '21:00' };
const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, open]));
let S = (await bk('bkSettingsSave', { settings: { businessName: 'Test Studio', whatsapp: '012-345 6789', hours, minNoticeHours: 0, maxDaysAhead: 60, cancelHours: 2,
  team: [{ id: 'coach1', name: 'Coach One', days: [] }, { id: 'coach2', name: 'Coach Two', days: [] }],
  passTypes: [{ id: 'ten', name: '10-Class Pass', credits: 10, validDays: 90, price: 300, for_kind: 'class' }] } })).data;
ok(S.whatsapp === '60123456789' && S.team.length === 2 && S.passTypes[0].id === 'ten', 'business, team and packages saved (phone stored with the country code)', S);
const KEY = S.bookKey;
ok((await api('bkSettingsSave', { token: T, settings: { hours: { mon: { open: '18:00', close: '09:00' } } } })).ok === false, 'closing before opening is refused');

const yoga = (await bk('bkServiceSave', { service: { kind: 'class', name: 'Yoga', duration_min: 60, price: 35, capacity: 3, max_people: 2, staff: ['coach1'] } })).data;
const pt = (await bk('bkServiceSave', { service: { kind: 'appointment', name: 'PT', duration_min: 60, price: 120, buffer_min: 0, staff: ['coach2'] } })).data;
ok(yoga.kind === 'class' && yoga.capacity === 3 && pt.staff[0] === 'coach2', 'a class and an appointment service');
const added = (await bk('bkSessionAdd', { session: { service_id: yoga.id, date: TOMORROW, start: '10:00', days: [WD], weeks: 3 } }));
ok(added.data.length === 3 && added.data.every((x) => x.start === '10:00' && x.staff_id === 'coach1') && new Set(added.data.map((x) => x.repeat_id)).size === 1,
  'a weekly class for 3 weeks (one series, the class\'s coach)', added.data);
ok(added.changes.sessions?.length === 3, 'the answer lists what changed, so the screens stay in step');
const [s1, s2, s3] = added.data;

console.log('Customers book a class');
let page = await data('bookingPage', { bookKey: KEY });
const p1 = page.sessions.find((x) => x.id === s1.id);
ok(page.business.name === 'Test Studio' && p1 && p1.left === 3 && p1.staff_name === 'Coach One', 'the booking page shows the timetable with spots left', p1);
ok((await api('bookingPage', { bookKey: 'wrong' })).code === 'BOOK_LINK', 'a wrong booking link is refused');
const b1 = await data('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Siti', phone: '013-555 0110', people: 2 } });
ok(b1.booking.status === 'confirmed' && /^B-\d+$/.test(b1.booking.booking_no) && b1.manageKey?.length >= 20, 'booked 2 spots: confirmed, with a booking number and a private link', b1);
let j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Siti again', phone: '0135550110' } });
ok(j.code === 'DUPLICATE', 'the same phone number can\'t book the same class twice', j);
j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Ali', phone: '012-111 2222', people: 2 } });
ok(j.code === 'FULL' && /Only 1 spot/.test(j.error), 'two people don\'t fit into 1 spot', j);
const ali = await data('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Ali', phone: '012-111 2222' } });
ok(ali.booking.status === 'confirmed', 'one person takes the last spot');
const capped = await data('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s3.id, name: 'Big Group', phone: '012-111 3333', people: 5 } });
ok(capped.booking.people === 2, 'people per booking is capped at the class\'s maximum (2)', capped.booking);
const wl = await data('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Mei', phone: '016-222 3333', waitlist: true } });
ok(wl.booking.status === 'waitlist', 'full class: joins the waitlist', wl.booking);
page = await data('bookingPage', { bookKey: KEY });
ok(page.sessions.find((x) => x.id === s1.id).left === 0 && page.sessions.find((x) => x.id === s1.id).waiting === 1, 'page: 0 spots left, 1 waiting');
ok(!/Siti|0110|manage_key/.test(JSON.stringify(page)), 'the booking page never shows who booked');

console.log('The customer\'s own booking page');
let m = await data('bookingManage', { manageKey: b1.manageKey });
ok(m.booking.booking_no === b1.booking.booking_no && m.canCancel === true && m.bookKey === KEY, 'opens with the private link and can be cancelled', m);
ok((await api('bookingManage', { manageKey: 'x'.repeat(40) })).code === 'NO_BOOKING', 'an unknown link finds nothing');
m = await data('bookingCancel', { manageKey: b1.manageKey });
ok(m.booking.status === 'cancelled' && m.canCancel === false, 'cancelled by the customer');
L = (await bk('bkLoad')).data;
ok(L.bookings.find((b) => b.booking_no === wl.booking.booking_no).status === 'confirmed', 'the person on the waitlist moved up automatically');

console.log('Appointments');
let slots = await data('bookingSlots', { bookKey: KEY, serviceId: pt.id, date: TOMORROW });
ok(slots.length === 23 && slots[0].start === '09:00' && slots[22].start === '20:00' && slots[0].staff[0] === 'coach2', 'free times every 30 min within opening hours', slots.map((x) => x.start));
const a1 = await data('bookingCreate', { bookKey: KEY, booking: { service_id: pt.id, date: TOMORROW, start: '10:00', name: 'Raj', phone: '017-333 4444' } });
ok(a1.booking.staff_name === 'Coach Two' && a1.booking.finish === '11:00', 'booked 10:00–11:00 with the coach who does it');
slots = await data('bookingSlots', { bookKey: KEY, serviceId: pt.id, date: TOMORROW });
ok(!slots.some((x) => ['09:30', '10:00', '10:30'].includes(x.start)) && slots.some((x) => x.start === '09:00') && slots.some((x) => x.start === '11:00'), 'overlapping times are gone', slots.map((x) => x.start));
j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: pt.id, date: TOMORROW, start: '10:30', name: 'Zed', phone: '017-999 0000' } });
ok(j.code === 'TAKEN', 'a taken time is refused', j);
j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: pt.id, date: TOMORROW, start: '22:00', name: 'Zed', phone: '017-999 0000' } });
ok(j.ok === false, 'a time outside opening hours is refused');
j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: pt.id, date: addDays(TODAY, 90), start: '10:00', name: 'Zed', phone: '017-999 0000' } });
ok(j.code === 'CLOSED', 'too far ahead is refused', j);
ok((await api('bkBookingAdd', { token: T, booking: { service_id: pt.id, date: TOMORROW, start: '10:30', name: 'Walk-in' } })).code === 'TAKEN', 'the team gets "busy" too…');
const forced = await bk('bkBookingAdd', { booking: { service_id: pt.id, date: TOMORROW, start: '10:30', name: 'Walk-in' }, force: true }).catch((e) => e);
ok(forced.data?.status === 'confirmed' && forced.data.phone === null, '…but can book anyway, and without a phone number', forced);

console.log('Passes and payments');
L = (await bk('bkLoad')).data;
const siti = L.customers.find((c) => c.phone === '60135550110');
ok(siti && siti.name === 'Siti', 'customers are saved from their bookings (one per phone number)');
const pass10 = (await bk('bkPassAdd', { pass: { customer_id: siti.id, type_id: 'ten' } })).data;
ok(pass10.credits === 10 && pass10.used === 0 && pass10.expires_on === addDays(TODAY, 89) && pass10.for_kind === 'class', 'a 10-class pass, valid 90 days', pass10);
const b2 = (await bk('bkBookingAdd', { booking: { service_id: yoga.id, session_id: s2.id, customer_id: siti.id, people: 2 } })).data;
let u = await bk('bkBookingUpdate', { id: b2.id, patch: { paid: true, pay_method: 'pass', pass_id: pass10.id } });
ok(u.data.paid && u.data.pay_method === 'pass' && u.changes.passes?.[0]?.used === 2, 'paid with the pass: 2 credits used (2 people)', u);
u = await bk('bkBookingUpdate', { id: b2.id, patch: { status: 'checked_in' } });
ok(u.data.status === 'checked_in', 'checked in');
u = await bk('bkBookingUpdate', { id: b2.id, patch: { paid: true, pay_method: 'cash' } });
ok(u.data.pay_method === 'cash' && u.changes.passes?.[0]?.used === 0, 'paid in cash instead: the credits go back');
u = await bk('bkBookingUpdate', { id: b2.id, patch: { paid: true, pay_method: 'pass', pass_id: pass10.id } });
u = await bk('bkBookingUpdate', { id: b2.id, patch: { status: 'cancelled' } });
ok(u.data.paid === false && u.changes.passes?.[0]?.used === 0, 'cancelling gives the credits back too');
j = await api('bkBookingUpdate', { token: T, id: a1 && L.bookings.find((b) => b.booking_no === a1.booking.booking_no).id, patch: { paid: true, pay_method: 'pass', pass_id: pass10.id } });
ok(j.ok === false, 'a pass can only pay for its own customer\'s bookings');

console.log('Timetable changes');
u = await bk('bkSessionUpdate', { id: s2.id, patch: { start: '11:00', capacity: 5 }, scope: 'future' });
ok(u.data.length === 2 && u.data.every((x) => x.start === '11:00' && x.capacity === 5), '"this and later" changes both remaining classes in the series', u.data);
u = await bk('bkSessionCancel', { id: s1.id });
ok(u.data.every((b) => b.status === 'cancelled') && u.data.length >= 2, 'cancelling a class cancels its bookings', u.data.map((b) => b.status));
j = await api('bookingCreate', { bookKey: KEY, booking: { service_id: yoga.id, session_id: s1.id, name: 'Late', phone: '012-000 1111' } });
ok(j.ok === false, 'a cancelled class can\'t be booked');
ok((await api('bkSessionDelete', { token: T, id: s1.id })).ok === false, 'a class with bookings can\'t be deleted (cancel it instead)');

console.log('Who may do what');
const SET = (await data('printMe', { token: T })).settings;
await data('joinRequest', { joinKey: SET.joinKey, name: 'Desk Staff', passcode: '135791', email: 'desk@example.test' });
const st = (await data('printMe', { token: T })).staff.find((x) => x.name === 'Desk Staff');
await data('printStaffApprove', { token: T, id: st.id, hub: false });
const ST = (await data('passcodeLogin', { name: 'Desk Staff', passcode: '135791' })).token;
const me = await data('bkMe', { token: ST });
ok(me.role === 'staff' && me.name === 'Desk Staff' && !!me.pushKey, 'team members use the Booking Hub too (even without Creative Hub access)', me);
ok((await api('bkLoad', { token: ST })).ok === true, 'they see the bookings');
ok((await api('bkSettingsSave', { token: ST, settings: { businessName: 'Hacked' } })).ok === false, 'only owners change the setup');
ok((await api('bkServiceSave', { token: ST, service: { kind: 'class', name: 'X' } })).ok === false, 'only owners add classes and services');
ok((await api('bkLoad', {})).ok === false, 'nobody gets in without signing in');

console.log('Two people booking the last spot at the same moment');
const tiny = (await bk('bkServiceSave', { service: { kind: 'class', name: 'Tiny', duration_min: 30, capacity: 1, staff: [] } })).data;
const [ts] = (await bk('bkSessionAdd', { session: { service_id: tiny.id, date: LATER, start: '12:00' } })).data;
const rush = await Promise.all([0, 1, 2, 3, 4].map((i) => api('bookingCreate', { bookKey: KEY, booking: { service_id: tiny.id, session_id: ts.id, name: 'Rush ' + i, phone: '012-500 000' + i } })));
const won = rush.filter((x) => x.ok).length;
L = (await bk('bkLoad')).data;
const holding = L.bookings.filter((b) => b.session_id === ts.id && ['confirmed', 'pending', 'checked_in'].includes(b.status)).length;
ok(won === 1 && holding === 1, `exactly one of five gets the last spot (${won} succeeded, ${holding} booked)`, rush.map((x) => x.error || 'ok'));

console.log('Booking link');
S = (await bk('bkSettingsSave', { settings: { newLink: true } })).data;
ok(S.bookKey !== KEY && (await api('bookingPage', { bookKey: KEY })).code === 'BOOK_LINK' && (await api('bookingPage', { bookKey: S.bookKey })).ok, 'a new link replaces the old one');
S = (await bk('bkSettingsSave', { settings: { bookActive: false } })).data;
ok((await api('bookingPage', { bookKey: S.bookKey })).code === 'BOOK_LINK', 'the link can be turned off');
S = (await bk('bkSettingsSave', { settings: { bookActive: true, cancelHours: 72 } })).data;
const late = await data('bookingCreate', { bookKey: S.bookKey, booking: { service_id: pt.id, date: TOMORROW, start: '15:00', name: 'Late', phone: '012-777 8888' } });
j = await api('bookingCancel', { manageKey: late.manageKey });
ok(j.code === 'LATE' && /72 hours/.test(j.error), 'customers can\'t cancel themselves inside the cancellation window', j);
S = (await bk('bkSettingsSave', { settings: { autoConfirm: false } })).data;
const pend = await data('bookingCreate', { bookKey: S.bookKey, booking: { service_id: pt.id, date: TOMORROW, start: '17:00', name: 'Ask', phone: '012-777 9999' } });
ok(pend.booking.status === 'pending', 'with approval switched on, online bookings wait for the team');

console.log('Photos for the booking page');
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
const upload = async (token, name = 'studio.jpg', mimeType = 'image/jpeg') => {
  const j = await api('bkStartUpload', { token, name, mimeType, size: jpeg.length });
  if (!j.ok) return j;
  const put = await (await fetch(j.data.uploadUrl, { method: 'PUT', body: jpeg })).json();
  return put;
};
ok((await upload(ST)).ok === false, 'the team can\'t upload booking photos (owners only)');
ok((await api('bkStartUpload', { token: T, name: 'x.pdf', mimeType: 'application/pdf', size: 10 })).ok === false, 'only photos');
const up1 = await upload(T);
ok(up1.ok && /^booking\/[\w-]+\/studio\.jpg$/.test(up1.data.fileId), 'a photo uploads into booking/', up1);
let svc = (await bk('bkServiceSave', { service: { ...yoga, photo: up1.data.fileId } })).data;
ok(svc.photo === up1.data.fileId, 'the class keeps its photo');
const pageNow = await data('bookingPage', { bookKey: S.bookKey });
ok(pageNow.services.find((x) => x.id === yoga.id).photo === up1.data.fileId, 'the booking page shows it');
ok((await fetch(BASE + '/f/' + up1.data.fileId)).status === 200, 'anyone with the page can load the photo');
ok((await api('bkServiceSave', { token: T, service: { ...yoga, photo: 'final/someone-elses/file.jpg' } })).ok === false, 'a photo must be a booking photo');
const up2 = await upload(T, 'new.jpg');
svc = (await bk('bkServiceSave', { service: { ...yoga, photo: up2.data.fileId } })).data;
await new Promise((r) => setTimeout(r, 400));
ok((await fetch(BASE + '/f/' + up1.data.fileId)).status === 404 && (await fetch(BASE + '/f/' + up2.data.fileId)).status === 200, 'a replaced photo is deleted from storage');
const up3 = await upload(T, 'cover.jpg');
let set3 = (await bk('bkSettingsSave', { settings: { cover: up3.data.fileId } })).data;
ok(set3.cover === up3.data.fileId && (await data('bookingPage', { bookKey: set3.bookKey })).business.cover === up3.data.fileId, 'the cover photo is saved and shown');
set3 = (await bk('bkSettingsSave', { settings: { cover: null } })).data;
await new Promise((r) => setTimeout(r, 400));
ok(set3.cover === null && (await fetch(BASE + '/f/' + up3.data.fileId)).status === 404, 'removing the cover deletes it');

console.log('Print Hub alerts are kept apart');
ok((await data('printMe', { token: T })).devices.length === 0, 'no Booking Hub devices in the Print Hub\'s list');

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
