import { $ } from '../lib/dom';
import type { PageInit } from '../main';
import { track } from '../lib/track';

/**
 * /dj booking request (POST /api/dj/booking): checked here first, so the first field that needs something gets the
 * focus and says what. The words stay put on any error; the form is cleared only once it went out.
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const NEEDS: [name: string, empty: string][] = [
  ['name', 'add your name'],
  ['email', 'add your email, so i can reply'],
  ['message', 'tell me a little about the event'],
];

export function initBooking(main: HTMLElement, scope: Parameters<PageInit>[1]) {
  const form = $<HTMLFormElement>('[data-booking-form]', main);
  if (!form) return; // bookings offline
  const status = $('[data-booking-status]', form)!;
  const label = $('[data-booking-label]', form)!;
  const field = (name: string) => form.elements.namedItem(name) as Field | null;
  let sending = false;

  const say = (text: string, tone: 'ok' | 'error' | '' = '') => {
    status.textContent = text;
    status.dataset.tone = tone;
  };
  const busy = (on: boolean) => {
    sending = on;
    form.setAttribute('aria-busy', String(on));
    for (const el of Array.from(form.elements) as (Field | HTMLButtonElement)[]) el.disabled = on;
    label.textContent = on ? 'sending…' : 'send request';
  };
  /** The first field that isn't ready, with what to tell the visitor. */
  const problem = (): [Field, string] | null => {
    for (const [name, empty] of NEEDS) {
      const el = field(name);
      if (!el) continue;
      if (!el.value.trim()) return [el, empty];
      if (name === 'email' && !el.checkValidity()) return [el, "that email doesn't look right"];
    }
    return null;
  };

  /** Marks the field the message is about, ties the message to it for screen readers, and goes there. */
  const flag = (el: Field) => {
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', status.id);
    el.focus();
  };
  const unflag = (el: Element) => {
    el.removeAttribute('aria-invalid');
    if (el.getAttribute('aria-describedby') === status.id) el.removeAttribute('aria-describedby');
  };

  const fix = (e: Event) => {
    unflag(e.target as Element);
    if (status.dataset.tone === 'error') say('');
  };
  scope.on(form, 'input', fix);
  scope.on(form, 'change', fix);

  scope.on(form, 'submit', async (e: SubmitEvent) => {
    e.preventDefault();
    if (sending) return;
    const bad = problem();
    if (bad) {
      say(bad[1], 'error');
      flag(bad[0]);
      return;
    }
    const data = new FormData(form);
    const body = Object.fromEntries(['name', 'email', 'event', 'date', 'message', 'website'].map((k) => [k, String(data.get(k) ?? '')]));
    // disabling drops focus; give it back afterwards so keyboard users stay in place
    const focused = document.activeElement instanceof HTMLElement && form.contains(document.activeElement) ? document.activeElement : null;
    const done = () => (busy(false), focused?.focus());
    busy(true);
    say('sending…');
    try {
      const res = await fetch('/api/dj/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; field?: string };
      done();
      if (res.ok && out.ok) {
        form.reset();
        say("sent. thank you, i'll answer by email.", 'ok');
        track('dj-booking-sent');
      } else {
        say(out.error || 'could not send. try again in a bit.', 'error');
        // the server names the field it refused (a date in the past, say)
        const el = out.field ? field(out.field) : null;
        if (el) flag(el);
      }
    } catch {
      done();
      say('could not send. check your connection.', 'error');
    }
  });
}
