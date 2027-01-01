// Gematria REST API over all of Tanach. Every request needs `Authorization: Bearer <API_KEY>`.

import { parseRef, parseScope } from "./books";
import { findMatches, findOccurrences, getVerses, neonQuery, stats, type Filters, type Kind, type Query } from "./db";
import { atbash, calculate, METHODS, normalizeHebrew, toHebrewNumeral } from "./gematria";
import { transliterate } from "./transliterate";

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
  const scope = parseScope(typeof p.scope === "string" ? p.scope : null);
  if (!scope) throw new HttpError(400, "`scope` must be torah, neviim, ketuvim or a book name");
  const kind = (p.kind ?? "any") as Kind;
  if (!KINDS.includes(kind)) throw new HttpError(400, `\`kind\` must be one of ${KINDS.join(", ")}`);
  return { ...scope, kind };
}

const describeScope = (f: Filters) => f.book?.name ?? f.section ?? "all of Tanach";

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

async function verse(q: Query, p: Record<string, unknown>) {
  const raw = requireText(p.ref, "ref");
  const ref = parseRef(raw);
  if (!ref) throw new HttpError(400, 'Could not read the reference. Try "Genesis 1:1", "1 Kings 3", or "בראשית א:א"');
  const verses = await getVerses(q, ref.book, ref.chapter, ref.verse);
  if (verses.length === 0) throw new HttpError(404, `${ref.book.name} ${ref.chapter}${ref.verse ? ":" + ref.verse : ""} was not found`);
  const result: Record<string, unknown> = {
    ref: `${ref.book.name} ${ref.chapter}${ref.verse ? ":" + ref.verse : ""}`,
    book_he: ref.book.hebrew,
    verses,
  };
  if (ref.verse === null) result.chapter_value = verses.reduce((a, v) => a + v.value, 0);
  else {
    // Other verses with the same total.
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
  const methods = ["standard", "gadol", "katan", "ordinal"] as const;
  return {
    results: results.map((r, i) => ({ input: texts[i], hebrew: r.hebrew_letters, values: r.values })),
    equal_in: methods.filter((m) => results.every((r) => r.values[m] === results[0].values[m])),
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

const ENDPOINTS = {
  "GET /search?q=משה": "Gematria of a word, name or number and the top 20 matches in Tanach. Also: scope, kind, limit, offset",
  "GET /occurrences?text=בראשית": "Every place a word, phrase or verse appears. Also: scope, kind, limit, offset",
  "GET /verse?ref=Genesis 1:1": "A verse (or a whole chapter) with its gematria, and other verses with the same value",
  "GET /gematria?text=שלום": "Gematria in several methods, letter by letter, with atbash. transliterate=true for English",
  "GET /compare?texts=יין&texts=סוד": "Compare the gematria of several texts",
  "GET /transliterate?text=Daniel": "Spell English in Hebrew letters, with its gematria",
  "GET /hebrew-numeral?n=5786": "Write a number as a Hebrew numeral",
  "GET /methods": "The gematria methods",
  "GET /stats": "What the index holds",
};

type Handler = (q: Query, p: Record<string, unknown>) => unknown;
const ROUTES: Record<string, Handler> = {
  "/search": search,
  "/occurrences": occurrences,
  "/verse": verse,
  "/gematria": (_q, p) => gematria(p),
  "/compare": (_q, p) => compare(p),
  "/transliterate": (_q, p) => translit(p),
  "/hebrew-numeral": (_q, p) => numeral(p),
  "/methods": () => METHODS,
  "/stats": async (q) => ({ ...(await stats(q)), source: "Westminster Leningrad Codex (UXLC), tanach.us", ranking: RANKING }),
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

export async function handle(request: Request, env: Env, q: Query): Promise<Response> {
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
    return json(await route(q, { ...(await params(request, url)), ...extra }));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Database error, try again" }, 502);
  }
}
