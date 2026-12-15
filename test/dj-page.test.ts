import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import app from '../src/index';
import { validateBooking } from '../src/lib/booking';
import { sender } from '../src/lib/reply';

// /dj as a DJ page: logo + pitch, the first mix (R2, range requests), photos, Instagram, bio, booking (migration 0009).

/** D1 over node:sqlite: just what the worker uses (prepare/bind/first/all/run, batch as one transaction). */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  type Stmt = ReturnType<typeof stmt>;
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) as object | undefined) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])), success: true }),
    run: async () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }),
    exec: () => db.prepare(sql).run(...(args as never[])),
  });
  return {
    db,
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Stmt[]) => {
      db.exec('BEGIN');
      try {
        for (const s of list) s.exec();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return [];
    },
  };
}

function fakeKV() {
  const kv = new Map<string, string>();
  return {
    kv,
    get: async (k: string, t?: unknown) => (kv.has(k) ? ((t as { type?: string })?.type === 'json' || t === 'json' ? JSON.parse(kv.get(k)!) : kv.get(k)) : null),
    put: async (k: string, v: string) => void kv.set(k, v),
    delete: async (k: string) => void kv.delete(k),
  };
}

/** R2 with what serve() uses: get(key, { onlyIf, range }) reading the Range header like R2 does. */
function fakeR2() {
  const files = new Map<string, { bytes: Uint8Array; type: string }>();
  return {
    files,
    get: async (key: string, opts?: { range?: Headers }) => {
      const f = files.get(key);
      if (!f) return null;
      const m = (opts?.range instanceof Headers ? opts.range.get('range') : null)?.match(/^bytes=(\d+)-(\d*)$/);
      const offset = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), f.bytes.length - 1) : f.bytes.length - 1;
      const part = f.bytes.slice(offset, end + 1);
      return {
        body: new Blob([part]).stream(),
        size: f.bytes.length,
        range: m ? { offset, length: part.length } : undefined,
        httpEtag: '"etag"',
        writeHttpMetadata: (h: Headers) => h.set('content-type', f.type),
      };
    },
    put: async () => ({}),
    delete: async () => {},
  };
}

// Resend is recorded; everything else (the radio, Spotify…) is off air
const sent: { url: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith('https://api.resend.com/')) {
    sent.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
    return new Response(JSON.stringify({ id: 'email-1' }), { headers: { 'content-type': 'application/json' } });
  }
  return new Response(JSON.stringify({ icestats: {} }), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

const D1 = fakeD1();
const KV = fakeKV();
const R2 = fakeR2();
const env = {
  DB: D1,
  STATE: KV,
  MEDIA: R2,
  ADMIN_TOKEN: 'test-admin-token',
  RESEND_API_KEY: 're_test',
  REPLY_TO: 'max@example.com',
  EMAIL_FROM: 'huismax <hello@example.com>',
} as never;
const waiting: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => void waiting.push(p), passThroughOnException() {}, props: {} } as never;
const settle = async () => void (await Promise.all(waiting.splice(0)));

const get = (path: string, headers: Record<string, string> = {}) => app.request(`https://huismax.com${path}`, { headers }, env, ctx);
const djPage = async () => (await get('/dj')).text();
const admin = (path: string, init: RequestInit = {}) =>
  app.request(`https://huismax.com${path}`, { ...init, headers: { authorization: 'Bearer test-admin-token', 'content-type': 'application/json', ...init.headers } }, env, ctx);
