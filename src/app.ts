// Gematria REST API over all of Tanach. Every request needs `Authorization: Bearer <API_KEY>`.

import { BOOKS, parseRef, parseScope, type Ref } from "./books";
import { birthday, DateError, dayInfo, findParsha, parseCivilDate, parshaForDate, toHDate } from "./calendar";
import {
  findMatches, findOccurrences, getVerses, lemmasOf, nameVerses, rootFamily, stats, valueCounts, versesMatching,
  type Filters, type Kind, type Query, type Range,
} from "./db";
import { ENGLISH_METHODS, englishGematria } from "./english";
import { EquationError, solveEquation } from "./equation";
import { atbash, baseLetter, calculate, METHODS, normalizeHebrew, toHebrewNumeral, VALUE_METHODS } from "./gematria";
import { corpusStats, findEls, findPhrases, letterCounts } from "./letters";
import { numberProfile } from "./numbers";
import { citingSources, commentary, parseCategory, parseEra, SourceError, translation } from "./sefaria";
import { isKnownName, transliterate } from "./transliterate";

export interface Env {
  DATABASE_URL: string;
  API_KEY: string;
}

export const RANKING =
  "Identical texts are grouped into one match. Matches are ranked by how many times the text occurs in Tanach " +
  "(most frequent first), then shorter before longer (single words, then 2- and 3-word phrases, then whole verses), " +
  "then by first appearance in canonical order (Torah, Nevi'im, Ketuvim). The queried text itself is left out.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

const MAX_TEXT = 2000;
const KINDS: Kind[] = ["any", "word", "phrase", "verse"];

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { ...CORS, "Cache-Control": status === 200 ? "private, max-age=300" : "no-store" },
  });

function requireText(text: unknown, name = "text"): string {
  if (typeof text !== "string" || !text.trim()) throw new HttpError(400, `Provide \`${name}\``);
  if (text.length > MAX_TEXT) throw new HttpError(400, `\`${name}\` is longer than ${MAX_TEXT} characters`);
  return text;
}

function intParam(raw: unknown, name: string, def: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === "") return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `\`${name}\` must be an integer from ${min} to ${max}`);
  return n;
}

function filters(p: Record<string, unknown>): Filters {
  const raw = typeof p.scope === "string" ? p.scope : null;
  let scope: { section?: Filters["section"]; book?: Filters["book"]; range?: Range } | null = parseScope(raw);
  if (!scope && raw) {
    const parsha = findParsha(raw);
    if (parsha) scope = { range: parsha.range };
  }
  if (!scope) throw new HttpError(400, "`scope` must be torah, neviim, ketuvim, a book name, or a parsha name");
  const kind = (p.kind ?? "any") as Kind;
  if (!KINDS.includes(kind)) throw new HttpError(400, `\`kind\` must be one of ${KINDS.join(", ")}`);
  return { ...scope, kind };
}

const describeScope = (f: Filters) =>
  f.range ? `${f.range.name} (${f.range.book.name} ${f.range.from.join(":")}–${f.range.to.join(":")})` : f.book?.name ?? f.section ?? "all of Tanach";

const bool = (v: unknown) => v === true || v === "true" || v === "1" || v === 1;

/** Hebrew text from Hebrew input, or English spelled in Hebrew letters. */
function toHebrew(raw: string): { hebrew: string; transliterated: boolean } {
  if (/[\u05D0-\u05EA]/.test(raw)) return { hebrew: normalizeHebrew(raw), transliterated: false };
  if (/[A-Za-z]/.test(raw)) return { hebrew: normalizeHebrew(transliterate(raw)), transliterated: true };
  throw new HttpError(400, "Give Hebrew text or an English word or name");
}

function requireRef(p: Record<string, unknown>, needVerse = false): Ref {
  const raw = requireText(p.ref, "ref");
  const ref = parseRef(raw);
  if (!ref) throw new HttpError(400, 'Could not read the reference. Try "Genesis 1:1", "1 Kings 3", or "בראשית א:א"');
  if (needVerse && ref.verse === null) throw new HttpError(400, "Give a verse, not a whole chapter, e.g. Genesis 1:1");
  return ref;
}

const slimRange = (r: Range) => ({ book: r.book.name, from: r.from.join(":"), to: r.to.join(":") });
const slimParsha = (x: ReturnType<typeof findParsha>) => (x ? { name: x.name, name_he: x.name_he, ref: x.ref, aliyot: x.aliyot } : null);

