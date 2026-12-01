// Which Booking Hub backend to use: the live server (config.js → Cloudflare), or the demo with sample data
// (demo mode, or any booking page opened with ?demo — handy for trying things without touching real bookings).
import { MODE, loadBackend } from '../api.js';

export const DEMO = MODE === 'demo' || new URLSearchParams(location.search).has('demo');

export async function bookingBackend({ portal = false } = {}) {
  if (DEMO) return { demo: true, booking: (await import('./demo-backend.js')).createBookingDemo(), auth: null, api: null };
  const api = await loadBackend({ portal });
  return { demo: false, booking: api.booking || null, auth: api.auth || null, api };
}

// A photo's web address: an uploaded file on the server, one of the demo's own (booking/demo/…), or inline.
export const photoSrc = (booking, p) => {
  if (!p) return null;
  if (/^(data:|https?:)/.test(p)) return p;
  if (p.startsWith('demo/')) return new URL(p, new URL('./', import.meta.url).href.replace(/js\/booking\/$/, 'booking/')).href;
  return booking?.photoUrl ? booking.photoUrl(p) : null;
};

// Keeps ?demo on links between the booking pages.
export const pageUrl = (page, hash = '') => {
  const u = new URL(page, location.href);
  if (DEMO && MODE !== 'demo') u.search = '?demo';
  u.hash = hash;
  return u.href;
};
