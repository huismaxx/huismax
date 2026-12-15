import { EMAIL, InputError } from './cms';
import type { Limit } from './reply';

/**
 * /dj booking requests (the form at the end of the page). Kept with the /reply messages, so they are read in
 * /admin → reply, and emailed the same way (src/lib/reply.ts), with their own subject.
 */

export const EVENT_TYPES = ['house party', 'birthday', 'campus event', 'club night', 'wedding', 'private event', 'something else'] as const;
export const BOOKING_LIMIT: Limit = { key: 'booking', perDay: 5, noun: 'booking request' };
export const MAX_BOOKING = 1500;

export type Booking = { name: string; email: string; event: string; date: string; message: string };

const one = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '').slice(0, n);
const DAY = 86_400_000;
/** How far ahead a date may be: nobody books a DJ five years out. */
export const BOOKING_YEARS = 3;

/** A booking that can't be kept, and which field of the form says why (the page puts the focus there). */
export class BookingError extends InputError {
  constructor(
    message: string,
    readonly field: 'name' | 'email' | 'event' | 'date' | 'message',
  ) {
    super(message);
  }
}

export function validateBooking(input: Record<string, unknown>, now = Date.now()): Booking {
  const name = one(input.name, 60);
  if (!name) throw new BookingError('add your name', 'name');
  const email = one(input.email, 200);
  if (!email) throw new BookingError('add your email, so i can reply', 'email');
  if (!EMAIL.test(email)) throw new BookingError("that email doesn't look right", 'email');
  const event = one(input.event, 40);
  if (event && !(EVENT_TYPES as readonly string[]).includes(event)) throw new BookingError('pick the kind of event from the list', 'event');
  const date = one(input.date, 10);
  if (date) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
    if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date) throw new BookingError("that date doesn't look right", 'date');
    // a day of slack for time zones
    if (t < now - 2 * DAY) throw new BookingError('pick a date that is still ahead', 'date');
    if (t > now + BOOKING_YEARS * 365 * DAY) throw new BookingError(`pick a date in the next ${BOOKING_YEARS} years`, 'date');
  }
  const message = (typeof input.message === 'string' ? input.message : '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!message) throw new BookingError('tell me a little about the event', 'message');
  if (message.length > MAX_BOOKING) throw new BookingError(`${MAX_BOOKING} characters max`, 'message');
  return { name, email, event, date, message };
}

/** The booking as a /reply message: what and when first, then the visitor's words. */
export const bookingMessage = (b: Booking) => ({
  name: b.name,
  email: b.email,
  body: ['DJ booking request', `event: ${b.event || 'not given'}`, `date: ${b.date || 'not given'}`, '', b.message].join('\n'),
});

export const bookingSubject = (b: Booking) => `huismax — dj booking from ${b.name}`;