/** Classify a search query: a number, Hebrew text, or English (spelled in Hebrew letters first). */
export function interpretQuery(raw: string) {
  const query = raw.trim();
  const digits = query.replace(/[,\s]/g, "");
  if (/^\d+$/.test(digits)) {
    const value = Number(digits);
    if (value < 1 || value > 10_000_000) throw new HttpError(400, "Number must be between 1 and 10,000,000");
    return { type: "number" as const, value };
  }
  if (/[\u05D0-\u05EA]/.test(query)) {
    const hebrew = normalizeHebrew(query);
    return { type: "hebrew" as const, hebrew, value: calculate(hebrew).values.standard };
  }
  if (/[A-Za-z]/.test(query)) {
    const hebrew = normalizeHebrew(transliterate(query));
    return { type: "english" as const, hebrew, value: calculate(hebrew).values.standard };
  }
  throw new HttpError(400, "Query must be a number, Hebrew text, or an English word or name");
}

async function search(q: Query, p: Record<string, unknown>) {
  const query = requireText(p.q ?? p.query, "q");
  const f = filters(p);
  const limit = intParam(p.limit, "limit", 20, 1, 20);
  const offset = intParam(p.offset, "offset", 0, 0, 100_000);
  const parsed = interpretQuery(query);
  if (parsed.value === 0) throw new HttpError(400, "The query has no Hebrew letters to count");
  const hebrew = parsed.type === "number" ? undefined : parsed.hebrew;
  const { total, matches } = await findMatches(q, parsed.value, { ...f, limit, offset, exclude: hebrew });
  return {
    query,
    type: parsed.type,
    value: parsed.value,
    ...(hebrew ? { hebrew, gematria: calculate(hebrew).values, atbash: atbash(hebrew) } : {}),
    hebrew_numeral: toHebrewNumeral(Math.min(parsed.value, 999_999)),
    scope: describeScope(f),
    kind: f.kind,
    total_matches: total,
    offset,
    ranking: RANKING,
    matches,
  };
}

async function occurrences(q: Query, p: Record<string, unknown>) {
  const text = normalizeHebrew(requireText(p.text));
  if (!text) throw new HttpError(400, "`text` must contain Hebrew letters");
  const f = filters(p);
  const limit = intParam(p.limit, "limit", 50, 1, 200);
  const offset = intParam(p.offset, "offset", 0, 0, 100_000);
  const r = await findOccurrences(q, text, { ...f, limit, offset });
  return { text, value: calculate(text).values.standard, scope: describeScope(f), total: r.total, offset, occurrences: r.occurrences };
}

async function verse(q: Query, p: Record<string, unknown>, fetcher: typeof fetch) {
  const ref = requireRef(p);
  const wantEnglish = p.translation === undefined ? true : bool(p.translation);
  const [rows, english] = await Promise.all([
    getVerses(q, ref.book, ref.chapter, ref.verse),
    wantEnglish ? translation(fetcher, ref.book, ref.chapter, ref.verse).catch(() => null) : Promise.resolve(null),
  ]);
  const verses = rows.map((v, i) => ({
    ...v,
    ...(english ? { english: ref.verse === null ? english[v.source.verse - 1] ?? null : english[i] ?? null } : {}),
  }));
  if (verses.length === 0) throw new HttpError(404, `${ref.book.name} ${ref.chapter}${ref.verse ? ":" + ref.verse : ""} was not found`);
  const result: Record<string, unknown> = {
    ref: `${ref.book.name} ${ref.chapter}${ref.verse ? ":" + ref.verse : ""}`,
    book_he: ref.book.hebrew,
    verses,
    ...(english ? { translation: "JPS 1917 (public domain), via Sefaria" } : {}),
  };
  if (ref.verse === null) result.chapter_value = verses.reduce((a, v) => a + v.value, 0);
  else {
    // Other verses with the same total.
    result.words = calculate(verses[0].text).words;
    const same = await findMatches(q, verses[0].value, { kind: "verse", limit: 10, exclude: verses[0].text });
    result.verses_with_same_value = same.matches.map((m) => ({ ref: m.source.ref, pointed: m.pointed }));
  }
  return result;
}

function gematria(p: Record<string, unknown>) {
  const text = requireText(p.text);
  const translit = p.transliterate === true || p.transliterate === "true" || p.transliterate === "1";
  if (!translit) return calculate(text);
  const hebrew = transliterate(text);
  return { ...calculate(hebrew), input: text, transliterated: hebrew };
}