const book = (body: unknown, ip = '198.51.100.20') =>
  app.request(
    'https://huismax.com/api/dj/booking',
    { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://huismax.com', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) },
    env,
    ctx,
  );
const nextMinute = () => {
  for (const k of [...KV.kv.keys()]) if (/^\w+:recent:/.test(k)) KV.kv.delete(k);
};
const mixKey = (html: string) => html.match(/https:\/\/huismax\.com\/media\/(mixes\/[a-z0-9]+-[a-z0-9]+\.m4a)/)?.[1];

test('/dj opens with the logo and the one-sentence pitch, and plays the first mix', async () => {
  const html = await djPage();
  assert.match(html, /<svg class="dj-logo"[^>]*aria-label="huismax"/);
  assert.match(html, /<h1 class="dj-pitch">I(&#39;|')m huismax, a Bay Area house DJ who mixes every track into one unbroken groove, so your dance floor never goes quiet\.<\/h1>/);
  // the pitch is the page's description, for search results and link previews
  assert.match(html, /<meta name="description" content="I(&#39;|')m huismax, a Bay Area house DJ/);
  // the mix: in the console with its real waveform, and from the top of the page
  assert.equal((html.match(/data-play-mix="mix-001"/g) ?? []).length, 2);
  assert.match(html, /house mix 001/);
  assert.match(html, /data-dj-wave="mix-001"/);
  assert.match(html, /role="slider"[^>]*aria-valuemax="1451"/);
  assert.ok(mixKey(html), 'the mix links to its file in /media');
  // the only session is the one in the console: no archive yet
  assert.doesNotMatch(html, /class="archive"/);
});

test('/dj has four photos, a two-paragraph bio, Instagram and the booking form', async () => {
  const html = await djPage();
  const photos = [...new Set(html.match(/\/media\/photos\/dj\/djphoto\d-[a-z0-9]+\.webp/g) ?? [])];
  assert.equal(photos.length, 4);
  assert.match(html, /alt="huismax, headphones around his neck"/);
  const bio = html.match(/<div class="dj-bio">([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.equal((bio.match(/<p>/g) ?? []).length, 2);
  assert.match(html, /href="https:\/\/www\.instagram\.com\/huismaxx\/"[^>]*>instagram <span class="dj-follow-handle" translate="no">@huismaxx<\/span>/);
  // the site footer lists it too ("elsewhere")
  assert.match(html, /class="footer-links"[\s\S]*instagram/);
  assert.match(html, /<form class="reply-form dj-book-form" data-booking-form/);
  assert.match(html, /<option value="birthday">birthday<\/option>/);
  assert.match(html, /href="\/dj\/huismax-dj-logo\.svg" download/);
});

test('the mix streams from R2 with range requests, only while a published session links to it', async () => {
  const key = mixKey(await djPage())!;
  const bytes = new Uint8Array(1000).map((_, i) => i % 256);
  R2.files.set(key, { bytes, type: 'audio/mp4' });
  const whole = await get(`/media/${key}`);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'audio/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal((await whole.arrayBuffer()).byteLength, 1000);
  const part = await get(`/media/${key}`, { range: 'bytes=100-199' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 100-199/1000');
  assert.deepEqual(new Uint8Array(await part.arrayBuffer()), bytes.slice(100, 200));
  // Safari opens with bytes=0-
  const open = await get(`/media/${key}`, { range: 'bytes=0-' });
  assert.equal(open.status, 206);
  assert.equal(open.headers.get('content-range'), 'bytes 0-999/1000');
  // a file no session points at, and names this route never serves
  assert.equal((await get('/media/mixes/other-abc123.m4a')).status, 404);
  assert.equal((await get('/media/mixes/../secrets.m4a')).status, 404);
  assert.equal((await get('/media/mixes/x-y.wav')).status, 404);
  // unpublished: gone for visitors, still there for the admin
  D1.db.prepare("UPDATE dj_sessions SET published = 0 WHERE id = 'mix-001'").run();
  assert.equal((await get(`/media/${key}`)).status, 404);
  assert.equal((await admin(`/media/${key}`)).status, 200);
  D1.db.prepare("UPDATE dj_sessions SET published = 1 WHERE id = 'mix-001'").run();
});

test('a booking request is kept with the messages and emailed to Max, reply-to the visitor', async () => {
  sent.length = 0;
  const date = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const res = await book({ name: 'Jordan', email: 'jordan@example.com', event: 'birthday', date, message: 'Backyard party, about 40 people.\nHouse and some R&B.' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  await settle();
  const row = D1.db.prepare("SELECT name, email, body, emailed FROM messages WHERE email = 'jordan@example.com'").get() as Record<string, unknown>;
  assert.equal(row.name, 'Jordan');
  assert.equal(row.body, `DJ booking request\nevent: birthday\ndate: ${date}\n\nBackyard party, about 40 people.\nHouse and some R&B.`);
  assert.equal(row.emailed, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.subject, 'huismax — dj booking from Jordan');
  assert.deepEqual(sent[0].body.to, ['max@example.com']);
  assert.equal(sent[0].body.reply_to, 'jordan@example.com');
});

test('a free-mail sender set in /admin is skipped: Resend can only send from a verified domain', () => {
  const s = (replyFrom: string) => ({ replyFrom }) as Parameters<typeof sender>[1];
  const e = { EMAIL_FROM: 'Max <noreply@huismax.com>' } as Parameters<typeof sender>[0];
  assert.equal(sender(e, s('Max <someone@gmail.com>')), 'Max <noreply@huismax.com>');
  assert.equal(sender(e, s('someone@Outlook.com')), 'Max <noreply@huismax.com>');
  assert.equal(sender(e, s('Max <hello@huismax.com>')), 'Max <hello@huismax.com>');
  assert.equal(sender(e, s('')), 'Max <noreply@huismax.com>');
  assert.equal(sender({} as Parameters<typeof sender>[0], s('a@gmail.com')), 'huismax <onboarding@resend.dev>');
});

test('booking: what the form needs, one a minute per visitor, the honeypot, a hidden page', async () => {
  nextMinute();
  const ok = { name: 'Sam', email: 'sam@example.com', message: 'Campus event in March.' };
  const err = async (body: unknown, field?: string) => {
    const res = await book(body, '198.51.100.30');
    assert.equal(res.status, 400);
    const out = (await res.json()) as { error: string; field?: string };
    if (field) assert.equal(out.field, field);
    return out.error;
  };
  assert.equal(await err({ ...ok, name: ' ' }), 'add your name');
  assert.equal(await err({ ...ok, email: '' }), 'add your email, so i can reply');
  assert.equal(await err({ ...ok, email: 'sam@' }), "that email doesn't look right");
  assert.equal(await err({ ...ok, message: '' }), 'tell me a little about the event');
  assert.equal(await err({ ...ok, event: 'rave in a cave' }), 'pick the kind of event from the list');
  assert.equal(await err({ ...ok, date: '2025-13-40' }), "that date doesn't look right");
  assert.equal(await err({ ...ok, date: '2020-01-01' }, 'date'), 'pick a date that is still ahead');
  assert.equal(await err({ ...ok, email: 'sam@' }, 'email'), "that email doesn't look right");
  assert.equal((await book(ok, '198.51.100.31')).status, 200);
  assert.equal((await book(ok, '198.51.100.31')).status, 429);
  // bots get a quiet ok and nothing is kept
  const before = (D1.db.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n;
  assert.equal((await book({ ...ok, website: 'https://spam.example' }, '198.51.100.32')).status, 200);
  assert.equal((D1.db.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n, before);
  // other sites can't post
  const foreign = await app.request(
    'https://huismax.com/api/dj/booking',
    { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify(ok) },
    env,
    ctx,
  );
  assert.equal(foreign.status, 403);
  // hiding /dj in /admin closes the form
  await admin('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ pages: { dj: false } }) });
  nextMinute();
  assert.equal((await book(ok, '198.51.100.33')).status, 404);
  await admin('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ pages: { dj: true } }) });
  await settle();
});

test('validateBooking keeps dates real and the message readable', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const b = validateBooking({ name: '  Ana   Ruiz ', email: 'ana@example.com', date: '2026-12-14', message: 'a\r\n\r\n\r\n\r\nb' }, now);
  assert.deepEqual(b, { name: 'Ana Ruiz', email: 'ana@example.com', event: '', date: '2026-12-14', message: 'a\n\nb' });
  assert.throws(() => validateBooking({ name: 'a', email: 'a@example.com', date: '2026-02-30', message: 'x' }, now), /doesn't look right/);
  assert.throws(() => validateBooking({ name: 'a', email: 'a@example.com', date: '2026-12-01', message: 'x' }, now), /still ahead/);
  assert.throws(() => validateBooking({ name: 'a', email: 'a@example.com', date: '2030-01-01', message: 'x' }, now), /next 3 years/);
  assert.throws(() => validateBooking({ name: 'a', email: 'a@example.com', message: 'x'.repeat(1501) }, now), /1500 characters/);
});

test('/admin edits the pitch and the bio; a waveform belongs to its audio file', async () => {
  const bad = await admin('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ dj: { pitch: '   ' } }) });
  assert.equal(bad.status, 400);
  const res = await admin('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ dj: { pitch: 'House   all night.', bio: 'First  paragraph.\r\n\r\n\r\nSecond\none.' } }),
  });
  assert.equal(res.status, 200);
  const s = (await res.json()) as { dj: { pitch: string; bio: string } };
  assert.deepEqual(s.dj, { pitch: 'House all night.', bio: 'First paragraph.\n\nSecond\none.' });
  const html = await djPage();
  assert.match(html, /<h1 class="dj-pitch">House all night\.<\/h1>/);
  assert.match(html, /<div class="dj-bio"><p>First paragraph\.<\/p><p>Second one\.<\/p><\/div>/);
  // an empty bio takes the about section away; its photo moves to the photos section
  await admin('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ dj: { bio: '' } }) });
  const noBio = await djPage();
  assert.doesNotMatch(noBio, /class="dj-about/);
  assert.equal([...new Set(noBio.match(/\/media\/photos\/dj\/djphoto\d-[a-z0-9]+\.webp/g) ?? [])].length, 4);

  const key = mixKey(html)!;
  const patched = await admin('/api/admin/c/dj/mix-001', { method: 'PATCH', body: JSON.stringify({ audio_url: 'https://huismax.com/media/mixes/mix002-abc.m4a' }) });
  assert.equal(patched.status, 200);
  const after = await djPage();
  assert.doesNotMatch(after, /data-dj-wave=/);
  assert.match(after, /data-play-mix="mix-001"/);
  // the old file has no session any more
  assert.equal((await get(`/media/${key}`)).status, 404);
  // back to the old file: its waveform is back too
  await admin('/api/admin/c/dj/mix-001', { method: 'PATCH', body: JSON.stringify({ audio_url: `https://huismax.com/media/${key}` }) });
  assert.match(await djPage(), /data-dj-wave="mix-001"/);
});

test('the dj photo album is served like the others', async () => {
  const html = await djPage();
  const src = html.match(/\/media\/(photos\/dj\/djphoto3-[a-z0-9]+\.webp)/)![1];
  R2.files.set(src, { bytes: new Uint8Array(64), type: 'image/webp' });
  const res = await get(`/media/${src}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');
});
