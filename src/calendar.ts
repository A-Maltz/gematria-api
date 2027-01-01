// Jewish calendar: Hebrew dates, the weekly parsha, holidays and daf yomi, via @hebcal (computed locally, no I/O).

import { HDate, HebrewCalendar, Locale, parshiot, type Event } from "@hebcal/core";
import { DafYomi } from "@hebcal/learning";
import { getLeyningForParsha } from "@hebcal/leyning";
import { findBook, type Book } from "./books";
import type { Range } from "./db";
import { stripMarks, toHebrewNumeral } from "./gematria";

export class DateError extends Error {}

const he = (s: string) => stripMarks(Locale.gettext(s, "he") ?? s);

/** Parse "YYYY-MM-DD" (or today when empty) as a civil date at noon, so time zones can't shift the day. */
export function parseCivilDate(raw: unknown, now = new Date()): Date {
  if (raw === undefined || raw === null || raw === "" || raw === "today") {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  }
  const m = String(raw).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) throw new DateError("`date` must be YYYY-MM-DD");
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  if (d.getUTCMonth() !== +m[2] - 1) throw new DateError("`date` is not a real date");
  return d;
}

const local = (d: Date) => new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The Hebrew date of a civil date. after_sunset moves to the next Hebrew day. */
export function toHDate(civil: Date, afterSunset = false): HDate {
  const h = new HDate(local(civil));
  return afterSunset ? h.next() : h;
}

function describeHDate(h: HDate) {
  const year = h.getFullYear();
  return {
    date: iso(h.greg()),
    hebrew_date: h.toString(),
    hebrew_date_he: stripMarks(h.renderGematriya(true)),
    day: h.getDate(),
    month: h.getMonthName(),
    month_he: he(h.getMonthName()),
    year,
    year_written: toHebrewNumeral(year % 1000 || year),
    year_value: year % 1000,
    weekday: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Shabbat"][h.getDay()],
  };
}

// ---------------------------------------------------------------------------------------------
// Parshiyot

export interface Parsha {
  name: string;
  name_he: string;
  range: Range;
  ref: string; // "Genesis 47:28-50:26"
  aliyot?: Record<string, string>;
}

function parshaInfo(name: string): Parsha | null {
  const l = getLeyningForParsha(name);
  const m = l?.summary?.match(/^(.+?) (\d+):(\d+)-(?:(\d+):)?(\d+)$/);
  if (!l || !m) return null;
  const book = findBook(m[1]) as Book;
  const to: [number, number] = m[4] ? [+m[4], +m[5]] : [+m[2], +m[5]];
  const aliyot: Record<string, string> = {};
  for (const [k, a] of Object.entries(l.fullkriyah ?? {})) {
    if (a && typeof a === "object" && "b" in a) aliyot[k] = `${(a as any).k} ${(a as any).b}-${(a as any).e}`;
  }
  return {
    name: l.name.en,
    name_he: stripMarks(l.name.he),
    range: { name: `Parashat ${l.name.en}`, book, from: [+m[2], +m[3]], to },
    ref: l.summary,
    aliyot,
  };
}

const ALL_PARSHIYOT = [...parshiot, "Vayakhel-Pekudei", "Tazria-Metzora", "Achrei Mot-Kedoshim", "Behar-Bechukotai", "Chukat-Balak", "Matot-Masei", "Nitzavim-Vayeilech"];

/** Loose spelling key, so Shemos = Shemot, Bereishis = Bereshit, Ki Sisa = Ki Tisa. */
const key = (s: string) =>
  s.toLowerCase().replace(/[^a-z]/g, "").replace(/sh/g, "$").replace(/s/g, "t").replace(/[aeiouyh']/g, "").replace(/(.)\1/g, "$1");

/** Find a parsha by English (any common spelling) or Hebrew name. */
export function findParsha(raw: string): Parsha | null {
  const q = raw.trim().replace(/^(parsha[ts]?|parashat|parshas|פרשת)\s+/i, "");
  if (!q) return null;
  let hit: string | undefined;
  if (/[\u05D0-\u05EA]/.test(q)) {
    const target = stripMarks(q).replace(/[^\u05D0-\u05EA]/g, "");
    hit = ALL_PARSHIYOT.find((p) => he(p).replace(/[^\u05D0-\u05EA]/g, "") === target);
  } else {
    const k = key(q);
    hit = ALL_PARSHIYOT.find((p) => p.toLowerCase() === q.toLowerCase()) ?? ALL_PARSHIYOT.find((p) => key(p) === k);
  }
  return hit ? parshaInfo(hit) : null;
}

/** The parsha read on the Shabbat on or after a date (Diaspora unless israel). */
export function parshaForDate(h: HDate, israel = false) {
  const shabbat = h.getDay() === 6 ? h : h.onOrAfter(6);
  const sedra = HebrewCalendar.getSedra(shabbat.getFullYear(), israel);
  const r = sedra.lookup(shabbat);
  const name = r.parsha.join("-");
  return {
    shabbat: iso(shabbat.greg()),
    is_holiday_reading: r.chag,
    parsha: r.chag ? null : parshaInfo(name),
    note: r.chag ? `A holiday reading (${r.parsha.join(", ")}) replaces the weekly parsha that Shabbat` : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// The day

function eventsBetween(start: Date, end: Date, israel: boolean): Event[] {
  return HebrewCalendar.calendar({ start, end, il: israel, sedrot: false, omer: true, noMinorFast: false });
}

export function dayInfo(civil: Date, opts: { afterSunset?: boolean; israel?: boolean } = {}) {
  const israel = !!opts.israel;
  const h = toHDate(civil, opts.afterSunset);
  const g = h.greg();
  const upcomingEnd = new Date(g.getTime() + 21 * 86400_000);
  const today = eventsBetween(g, g, israel).map((e) => ({ name: e.render("en"), name_he: stripMarks(e.render("he")) }));
  const upcoming = eventsBetween(new Date(g.getTime() + 86400_000), upcomingEnd, israel).map((e) => ({
    date: iso(e.getDate().greg()),
    hebrew_date: e.getDate().toString(),
    name: e.render("en"),
    name_he: stripMarks(e.render("he")),
  }));
  let daf: { en: string; he: string } | null = null;
  try {
    const d = new DafYomi(g);
    daf = { en: d.render("en"), he: stripMarks(d.render("he")) };
  } catch {
    daf = null; // before the daf yomi cycle began (1923)
  }
  return { ...describeHDate(h), israel, today, upcoming_3_weeks: upcoming, daf_yomi: daf, this_week: parshaForDate(h, israel) };
}

/** A Hebrew birthday and, for a bar or bat mitzvah, the date and parsha it falls on. */
export function birthday(civil: Date, opts: { afterSunset?: boolean; israel?: boolean; age?: number }) {
  const born = toHDate(civil, opts.afterSunset);
  const age = opts.age ?? 13;
  const target = HebrewCalendar.getBirthdayOrAnniversary(born.getFullYear() + age, born);
  if (!target) throw new DateError("No Hebrew birthday that year");
  return {
    born: describeHDate(born),
    age,
    hebrew_birthday: describeHDate(target),
    shabbat_parsha: parshaForDate(target, !!opts.israel),
  };
}

/** Today's Hebrew date, for "what year is it" style defaults. */
export const currentHebrewYear = (now = new Date()) => new HDate(local(parseCivilDate(null, now))).getFullYear();