function compare(p: Record<string, unknown>) {
  const texts = Array.isArray(p.texts) ? p.texts : typeof p.texts === "string" ? [p.texts] : [];
  if (texts.length < 2 || texts.length > 20 || !texts.every((t) => typeof t === "string" && t.trim())) {
    throw new HttpError(400, "Provide 2 to 20 `texts`");
  }
  const results = texts.map((t: string) => calculate(/[\u05D0-\u05EA]/.test(t) ? t : transliterate(t)));
  const english = texts.every((t: string) => /[A-Za-z]/.test(t) && !/[\u05D0-\u05EA]/.test(t)) ? texts.map((t: string) => englishGematria(t)) : null;
  const eq = <T extends Record<string, number>>(vals: T[]) =>
    (Object.keys(vals[0]) as (keyof T)[]).filter((m) => vals.every((v) => v[m] === vals[0][m]));
  const ciphers = results.map((r) => ({ atbash: r.ciphers.atbash.value, albam: r.ciphers.albam.value, avgad: r.ciphers.avgad.value }));
  const std = results.map((r) => r.values.standard);
  return {
    results: results.map((r, i) => ({ input: texts[i], hebrew: r.hebrew_letters, values: r.values, cipher_values: ciphers[i] })),
    equal_in: VALUE_METHODS.filter((m) => results.every((r) => r.values[m] === results[0].values[m])),
    equal_in_ciphers: eq(ciphers),
    // Within 1 is traditionally accepted ("im hakolel").
    equal_with_kolel: !std.every((v) => v === std[0]) && Math.max(...std) - Math.min(...std) === 1,
    standard_difference: Math.max(...std) - Math.min(...std),
    ...(english
      ? {
          english: english.map((e, i) => ({ input: texts[i], values: e.values })),
          english_equal_in: eq(english.map((e) => e.values)),
        }
      : {}),
  };
}

function numeral(p: Record<string, unknown>) {
  const n = intParam(p.n ?? p.number, "n", NaN, 1, 999_999);
  if (Number.isNaN(n)) throw new HttpError(400, "Provide `n`");
  return { number: n, hebrew: toHebrewNumeral(n) };
}

function translit(p: Record<string, unknown>) {
  const text = requireText(p.text);
  const hebrew = transliterate(text);
  return { input: text, hebrew, gematria: calculate(hebrew).values };
}

// ---------------------------------------------------------------------------------------------
// Part 4 endpoints

async function english(q: Query, p: Record<string, unknown>) {
  const text = requireText(p.text);
  if (!/[A-Za-z]/.test(text)) throw new HttpError(400, "`text` must contain English letters");
  const e = englishGematria(text);
  const f = filters(p);
  const spelled = normalizeHebrew(transliterate(text));
  const [byEnglish, byHebrew] = await Promise.all([
    e.values.standard ? findMatches(q, e.values.standard, { ...f, limit: intParam(p.limit, "limit", 10, 1, 20) }) : null,
    spelled ? findMatches(q, calculate(spelled).values.standard, { ...f, limit: 5, exclude: spelled }) : null,
  ]);
  return {
    ...e,
    methods: ENGLISH_METHODS,
    tanach_matches_for_english_value: byEnglish && { value: e.values.standard, total: byEnglish.total, matches: byEnglish.matches },
    spelled_in_hebrew: spelled
      ? { hebrew: spelled, value: calculate(spelled).values.standard, top_matches: byHebrew?.matches ?? [] }
      : null,
  };
}

/** The first and last letters of a name, with the final form of the last letter. */
function nameLetters(hebrew: string) {
  const letters = [...hebrew.replace(/ /g, "")];
  if (letters.length < 1) throw new HttpError(400, "The name has no Hebrew letters");
  const first = baseLetter(letters[0]);
  const lastBase = baseLetter(letters[letters.length - 1]);
  const finals: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
  return { first, last: lastBase, lasts: finals[lastBase] ? [lastBase, finals[lastBase]] : [lastBase] };
}

async function versesForName(q: Query, p: Record<string, unknown>) {
  const { hebrew, transliterated } = toHebrew(requireText(p.name, "name"));
  const f = filters(p);
  const { first, last, lasts } = nameLetters(hebrew);
  const r = await nameVerses(q, first, lasts, hebrew.split(" ")[0], {
    ...f,
    limit: intParam(p.limit, "limit", 20, 1, 50),
    offset: intParam(p.offset, "offset", 0, 0, 100_000),
  });
  return {
    name: hebrew,
    ...(transliterated ? { transliterated_from: p.name } : {}),
    value: calculate(hebrew).values.standard,
    custom: "A verse that begins with the first letter of the name and ends with its last letter, said at the end of Shemoneh Esrei.",
    first_letter: first,
    last_letter: last,
    scope: describeScope(f),
    total: r.total,
    verses: r.verses,
  };
}

