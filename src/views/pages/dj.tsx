import type { LiveStatus } from '../../lib/live';
import type { PublicPhoto, PublicRequest, PublicSession } from '../../lib/content';
import type { Settings } from '../../lib/cms';
import { MAX_NAME, MAX_REQUEST } from '../../lib/requests';
import { Data } from '../components/head';
import { LiveMark } from '../components/live';
import { DJLogo } from './dj-logo';

const no = (n: number) => String(n).padStart(3, '0');

type Link = { label: string; url: string };
/** `years`: how far ahead the date may be (src/lib/booking.ts) */
type BookingForm = { events: readonly string[]; max: number; years: number };
const DAY = 86_400_000;
/** yyyy-mm-dd, UTC; the date field starts a day early so every visitor's own today can be picked */
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

type Props = {
  live: LiveStatus;
  sessions: PublicSession[];
  requests: PublicRequest[];
  ready: boolean;
  intro: string;
  /** the pitch and bio from /admin → dj */
  profile: Settings['dj'];
  /** album "dj" in /admin: the first opens the page, the second sits by the bio, the rest are the photos section */
  photos: PublicPhoto[];
  /** the site's links (/admin → site), shown as "follow" */
  links: Link[];
  booking: BookingForm;
};

/** "https://www.instagram.com/huismaxx/" → "@huismaxx", for the networks that name people by handle; else the host. */
const handle = (url: string) => {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const first = u.pathname.split('/').filter(Boolean)[0] ?? '';
    if (first && /^(instagram\.com|tiktok\.com|x\.com|twitter\.com|soundcloud\.com|mixcloud\.com|threads\.net)$/.test(host)) return `@${first.replace(/^@/, '')}`;
    return host;
  } catch {
    return '';
  }
};

/** "24:11" or "1:02:30" → seconds (0 when it isn't a duration). */
const seconds = (d: string) => (/^\d+(:\d{1,2}){1,2}$/.test(d) ? d.split(':').reduce((t, v) => t * 60 + Number(v), 0) : 0);

const ratio = (p: PublicPhoto) => (p.width && p.height ? +(p.width / p.height).toFixed(4) : 3 / 2);
/** the thumbnail is 800px on its long edge (client/admin/image.ts) */
const thumbWidth = (p: PublicPhoto) => (p.width >= p.height ? 800 : Math.round((800 * p.width) / (p.height || 1)));
const srcset = (p: PublicPhoto) => (p.thumb !== p.src && p.width ? `${p.thumb} ${thumbWidth(p)}w, ${p.src} ${p.width}w` : undefined);

const Photo = ({ p, sizes, eager = false, alt }: { p: PublicPhoto; sizes: string; eager?: boolean; alt: string }) => (
  <img
    src={p.src}
    srcset={srcset(p)}
    sizes={sizes}
    width={p.width || undefined}
    height={p.height || undefined}
    alt={p.title || p.caption || alt}
    loading={eager ? undefined : 'lazy'}
    fetchpriority={eager ? 'high' : undefined}
    decoding="async"
  />
);

/**
 * The DJ page: who (logo + one-sentence pitch), the latest mix in the console, the bio, photos, requests for the next
 * live set, and booking. Live while the radio is on air (or LIVE is on in /admin): the console plays the stream,
 * straight from Icecast. Otherwise it plays the newest mix (sessions from /admin, newest number first); older ones
 * are the archive. Requests (POST /api/dj/requests) and bookings (POST /api/dj/booking) need D1 (`ready`).
 */
