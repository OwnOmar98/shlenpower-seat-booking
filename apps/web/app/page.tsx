'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ActiveHold,
  type ApiFailure,
  type Event,
  type Me,
  type Result,
  type Seat,
  EVENT_ID,
  api,
  validName,
} from './api';
import { type Lang, type Strings, strings } from './i18n';

type Info = 'confirmed' | 'cancelled' | 'joined' | 'holdBooked' | 'holdEnded' | 'maxSix';
type Notice = { info: Info } | { failure: ApiFailure; until?: number };

// Re-renders the caller every `ms`, for countdowns. Kept out of the page component so the
// 500-seat grid is not re-rendered four times a second.
function useNow(ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// "Sun 20 June, 21:00 (Asia/Amman 20:00)": the viewer's zone, then the event's in brackets.
function eventTime(e: Event, lang: Lang, t: Strings) {
  // ar-JO: Levantine month names (حزيران) for an Amman audience; Latin digits.
  const locale = lang === 'en' ? 'en-GB' : 'ar-JO-u-nu-latn';
  const at = new Date(e.startsAt);
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long' });
  const time = (timeZone?: string) =>
    new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    }).format(at);
  return (
    <>
      {day.format(at)}
      {t.comma}
      {time()} (<bdi dir="ltr">{e.timezone}</bdi> {time(e.timezone)})
    </>
  );
}

function Ids({ ids, t }: { ids: string[]; t: Strings }) {
  return (
    <>
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && t.comma}
          <bdi dir="ltr">{id}</bdi>
        </span>
      ))}
    </>
  );
}

// Shared Tailwind classes. Logical utilities (ms/me, ps/pe, text-start/end) so RTL mirrors.
const focus =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
const btn = `cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 enabled:hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
const btnPrimary = `cursor-pointer rounded-md border border-blue-700 bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white enabled:hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
const field = `rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm ${focus}`;
const panel = 'rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4';
const noticeLook = {
  ok: 'border-green-300 bg-green-50 text-green-900',
  warn: 'border-amber-300 bg-amber-50 text-amber-900',
  error: 'border-red-300 bg-red-50 text-red-900',
};
const noticeBox = 'rounded-md border px-3 py-2 text-sm';
// Besides colour: held seats are muted, yours have a dashed border, mine and selected a thick
// border, selected also an outer ring.
const seatLook: Record<keyof Strings['status'], string> = {
  free: 'border-slate-400 bg-white text-slate-700 enabled:hover:border-blue-500 enabled:hover:bg-blue-50 disabled:opacity-60',
  held: 'border-amber-500 bg-amber-200 text-amber-900',
  booked: 'border-slate-500 bg-slate-400 text-white',
  bookedMine: 'border-2 border-dashed border-white bg-purple-700 text-white',
  mine: 'border-2 border-green-950 bg-green-600 font-bold text-white',
  selected: 'border-2 border-blue-950 bg-blue-600 font-bold text-white ring-2 ring-blue-400',
};

function NoticeView({ notice, t }: { notice: Notice; t: Strings }) {
  const now = useNow();
  if ('info' in notice) {
    return (
      <p
        className={`${noticeBox} ${
          notice.info === 'maxSix' || notice.info === 'holdEnded' ? noticeLook.warn : noticeLook.ok
        }`}
      >
        {t[notice.info]}
      </p>
    );
  }
  const { code, unavailable } = notice.failure;
  const wait = Math.max(0, Math.ceil(((notice.until ?? 0) - now) / 1000));
  return (
    <p className={`${noticeBox} ${noticeLook.error}`} role="alert">
      {t.errors[code] ?? t.unknownError(code)}
      {code === 'SEAT_UNAVAILABLE' && unavailable && (
        <>
          {' '}
          <Ids ids={unavailable} t={t} />
        </>
      )}
      {code === 'RATE_LIMITED' && notice.until !== undefined && (
        <>
          {' '}
          <span aria-live="off" className="font-semibold">
            {wait} {t.seconds(wait)}
          </span>
        </>
      )}
    </p>
  );
}