async function acrostic(q: Query, p: Record<string, unknown>) {
  const { hebrew } = toHebrew(requireText(p.text));
  const letters = [...hebrew.replace(/ /g, "")].map(baseLetter);
  if (letters.length < 2 || letters.length > 15) throw new HttpError(400, "Give 2 to 15 Hebrew letters");
  const type = String(p.type ?? "roshei");
  if (!["roshei", "sofei"].includes(type)) throw new HttpError(400, "`type` must be roshei (first letters) or sofei (last letters)");
  const finals: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
  const cls = (l: string) => (finals[l] ? `[${l}${finals[l]}]` : l);
  // Consecutive words of one verse; letters are Hebrew only, so the pattern is safe.
  const regex =
    type === "roshei"
      ? "(^| )" + letters.map((l) => `${l}\\S*`).join(" ") + "( |$)"
      : "(^| )" + letters.map((l) => `\\S*${cls(l)}`).join(" ") + "( |$)";
  const f = filters(p);
  const r = await versesMatching(q, regex, { ...f, limit: intParam(p.limit, "limit", 20, 1, 50), offset: intParam(p.offset, "offset", 0, 0, 100_000) });
  const re = new RegExp(regex.replace(/\\S/g, "\\S"), "u");
  return {
    text: letters.join(""),
    type: type === "roshei" ? "roshei teivot (first letters)" : "sofei teivot (last letters)",
    scope: describeScope(f),
    total: r.total,
    verses: r.verses.map((v) => {
      const m = re.exec(v.text);
      const words = m ? m[0].trim().split(" ") : [];
      const before = m ? v.text.slice(0, m.index + (m[1] ? 1 : 0)).split(" ").filter(Boolean).length : 0;
      return { ...v, words, word: before + 1 };
    }),
  };
}

async function number(q: Query, p: Record<string, unknown>) {
  const n = intParam(p.n ?? p.number, "n", NaN, 1, 10_000_000);
  if (Number.isNaN(n)) throw new HttpError(400, "Provide `n`");
  const [counts, top] = await Promise.all([valueCounts(q, n), findMatches(q, n, { limit: 5 })]);
  return { ...numberProfile(n), in_tanach: counts, top_matches: top.matches };
}