export const DJ = ({ live, sessions, requests, ready, intro, profile, photos, links, booking }: Props) => {
  const list = [...sessions].sort((a, b) => b.number - a.number);
  // the console offers the newest session that can actually be played
  const latest = list.find((s) => s.audioUrl) ?? list[0];
  const older = list.filter((s) => s !== latest);
  const bio = profile.bio
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
  const [heroPhoto, ...rest] = photos;
  const aboutPhoto = bio.length ? rest[0] : undefined;
  const gallery = aboutPhoto ? rest.slice(1) : rest;
  const length = latest ? seconds(latest.duration) : 0;
  return (
    <div class="dj-page" data-live-root data-live={live.isLive ? 'on' : 'off'}>
      <header class={`dj-hero${heroPhoto ? '' : ' is-text'}`}>
        <p class="crumb mono">
          <a href="/">index</a> <span aria-hidden="true">/</span> dj
        </p>
        <div class="dj-hero-text">
          <DJLogo />
          <h1 class="dj-pitch">{profile.pitch}</h1>
          {intro && <p class="page-intro">{intro}</p>}
          <div class="dj-cta">
            <button class="btn-primary" type="button" data-listen-live data-hide-off hidden={!live.isLive} aria-pressed="false">
              listen live <span aria-hidden="true">→</span>
            </button>
            {latest?.audioUrl && (
              <button class="btn-primary dj-cta-play" type="button" data-play-mix={latest.id}>
                <span data-latest-label>play</span> the mix {latest.duration && <span class="dj-cta-time">{latest.duration}</span>}
              </button>
            )}
            <a class="dj-cta-book mono" href="#book">
              book me <span aria-hidden="true">↓</span>
            </a>
          </div>
          {links.length > 0 && (
            <ul class="dj-follow mono" aria-label="follow">
              {links.map((l) => (
                <li>
                  <a href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.label} {handle(l.url) && <span class="dj-follow-handle" translate="no">{handle(l.url)}</span>} <span aria-hidden="true">↗</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <LiveMark live={live} class="live-mark-xl" />
        </div>
        {heroPhoto && (
          <figure class="dj-hero-photo">
            <Photo p={heroPhoto} sizes="(max-width: 860px) 100vw, 40vw" eager alt="huismax" />
          </figure>
        )}
      </header>

      <section class="dj-mix" aria-labelledby="dj-mix-h">
        <h2 class="section-label mono" id="dj-mix-h">
          listen
        </h2>
        <section class="console" aria-label="player" data-prox data-has-mix={latest?.audioUrl ? '' : undefined}>
          <div class="console-stage">
            <canvas class="console-viz" data-dj-viz aria-hidden="true" />
            {/* on air: the line being sung on the stream, as subtitles over the spectrum (client/pages/dj-lyrics.ts) */}
            <p class="console-lyrics" data-console-lyrics aria-hidden="true" hidden>
              <span class="console-lyrics-now" data-console-lyrics-now />
              <span class="console-lyrics-next" data-console-lyrics-next />
            </p>
          </div>
          <div class="console-bar">
            <div class="console-cell">
              <span class="label mono" data-dj-kicker>{live.isLive ? 'now playing' : latest ? `latest · ${no(latest.number)}` : 'archive'}</span>
              <strong class="console-title" data-dj-title>
                {live.isLive ? live.sessionTitle ?? 'live' : latest ? latest.title : 'first transmission soon'}
              </strong>
              {/* on air: the song playing on Max's Spotify, under its title (client/pages/dj.ts) */}
              <span class="console-artist" data-dj-artist hidden />
              {latest && (latest.date || latest.description) && (
                <span class="console-about" data-dj-about hidden={live.isLive}>
                  {[latest.date, latest.description].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            <div class="console-cell console-clock-cell">
              <span class="label mono">on air</span>
              <span class="mono console-clock" data-dj-clock data-started={live.startedAt ?? ''}>--:--:--</span>
            </div>
            {/* the radio's listener count (/api/dj-status); only while on air */}
            <div class="console-cell" data-dj-listeners-cell hidden>
              <span class="label mono">listening</span>
              <span class="mono console-count" data-dj-listeners />
            </div>
            {/* shown once there is something to hear, and where the browser lets a page set the volume */}
            <label class="console-cell console-volume" data-dj-volume hidden>
              <span class="label mono">volume</span>
              <input type="range" min="0" max="100" step="1" value="100" aria-label="volume" data-dj-volume-input />
            </label>
            <button class="btn-primary console-live" type="button" data-listen-live data-hide-off hidden={!live.isLive} aria-pressed="false">
              <span data-listen-label>listen live</span> <span aria-hidden="true">→</span>
            </button>
            {latest?.audioUrl && (
              <button class="btn-primary console-latest" type="button" data-play-mix={latest.id} hidden={live.isLive}>
                <span data-latest-label>play</span> <span aria-hidden="true">→</span>
              </button>
            )}
          </div>
          {/* the newest mix's real waveform: where you are, and a way to jump (client/pages/dj-wave.ts) */}
          {latest?.audioUrl && latest.waveform && (
            <div class="console-wave" data-dj-wave={latest.id} hidden={live.isLive}>
              <div
                class="wave"
                role="slider"
                tabindex={0}
                aria-label={`position in ${latest.title}`}
                aria-valuemin={0}
                aria-valuemax={length || 100}
                aria-valuenow={0}
                aria-valuetext={`0:00${latest.duration ? ` of ${latest.duration}` : ''}`}
                data-wave-track
              >
                <canvas class="wave-canvas" data-wave-canvas aria-hidden="true" />
              </div>
              <span class="mono console-time" aria-hidden="true">
                <span data-wave-time>0:00</span>
                {latest.duration && <span class="dim"> / {latest.duration}</span>}
              </span>
            </div>
          )}
        </section>

        {/* older mixes; the newest is in the console above */}
        {older.length > 0 && (
          <div class="archive">
            <h3 class="section-label mono">archive</h3>
            <ol class="mixes">
              {older.map((m) => (
                <li class="mix" data-session={m.number}>
                  <button type="button" class="mix-play" data-play-mix={m.id} disabled={!m.audioUrl} aria-label={m.audioUrl ? `play ${m.title}` : `${m.title}: no audio yet`}>
                    ▶
                  </button>
                  <div class="mix-body">
                    <div class="mix-head">
                      {m.cover && <img class="mix-cover" src={m.cover} alt="" width={56} height={56} loading="lazy" decoding="async" />}
                      <div class="mix-text">
                        <span class="mix-title">
                          <span class="mono dim">{no(m.number)}</span> {m.title}
                        </span>
                        {(m.date || m.duration) && <span class="mono dim">{[m.date, m.duration].filter(Boolean).join(' · ')}</span>}
                      </div>
                    </div>
                    {m.description && <p class="mix-desc">{m.description}</p>}
                    {m.tracklist.length > 0 && (
                      <details class="mix-tracks">
                        <summary class="mono">
                          tracklist <span class="dim">{m.tracklist.length}</span>
                        </summary>
                        <ol class="mix-tracklist mono">
                          {m.tracklist.map((t, i) => (
                            <li>
                              <span class="dim">{String(i + 1).padStart(2, '0')}</span> <span>{t}</span>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                    {m.audioUrl && (
                      <a class="mix-link mono" href={m.audioUrl} target="_blank" rel="noopener noreferrer">
                        audio file <span aria-hidden="true">↗</span>
                      </a>
                    )}
                  </div>
                  <span class="mix-wave" data-wave={m.id} aria-hidden="true" />
                </li>
              ))}
            </ol>
          </div>
        )}
        {latest && latest.tracklist.length > 0 && (
          <details class="mix-tracks dj-mix-tracks">
            <summary class="mono">
              tracklist <span class="dim">{latest.tracklist.length}</span>
            </summary>
            <ol class="mix-tracklist mono">
              {latest.tracklist.map((t, i) => (
                <li>
                  <span class="dim">{String(i + 1).padStart(2, '0')}</span> <span>{t}</span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>

      {bio.length > 0 && (
        <section class={`dj-about${aboutPhoto ? '' : ' is-text'}`} aria-labelledby="dj-about-h">
          <h2 class="section-label mono" id="dj-about-h">
            about
          </h2>
          <div class="dj-about-cols">
            {aboutPhoto && (
              <figure class="dj-about-photo">
                <Photo p={aboutPhoto} sizes="(max-width: 860px) 100vw, 50vw" alt="huismax" />
              </figure>
            )}
            <div class="dj-bio">
              {bio.map((p) => (
                <p>{p}</p>
              ))}
            </div>
          </div>
        </section>
      )}

      {gallery.length > 0 && (
        <section class="dj-photos" aria-labelledby="dj-photos-h">
          <h2 class="section-label mono" id="dj-photos-h">
            photos
          </h2>
          <div class="dj-gallery">
            {gallery.map((p) => (
              <figure class="dj-shot" style={`--ar:${ratio(p)}`}>
                <Photo p={p} sizes={gallery.length > 1 ? '(max-width: 760px) 100vw, 60vw' : '100vw'} alt="huismax" />
              </figure>
            ))}
          </div>
        </section>
      )}

      {ready && <Requests picked={requests} />}

      {ready && <Booking form={booking} links={links} />}

      <Data id="mix-data" value={list.map((m) => ({ id: m.id, no: no(m.number), title: m.title, audioUrl: m.audioUrl, wave: m.waveform }))} />
    </div>
  );
};

/** `website` is a honeypot, as on /reply: invisible to people, filled in by bots, silently dropped by the server. */
const Requests = ({ picked }: { picked: PublicRequest[] }) => (
  <section class="requests" aria-labelledby="requests-ask">
    <h2 class="section-label mono">requests</h2>
    <div class="requests-cols">
      <form class="reply-form requests-form" data-request-form method="post" action="/api/dj/requests" novalidate>
        <p class="requests-ask" id="requests-ask">
          What should I play next live?
        </p>
        <div class="field">
          <label class="label mono" for="request-track">
            a track, an artist, a vibe
          </label>
          <input id="request-track" name="request" type="text" maxlength={MAX_REQUEST} required autocomplete="off" enterkeyhint="send" data-request-input />
        </div>
        <div class="field">
          <label class="label mono" for="request-name">
            name <span class="dim">· optional</span>
          </label>
          <input id="request-name" name="name" type="text" maxlength={MAX_NAME} autocomplete="nickname" />
        </div>
        <div class="reply-trap" aria-hidden="true">
          <label for="request-website">website</label>
          <input id="request-website" name="website" type="text" tabindex={-1} autocomplete="off" aria-hidden="true" />
        </div>
        <div class="reply-actions">
          <button type="submit" class="btn-primary" data-request-send>
            <span data-request-label>request</span> <span aria-hidden="true">→</span>
          </button>
          <p class="reply-status mono" role="status" aria-live="polite" data-request-status />
        </div>
      </form>
      <div class="requests-picked">
        <h3 class="label mono">
          on the list {picked.length > 0 && <span class="dim">{picked.length}</span>}
        </h3>
        {picked.length ? (
          <ol class="requests-list">
            {picked.map((r) => (
              <li>
                <span class="requests-track">{r.request}</span>
                {r.name && <span class="mono dim">from {r.name}</span>}
              </li>
            ))}
          </ol>
        ) : (
          <p class="mono dim requests-empty">nothing picked yet.</p>
        )}
      </div>
    </div>
  </section>
);

/** Booking request (POST /api/dj/booking, client/pages/dj-booking.ts): kept with the /reply messages and emailed to Max. */
const Booking = ({ form, links }: { form: BookingForm; links: Link[] }) => (
  <section class="dj-book" id="book" aria-labelledby="dj-book-h">
    <h2 class="section-label mono" id="dj-book-h">
      book
    </h2>
    <div class="dj-book-cols">
      <div class="dj-book-intro">
        <p class="dj-book-ask">Book huismax for your event.</p>
        <p class="dj-book-note">Tell me when, where and who's coming. It goes straight to my inbox, and I'll answer by email.</p>
        {links.length > 0 && (
          <p class="dj-book-or mono">
            or message me on{' '}
            {links.map((l, i) => (
              <>
                {i > 0 && ', '}
                <a href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label} <span aria-hidden="true">↗</span>
                </a>
              </>
            ))}
          </p>
        )}
        <p class="dj-press mono dim">
          logo for flyers:{' '}
          <a href="/dj/huismax-dj-logo.svg" download>
            black svg
          </a>{' '}
          ·{' '}
          <a href="/dj/huismax-dj-logo-white.svg" download>
            white svg
          </a>
        </p>
      </div>
      <form class="reply-form dj-book-form" data-booking-form method="post" action="/api/dj/booking" novalidate>
        <div class="reply-row">
          <div class="field">
            <label class="label mono" for="book-name">
              name
            </label>
            <input id="book-name" name="name" type="text" maxlength={60} required autocomplete="name" />
          </div>
          <div class="field">
            <label class="label mono" for="book-email">
              email
            </label>
            <input id="book-email" name="email" type="email" maxlength={200} required autocomplete="email" inputmode="email" spellcheck={false} />
          </div>
        </div>
        <div class="reply-row">
          <div class="field">
            <label class="label mono" for="book-event">
              event <span class="dim">· optional</span>
            </label>
            <select id="book-event" name="event">
              <option value="">pick one</option>
              {form.events.map((e) => (
                <option value={e}>{e}</option>
              ))}
            </select>
          </div>
          <div class="field">
            <label class="label mono" for="book-date">
              date <span class="dim">· optional</span>
            </label>
            <input id="book-date" name="date" type="date" min={ymd(Date.now() - DAY)} max={ymd(Date.now() + form.years * 365 * DAY)} />
          </div>
        </div>
        <div class="field">
          <label class="label mono" for="book-message">
            about the event
          </label>
          <textarea id="book-message" name="message" rows={5} maxlength={form.max} required placeholder="a backyard birthday for about 40 people, house and some R&B…" />
        </div>
        <div class="reply-trap" aria-hidden="true">
          <label for="book-website">website</label>
          <input id="book-website" name="website" type="text" tabindex={-1} autocomplete="off" aria-hidden="true" />
        </div>
        <div class="reply-actions">
          <button type="submit" class="btn-primary" data-booking-send>
            <span data-booking-label>send request</span> <span aria-hidden="true">→</span>
          </button>
          <p class="reply-status mono" id="book-status" role="status" aria-live="polite" data-booking-status />
        </div>
      </form>
    </div>
  </section>
);