function HoldPanel(props: {
  hold: ActiveHold;
  t: Strings;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { hold, t, busy } = props;
  const left = Date.parse(hold.expiresAt) - useNow();
  const expired = left <= 0;
  return (
    <section
      className={`sticky top-2 z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg p-4 shadow-lg ${
        hold.fromWaitlist
          ? 'border-4 border-amber-500 bg-amber-50 ring-4 ring-amber-200'
          : 'border-2 border-green-600 bg-white'
      }`}
    >
      <div>
        <h2
          role={hold.fromWaitlist ? 'alert' : undefined}
          className={`font-semibold ${hold.fromWaitlist ? 'text-xl text-amber-900' : 'text-lg'}`}
        >
          {hold.fromWaitlist ? t.offerTitle : t.yourHold}
        </h2>
        {hold.fromWaitlist && <p className="text-sm text-amber-900">{t.offerText}</p>}
        <p className="mt-1 font-medium">
          <Ids ids={hold.seatIds} t={t} />
        </p>
      </div>
      <p className="text-sm" aria-live="off">
        {t.timeLeft}:{' '}
        <bdi
          dir="ltr"
          className={`text-2xl font-bold tabular-nums ${expired ? 'text-red-700' : ''}`}
        >
          {expired ? t.expired : mmss(left)}
        </bdi>
      </p>
      <div className="flex gap-2">
        <button className={btnPrimary} onClick={props.onConfirm} disabled={busy || expired}>
          {t.confirm}
        </button>
        <button className={btn} onClick={props.onCancel} disabled={busy || expired}>
          {t.cancel}
        </button>
      </div>
    </section>
  );
}

export default function Home() {
  const [lang, setLang] = useState<Lang>('en');
  const [draft, setDraft] = useState('');
  const [user, setUser] = useState('');
  const [event, setEvent] = useState<Event | null>(null);
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pollError, setPollError] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [wlSection, setWlSection] = useState('A');
  const [wlCount, setWlCount] = useState(1);
  const busyRef = useRef(false); // state alone lets two clicks in one frame both through
  const seq = useRef(0); // only the newest refresh may write state
  const holdRef = useRef<ActiveHold | null>(null);
  const t = strings[lang];

  useEffect(() => {
    const name = localStorage.getItem('name') ?? '';
    setDraft(name);
    if (validName(name)) setUser(name.trim());
    if (localStorage.getItem('lang') === 'ar') setLang('ar');
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = strings[lang].title;
    localStorage.setItem('lang', lang);
  }, [lang]);

  const refresh = useCallback(async () => {
    if (!user) return;
    const mine = ++seq.current;
    const [ev, st, m] = await Promise.all([
      event ? null : api<Event>(user, 'GET', `/events/${EVENT_ID}`),
      api<Seat[]>(user, 'GET', `/events/${EVENT_ID}/seats`),
      api<Me>(user, 'GET', '/me'),
    ]);
    if (mine !== seq.current) return;
    if (ev?.ok) setEvent(ev.data);
    if (st.ok) {
      const free = new Set(st.data.filter((s) => s.status === 'free').map((s) => s.seatId));
      setSeats(st.data);
      setSelected((sel) => sel.filter((id) => free.has(id)));
    }
    if (m.ok) {
      // The hold left /me and this tab did not confirm or cancel it (those clear holdRef):
      // it expired, or another tab confirmed or cancelled it. No clock comparison (A56).
      const prev = holdRef.current;
      const next = m.data.activeHold;
      if (prev && prev.holdId !== next?.holdId) {
        const booked = new Set(m.data.bookings.flatMap((b) => b.seatIds));
        const wasBooked = prev.seatIds.every((id) => booked.has(id));
        setNotice({ info: wasBooked ? 'holdBooked' : 'holdEnded' });
      }
      if (next && next.holdId !== prev?.holdId) setSelected([]); // a hold or an offer arrived
      holdRef.current = next;
      setMe(m.data);
    }
    const failed = [ev, st, m].find(
      (r): r is Extract<Result<unknown>, { ok: false }> => r?.ok === false,
    );
    setPollError(failed ?? null);
  }, [user, event]);

  // 1 s polling (PLAN §7 step 8): the next poll starts 1 s after the previous one finished.
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(tick, 1000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [user, refresh]);

  async function act<T>(call: () => Promise<Result<T>>, onOk: (data: T) => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    const r = await call();
    busyRef.current = false;
    setBusy(false);
    if (r.ok) onOk(r.data);
    else
      setNotice({
        failure: r,
        until: r.retryAfter === undefined ? undefined : Date.now() + r.retryAfter * 1000,
      });
    void refresh();
  }

  function saveName(e: React.FormEvent) {
    e.preventDefault();
    // A request in flight belongs to the current name; its result must not land under the next.
    if (busyRef.current || !validName(draft)) return;
    const name = draft.trim();
    localStorage.setItem('name', name);
    if (name === user) return;
    seq.current++; // drop responses still in flight for the previous name
    holdRef.current = null;
    setUser(name);
    setSeats(null);
    setMe(null);
    setSelected([]);
    setNotice(null);
    setPollError(null);
  }

  function toggle(seat: Seat) {
    if (selected.includes(seat.seatId)) setSelected(selected.filter((id) => id !== seat.seatId));
    else if (selected.length >= 6) setNotice({ info: 'maxSix' });
    else setSelected([...selected, seat.seatId]);
  }

  const grid = useMemo(() => {
    const sections = new Map<string, Map<number, Seat[]>>();
    for (const s of seats ?? []) {
      const rows = sections.get(s.section) ?? new Map<number, Seat[]>();
      sections.set(s.section, rows);
      rows.set(s.row, [...(rows.get(s.row) ?? []), s]);
    }
    return sections;
  }, [seats]);

  const hold = me?.activeHold ?? null;
  const nameOk = validName(draft);
  const myBooked = useMemo(() => new Set(me?.bookings.flatMap((b) => b.seatIds)), [me]);
  // Within a section only the last offered entry can own the running offer (A57).
  const lastOffered = new Map(
    me?.waitlist.filter((w) => w.status === 'offered').map((w) => [w.section, w.entryId]),
  );
  // Waitlist rule (A63, page only): a section is offered only with fewer than 6 free seats, and
  // a count only above its free seats, so the page never offers a join that a hold could serve.
  const freeIn = (section: string) =>
    seats?.filter((s) => s.section === section && s.status === 'free').length ?? 0;
  const wlSections = seats ? (event?.sections ?? []).filter((s) => freeIn(s) < 6) : [];
  const joinSection = wlSections.includes(wlSection) ? wlSection : wlSections[0];
  const wlCounts = joinSection ? [1, 2, 3, 4, 5, 6].filter((n) => n > freeIn(joinSection)) : [];
  const joinCount = wlCounts.includes(wlCount) ? wlCount : wlCounts[0];
  // Move the choice to the first valid option when a poll invalidates it (set during render).
  if (joinSection !== undefined && joinSection !== wlSection) setWlSection(joinSection);
  if (joinCount !== undefined && joinCount !== wlCount) setWlCount(joinCount);

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {user && (
            <p className="text-sm text-slate-600">
              {t.signedInAs}: <bdi className="font-semibold text-slate-900">{user}</bdi>
            </p>
          )}
          <button
            className={btn}
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            lang={lang === 'en' ? 'ar' : 'en'}
          >
            {t.language}
          </button>
        </div>
      </header>

      <form onSubmit={saveName} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {t.nameLabel}
            <input
              className={`${field} w-60 max-w-full`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-invalid={!nameOk}
            />
          </label>
          <button className={btn} type="submit" disabled={busy || !nameOk}>
            {t.nameSave}
          </button>
        </div>
        {!nameOk && draft !== '' && (
          <p className={`${noticeBox} ${noticeLook.error}`}>{t.nameInvalid}</p>
        )}
      </form>

      {!user ? (
        <p className="text-slate-600">{t.nameNeeded}</p>
      ) : (
        <>
          {event ? (
            <p className="text-lg">
              <strong className="text-xl">{event.name}</strong>
              <span className="mx-2 text-slate-400">·</span>
              {eventTime(event, lang, t)}
            </p>
          ) : (
            !pollError && <p className="text-slate-600">{t.loading}</p>
          )}
          {pollError && (
            <p className={`${noticeBox} ${noticeLook.error}`} role="status">
              {t.pollFailing} {t.errors[pollError.code] ?? t.unknownError(pollError.code)}
            </p>
          )}
          {notice && <NoticeView notice={notice} t={t} />}

          {hold && (
            <HoldPanel
              key={hold.holdId}
              hold={hold}
              t={t}
              busy={busy}
              onConfirm={() =>
                act(
                  () => api(user, 'POST', `/holds/${hold.holdId}/confirm`),
                  () => {
                    holdRef.current = null; // our own result, never reported as the hold ending
                    setNotice({ info: 'confirmed' });
                  },
                )
              }
              onCancel={() =>
                act(
                  () => api(user, 'DELETE', `/holds/${hold.holdId}`),
                  () => {
                    holdRef.current = null;
                    setNotice({ info: 'cancelled' });
                  },
                )
              }
            />
          )}

          {seats && (
            <section className={`${panel} space-y-3`}>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label={t.legend}>
                {(['free', 'held', 'booked', 'bookedMine', 'mine', 'selected'] as const).map(
                  (s) => (
                    <span key={s} className="flex items-center gap-1.5">
                      <i
                        className={`inline-block size-4 rounded-sm border ${
                          // the dashed seat border is too heavy at 16 px
                          s === 'bookedMine' ? 'border-purple-950 bg-purple-700' : seatLook[s]
                        }`}
                      />{' '}
                      {t.status[s]}
                    </span>
                  ),
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-slate-700">{t.selected(selected.length)}</span>
                <button
                  className={btnPrimary}
                  disabled={busy || !!hold || selected.length === 0}
                  onClick={() =>
                    act(
                      () => api(user, 'POST', `/events/${EVENT_ID}/holds`, { seatIds: selected }),
                      () => setSelected([]),
                    )
                  }
                >
                  {t.hold}
                </button>
                <button
                  className={btn}
                  disabled={selected.length === 0}
                  onClick={() => setSelected([])}
                >
                  {t.clear}
                </button>
              </div>
              {hold && <p className={`${noticeBox} ${noticeLook.warn}`}>{t.holdFirst}</p>}
              <div className="rounded-md bg-slate-800 py-2 text-center text-sm font-semibold tracking-widest text-white uppercase">
                {t.stage}
              </div>
              <div className="flex flex-wrap justify-center gap-4">
                {[...grid].map(([section, rows]) => (
                  <div key={section} className="rounded-md border border-slate-200 p-1.5 sm:p-2">
                    <h3 className="mb-1 text-center text-sm font-semibold text-slate-700">
                      {t.section} <bdi dir="ltr">{section}</bdi>
                    </h3>
                    {[...rows].map(([row, rowSeats]) => (
                      <div key={row} className="mb-0.5 flex items-center gap-0.5">
                        <span className="me-1 w-5 text-end text-xs text-slate-500">{row}</span>
                        {rowSeats.map((s) => {
                          const sel = selected.includes(s.seatId);
                          const look = sel
                            ? 'selected'
                            : s.status === 'booked' && myBooked.has(s.seatId)
                              ? 'bookedMine'
                              : s.status;
                          const label = `${s.seatId}: ${t.status[look]}`;
                          return (
                            <button
                              key={s.seatId}
                              className={`size-7 shrink-0 cursor-pointer rounded border text-xs sm:size-8 disabled:cursor-not-allowed ${focus} ${seatLook[look]}`}
                              disabled={s.status !== 'free' || !!hold}
                              aria-pressed={sel}
                              aria-label={label}
                              title={label}
                              onClick={() => toggle(s)}
                            >
                              {s.number}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {event && me && (
              <section className={`${panel} space-y-3`}>
                <h2 className="text-lg font-semibold">{t.waitlist}</h2>
                <p className="text-sm text-slate-600">{t.waitlistHelp}</p>
                {joinSection === undefined || joinCount === undefined ? (
                  <p className="text-sm text-slate-600">{t.waitlistClosed}</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      {t.section}
                      <select
                        className={field}
                        value={joinSection}
                        onChange={(e) => setWlSection(e.target.value)}
                      >
                        {wlSections.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      {t.seats}
                      <select
                        className={field}
                        value={joinCount}
                        onChange={(e) => setWlCount(Number(e.target.value))}
                      >
                        {wlCounts.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className={btn}
                      disabled={busy}
                      onClick={() =>
                        act(
                          () =>
                            api(user, 'POST', `/events/${EVENT_ID}/waitlist`, {
                              section: joinSection,
                              count: joinCount,
                            }),
                          () => setNotice({ info: 'joined' }),
                        )
                      }
                    >
                      {t.join}
                    </button>
                    <p className="w-full text-sm text-slate-600">
                      {t.freeNow(joinSection, freeIn(joinSection))}
                    </p>
                  </div>
                )}
                <ul className="space-y-1 text-sm">
                  {me.waitlist
                    .filter((w) => w.status !== 'cancelled')
                    .map((w) => (
                      <li key={w.entryId} className="flex flex-wrap items-center gap-2">
                        <span>
                          {t.section} <bdi dir="ltr">{w.section}</bdi> × {w.count}:
                        </span>
                        {w.status === 'waiting' ? (
                          <>
                            {t.position(w.position, w.section)}
                            <button
                              className={btn}
                              disabled={busy}
                              onClick={() =>
                                act(
                                  () => api(user, 'DELETE', `/waitlist/${w.entryId}`),
                                  () => {},
                                )
                              }
                            >
                              {t.leave}
                            </button>
                          </>
                        ) : hold?.fromWaitlist &&
                          hold.seatIds[0]?.startsWith(`${w.section}-`) &&
                          lastOffered.get(w.section) === w.entryId ? (
                          <span className="font-semibold text-amber-800">{t.offerActive}</span>
                        ) : (
                          <span className="text-slate-500">{t.offerEnded}</span>
                        )}
                      </li>
                    ))}
                </ul>
              </section>
            )}

            {me && (
              <section className={`${panel} space-y-2`}>
                <h2 className="text-lg font-semibold">{t.bookings}</h2>
                {me.bookings.length === 0 ? (
                  <p className="text-sm text-slate-600">{t.noBookings}</p>
                ) : (
                  <ul className="list-disc space-y-1 ps-5 text-sm">
                    {me.bookings.map((b) => (
                      <li key={b.bookingId}>
                        <Ids ids={b.seatIds} t={t} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </main>
  );
}