function dateOpts(p: Record<string, unknown>) {
  try {
    return { civil: parseCivilDate(p.date), afterSunset: bool(p.after_sunset), israel: bool(p.israel) };
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

async function hebrewDate(q: Query, p: Record<string, unknown>) {
  const o = dateOpts(p);
  const info = dayInfo(o.civil, o);
  const [year, full] = await Promise.all([
    findMatches(q, info.year_value, { limit: 5 }),
    findMatches(q, info.year, { limit: 3 }),
  ]);
  const parsha = info.this_week.parsha;
  return {
    ...info,
    this_week: { ...info.this_week, parsha: slimParsha(parsha) },
    year_gematria: {
      written: info.year_written,
      value: info.year_value,
      matches: year.matches,
      full_year_value: info.year,
      full_year_matches: full.matches,
    },
  };
}

function bm(p: Record<string, unknown>) {
  const o = dateOpts(p);
  const age = intParam(p.age, "age", 13, 1, 120);
  const r = birthday(o.civil, { ...o, age });
  return { ...r, shabbat_parsha: { ...r.shabbat_parsha, parsha: slimParsha(r.shabbat_parsha.parsha) } };
}

async function parsha(q: Query, p: Record<string, unknown>) {
  let info = null;
  if (typeof p.name === "string" && p.name.trim()) info = findParsha(p.name);
  else {
    const o = dateOpts(p);
    info = parshaForDate(toHDate(o.civil, o.afterSunset), o.israel).parsha;
  }
  if (!info) throw new HttpError(404, "Parsha not found. Try an English or Hebrew name, e.g. Bereshit, Lech Lecha, וישלח");
  const f: Filters = { range: info.range };
  const result: Record<string, unknown> = { ...slimParsha(info), range: slimRange(info.range), counts: letterCounts(f) };
  const name = calculate(info.name_he);
  result.name_value = name.values.standard;
  if (p.q !== undefined) {
    const parsed = interpretQuery(requireText(p.q, "q"));
    const r = await findMatches(q, parsed.value, { ...f, limit: 20, exclude: parsed.type === "number" ? undefined : parsed.hebrew });
    result.search = { query: p.q, value: parsed.value, total: r.total, matches: r.matches };
  }
  return result;
}

async function simcha(q: Query, p: Record<string, unknown>) {
  const raw = Array.isArray(p.names) ? p.names : typeof p.names === "string" ? p.names.split(/\s*[,;]\s*/) : [];
  const names = raw.filter((n): n is string => typeof n === "string" && !!n.trim());
  if (names.length < 1 || names.length > 6) throw new HttpError(400, "Give 1 to 6 `names`");
  const heb = names.map((n) => ({ input: n, ...toHebrew(n) }));
  const when = p.date !== undefined ? dateOpts(p) : null;
  const day = when ? dayInfo(when.civil, when) : null;
  const parshaRange = day?.this_week.parsha?.range;

  const perName = await Promise.all(
    heb.map(async (n) => {
      const value = calculate(n.hebrew).values.standard;
      const { first, lasts } = nameLetters(n.hebrew);
      const [matches, verses, inParsha] = await Promise.all([
        findMatches(q, value, { limit: 5, exclude: n.hebrew }),
        nameVerses(q, first, lasts, n.hebrew.split(" ")[0], { limit: 3 }),
        parshaRange ? findMatches(q, value, { range: parshaRange, limit: 3, exclude: n.hebrew }) : null,
      ]);
      return {
        name: n.input,
        hebrew: n.hebrew,
        ...(n.transliterated
          ? {
              note: isKnownName(n.input)
                ? "the usual Hebrew spelling of this name"
                : "spelled by sound; use the family's Hebrew spelling if known",
            }
          : {}),
        value,
        hebrew_numeral: toHebrewNumeral(Math.min(value, 999_999)),
        atbash: atbash(n.hebrew),
        top_matches: matches.matches,
        verse_for_name: verses.verses,
        in_this_weeks_parsha: inParsha?.matches,
      };
    }),
  );
  const total = perName.reduce((a, n) => a + n.value, 0);
  const [together, inParsha, year] = await Promise.all([
    names.length > 1 ? findMatches(q, total, { limit: 10 }) : null,
    names.length > 1 && parshaRange ? findMatches(q, total, { range: parshaRange, limit: 5 }) : null,
    day ? findMatches(q, day.year_value, { limit: 3 }) : null,
  ]);
  return {
    occasion: typeof p.occasion === "string" ? p.occasion : undefined,
    names: perName,
    ...(names.length > 1
      ? { together: { value: total, matches: together?.matches ?? [], in_this_weeks_parsha: inParsha?.matches } }
      : {}),
    ...(day
      ? {
          date: { date: day.date, hebrew_date: day.hebrew_date, hebrew_date_he: day.hebrew_date_he, today: day.today },
          parsha: slimParsha(day.this_week.parsha),
          year: { written: day.year_written, value: day.year_value, matches: year?.matches ?? [] },
        }
      : {}),
    next_steps:
      "For a dvar Torah: call torah_sources on a verse above (or the parsha's first verse) for what the Gemara, " +
      "Midrash and rishonim learn from it, and read_commentary for Rashi or Ramban's words.",
  };
}

async function sources(p: Record<string, unknown>, fetcher: typeof fetch) {
  const ref = requireRef(p, true);
  const r = await citingSources(fetcher, ref.book, ref.chapter, ref.verse!, {
    category: parseCategory(p.category),
    era: parseEra(p.era),
    limit: intParam(p.limit, "limit", 15, 1, 50),
    offset: intParam(p.offset, "offset", 0, 0, 10_000),
    excerpts: intParam(p.excerpts, "excerpts", 6, 0, 15),
  });
  return { ref: `${ref.book.name} ${ref.chapter}:${ref.verse}`, source: "Sefaria (sefaria.org)", ...r };
}

async function readCommentary(p: Record<string, unknown>, fetcher: typeof fetch) {
  const ref = requireRef(p, true);
  const who = requireText(p.commentator ?? "Rashi", "commentator");
  const r = await commentary(fetcher, ref.book, ref.chapter, ref.verse!, who);
  return { ref: `${ref.book.name} ${ref.chapter}:${ref.verse}`, source: "Sefaria (sefaria.org)", ...r };
}

function torahCodes(p: Record<string, unknown>) {
  const { hebrew } = toHebrew(requireText(p.term ?? p.text, "term"));
  const letters = hebrew.replace(/ /g, "");
  if ([...letters].length < 2 || [...letters].length > 12) throw new HttpError(400, "`term` must have 2 to 12 Hebrew letters");
  const f = p.scope === undefined ? { section: "torah" as const } : filters(p);
  const fromFirst = bool(p.from_first_letter);
  let startRef = null;
  if (p.start !== undefined) {
    const r = parseRef(String(p.start));
    if (!r || r.verse === null) throw new HttpError(400, "`start` must be a verse, e.g. Genesis 1:1");
    startRef = { book: r.book, chapter: r.chapter, verse: r.verse };
  }
  const skip = p.skip !== undefined ? intParam(p.skip, "skip", 1, 1, 1_000_000) : null;
  const minSkip = skip ?? intParam(p.min_skip, "min_skip", 2, 1, 1_000_000);
  const maxSkip = skip ?? intParam(p.max_skip, "max_skip", fromFirst ? 1_000_000 : 5000, minSkip, 1_000_000);
  const r = findEls(letters, f, { minSkip, maxSkip, fromFirstLetter: fromFirst || !!startRef, startRef, limit: intParam(p.limit, "limit", 20, 1, 100), budget: intParam(p.budget, "budget", 8_000_000, 100_000, 12_000_000) });
  return {
    ...r,
    scope: describeScope(f),
    note:
      "Skips are counted in letters with spaces removed; negative skips read backward. expected_by_chance is how many " +
      "a random text with the same letter counts would give over the same skips." +
      (r.next_min_skip ? " The search stopped early to stay fast; call again with min_skip=next_min_skip to continue." : ""),
  };
}

function phrases(p: Record<string, unknown>) {
  let value: number;
  let from: string | undefined;
  if (p.value !== undefined) value = intParam(p.value, "value", 0, 1, 10_000_000);
  else {
    const parsed = interpretQuery(requireText(p.q ?? p.query, "q"));
    value = parsed.value;
    from = parsed.type === "number" ? undefined : parsed.hebrew;
  }
  const minWords = intParam(p.min_words, "min_words", 4, 1, 50);
  const maxWords = intParam(p.max_words, "max_words", 12, minWords, 50);
  const f = filters(p);
  const r = findPhrases(value, f, {
    minWords,
    maxWords,
    crossVerses: bool(p.cross_verses),
    limit: intParam(p.limit, "limit", 20, 1, 100),
    offset: intParam(p.offset, "offset", 0, 0, 1_000_000),
  });
  return { ...(from ? { query: from } : {}), ...r, words: [minWords, maxWords], cross_verses: bool(p.cross_verses), scope: describeScope(f) };
}

async function equation(q: Query, p: Record<string, unknown>) {
  const expr = requireText(p.expr ?? p.expression, "expr");
  let r;
  try {
    r = solveEquation(expr);
  } catch (e) {
    if (e instanceof EquationError) throw new HttpError(400, e.message);
    throw e;
  }
  const target: number | null = r.unknown ?? ("result" in r && typeof r.result === "number" ? r.result : null);
  const f = filters(p);
  const lookup = target !== null && Number.isInteger(target) && target > 0 && target <= 10_000_000;
  const m = lookup ? await findMatches(q, target!, { ...f, limit: intParam(p.limit, "limit", 20, 1, 20) }) : null;
  return {
    ...r,
    ...(m ? { matches_for: target, total_matches: m.total, matches: m.matches } : {}),
    ...(target !== null && !lookup ? { note: "The answer is not a positive whole number, so nothing in Tanach can equal it." } : {}),
  };
}


const FINAL: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
/** A root as the lexicon may write it: with and without a final letter at the end. */
function rootSpellings(letters: string): string[] {
  const base = [...letters].map(baseLetter).join("");
  const last = base.slice(-1);
  return FINAL[last] ? [base, base.slice(0, -1) + FINAL[last]] : [base];
}

const BOOK_BY_ORDER = new Map(BOOKS.map((b) => [b.order, b]));
const refFromKey = (k: number) => {
  const b = BOOK_BY_ORDER.get(Math.floor(k / 1_000_000));
  return `${b?.name} ${Math.floor(k / 1000) % 1000}:${k % 1000}`;
};
const POS: Record<string, string> = {
  V: "verb", N: "noun", Np: "proper noun", A: "adjective", R: "preposition", D: "adverb", C: "conjunction",
  T: "particle", P: "pronoun", Ng: "gentilic", Ac: "number", I: "interjection",
};

async function describeRoot(q: Query, root: string, f: Filters, limit: number) {
  const fam = await rootFamily(q, rootSpellings(root), f, limit);
  const value = calculate(root).values.standard;
  const same = value ? await findMatches(q, value, { limit: 5, exclude: root }) : null;
  return {
    root,
    letters: [...root].join("-"),
    root_listed: fam.totals?.listed ?? null,
    value,
    hebrew_numeral: value ? toHebrewNumeral(value) : null,
    occurrences: fam.totals?.occurrences ?? 0,
    distinct_forms: fam.totals?.forms ?? 0,
    words_from_root: fam.lemmas.map((l) => ({
      word: l.lemma_he,
      meaning: l.gloss,
      part_of_speech: POS[l.pos] ?? l.pos,
      strongs: l.lemma,
      occurrences: l.occurrences,
    })),
    common_forms: fam.forms.map((x) => ({
      text: x.text,
      value: calculate(x.text).values.standard,
      occurrences: x.occurrences,
      first: refFromKey(Number(x.first)),
    })),
    same_value_as_root: same?.matches.map((m) => ({ text: m.text, occurrences: m.occurrences, first: m.source.ref })) ?? [],
  };
}

async function shoresh(q: Query, p: Record<string, unknown>) {
  const f = filters(p);
  const limit = intParam(p.limit, "limit", 20, 1, 100);
  if (p.root !== undefined) {
    const root = normalizeHebrew(requireText(p.root, "root")).replace(/ /g, "");
    if (!root) throw new HttpError(400, "`root` must be Hebrew letters, e.g. ברא");
    const r = await describeRoot(q, root, f, limit);
    if (!r.occurrences) throw new HttpError(404, `No words from the root ${root} were found${f.book || f.section || f.range ? " in that scope" : ""}`);
    return { scope: describeScope(f), ...r };
  }
  const word = normalizeHebrew(requireText(p.word ?? p.text, "word")).replace(/ /g, "");
  if (!word) throw new HttpError(400, "`word` must be a Hebrew word");
  const lemmas = await lemmasOf(q, word);
  if (!lemmas.length) {
    // Not a word as written in Tanach: maybe it is a root.
    const r = await describeRoot(q, word, f, limit);
    if (r.occurrences) return { word, note: "Not found as a written word; shown as a root.", scope: describeScope(f), root: r };
    throw new HttpError(404, `${word} does not appear in Tanach as a written word or a root`);
  }
  const main = lemmas[0];
  return {
    word,
    value: calculate(word).values.standard,
    scope: describeScope(f),
    readings: lemmas.map((l) => ({
      dictionary_form: l.lemma_he,
      meaning: l.gloss,
      part_of_speech: POS[l.pos] ?? l.pos,
      root: l.root || null,
      root_is_the_word_itself: l.root ? !l.root_listed : undefined,
      strongs: l.lemma,
      occurrences: l.occurrences,
    })),
    root: main.root ? await describeRoot(q, main.root, f, limit) : null,
    source: "Open Scriptures Hebrew Bible (morphhb, CC BY 4.0) and Hebrew Lexicon (Brown-Driver-Briggs roots)",
  };
}

function letters(p: Record<string, unknown>) {
  const f = p.scope === undefined ? {} : filters(p);
  return { scope: describeScope(f), ...letterCounts(f) };
}

const ENDPOINTS = {
  "GET /search?q=משה": "Gematria of a word, name or number and the top 20 matches in Tanach. Also: scope, kind, limit, offset",
  "GET /occurrences?text=בראשית": "Every place a word, phrase or verse appears. Also: scope, kind, limit, offset",
  "GET /verse?ref=Genesis 1:1": "A verse (or a whole chapter) with its gematria, and other verses with the same value",
  "GET /gematria?text=שלום": "Gematria in several methods, letter by letter, with atbash. transliterate=true for English",
  "GET /compare?texts=יין&texts=סוד": "Compare the gematria of several texts",
  "GET /transliterate?text=Daniel": "Spell English in Hebrew letters, with its gematria",
  "GET /hebrew-numeral?n=5786": "Write a number as a Hebrew numeral",
  "GET /english?text=Avi": "English gematria on the Hebrew pattern (a–i 1–9, j–r 10–90, s–z 100–800), ciphers, and Tanach matches",
  "GET /name-verses?name=אברהם": "The verse for a name: begins with its first letter and ends with its last",
  "GET /acrostic?text=שלום&type=roshei": "Roshei or sofei teivot: consecutive words whose first (or last) letters spell a word",
  "GET /number?n=613": "A number's profile: Hebrew numeral, factors, facts, as a Hebrew year, and how common it is in Tanach",
  "GET /date?date=2026-12-31": "Hebrew date, this week's parsha, holidays, daf yomi, and the year's gematria",
  "GET /birthday?date=2014-03-05&age=13": "Hebrew birthday and bar/bat mitzvah date and parsha",
  "GET /parsha?name=Vayechi": "A parsha's range, aliyot, counts; with q=, matches inside the parsha",
  "POST /simcha {names, date}": "Everything for a simcha or dvar Torah from names and a date",
  "GET /sources?ref=Genesis 1:1": "Gemara, Midrash, rishonim and acharonim that cite a verse (Sefaria). category=, era=",
  "GET /commentary?ref=Genesis 1:1&commentator=Rashi": "What a commentator says on a verse, Hebrew and English",
  "GET /torah-codes?term=תורה&scope=Genesis": "Equidistant letter sequences. skip=, min_skip=, max_skip=, from_first_letter=",
  "GET /phrases?value=2701&min_words=4": "Phrases of any length with a value, within verses or across them",
  "GET /equation?expr=משה + ? = 700": "Solve gematria arithmetic and find what equals the answer",
  "GET /root?word=בראשית": "The shoresh of a word and every word from it (or root=ברא)",
  "GET /letters?scope=torah": "Letter, word and verse counts",
  "GET /books": "The 39 books",
  "GET /methods": "The gematria methods",
  "GET /stats": "What the index holds",
};

type Handler = (q: Query, p: Record<string, unknown>, fetcher: typeof fetch) => unknown;
const ROUTES: Record<string, Handler> = {
  "/search": search,
  "/occurrences": occurrences,
  "/verse": verse,
  "/english": english,
  "/name-verses": versesForName,
  "/acrostic": acrostic,
  "/number": number,
  "/date": hebrewDate,
  "/birthday": (_q, p) => bm(p),
  "/parsha": parsha,
  "/simcha": simcha,
  "/sources": (_q, p, f) => sources(p, f),
  "/commentary": (_q, p, f) => readCommentary(p, f),
  "/torah-codes": (_q, p) => torahCodes(p),
  "/phrases": (_q, p) => phrases(p),
  "/equation": equation,
  "/root": shoresh,
  "/letters": (_q, p) => letters(p),
  "/books": () => ({ books: BOOKS.map(({ file, ...b }) => b) }),
  "/gematria": (_q, p) => gematria(p),
  "/compare": (_q, p) => compare(p),
  "/transliterate": (_q, p) => translit(p),
  "/hebrew-numeral": (_q, p) => numeral(p),
  "/methods": () => ({ hebrew: METHODS, english: ENGLISH_METHODS }),
  "/stats": async (q) => ({
    ...(await stats(q)),
    text: corpusStats(),
    source: "Westminster Leningrad Codex (UXLC), tanach.us",
    ranking: RANKING,
  }),
  "/": () => ({
    name: "Tanach Gematria API",
    auth: "Send Authorization: Bearer <key> with every request",
    endpoints: ENDPOINTS,
    ranking: RANKING,
  }),
};

function authorized(request: Request, env: Env): boolean {
  const header = request.headers.get("Authorization") ?? "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  return !!m && !!env.API_KEY && m[1].trim() === env.API_KEY;
}

async function params(request: Request, url: URL): Promise<Record<string, unknown>> {
  const p: Record<string, unknown> = {};
  for (const k of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(k);
    p[k] = all.length > 1 ? all : all[0];
  }
  if (request.method === "POST") {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new HttpError(400, "Body must be JSON");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Body must be a JSON object");
    Object.assign(p, body);
  }
  return p;
}

export async function handle(request: Request, env: Env, q: Query, fetcher: typeof fetch = fetch): Promise<Response> {
  if (!authorized(request, env)) {
    return Response.json(
      { error: "Unauthorized: send Authorization: Bearer <key>" },
      { status: 401, headers: { ...CORS, "WWW-Authenticate": 'Bearer realm="gematria"', "Cache-Control": "no-store" } },
    );
  }
  // Every request must carry the key, OPTIONS included.
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  let route = ROUTES[path];
  let extra: Record<string, unknown> = {};
  // Text in the path: /gematria/שלום, /search/משה
  const m = path.match(/^\/(gematria|search)\/(.+)$/);
  if (!route && m) {
    route = ROUTES[`/${m[1]}`];
    try {
      extra = { [m[1] === "search" ? "q" : "text"]: decodeURIComponent(m[2]) };
    } catch {
      return json({ error: "Malformed URL encoding" }, 400);
    }
  }
  if (!route) return json({ error: "Not found", endpoints: ENDPOINTS }, 404);
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    return json(await route(q, { ...(await params(request, url)), ...extra }, fetcher));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof DateError) return json({ error: e.message }, 400);
    if (e instanceof SourceError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Database error, try again" }, 502);
  }
}
