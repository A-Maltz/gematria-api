import { neon } from "@neondatabase/serverless";
import type { Book, Section } from "./books";

/** Runs one parameterized query and returns its rows. Injected so tests can fake the database. */
export type Query = (text: string, params: unknown[]) => Promise<Record<string, any>[]>;

export function neonQuery(url: string): Query {
  const sql = neon(url);
  return (text, params) => sql.query(text, params) as Promise<Record<string, any>[]>;
}

export type Kind = "any" | "word" | "phrase" | "verse";

export interface Filters {
  section?: Section;
  book?: Book;
  kind?: Kind;
}

export interface Source {
  book: string;
  book_he: string;
  chapter: number;
  verse: number;
  word: number | null; // 1-based position of the first word, null for a whole verse
  ref: string; // "Genesis 1:1"
}

export interface Match {
  text: string;
  pointed: string;
  words: number;
  kind: "word" | "phrase" | "verse";
  occurrences: number;
  source: Source; // the first place it appears, in canonical order
}

function source(r: Record<string, any>): Source {
  return {
    book: r.book,
    book_he: r.book_he,
    chapter: r.chapter,
    verse: r.verse,
    word: r.is_verse ? null : r.word_start,
    ref: `${r.book} ${r.chapter}:${r.verse}`,
  };
}

const kindOf = (r: Record<string, any>): Match["kind"] => (r.is_verse ? "verse" : r.word_count === 1 ? "word" : "phrase");

/** Appends the scope and kind filters to a WHERE clause. */
function filterSql(f: Filters, params: unknown[], alias = ""): string {
  const parts: string[] = [];
  if (f.section) {
    params.push(f.section);
    parts.push(`${alias}section = $${params.length}`);
  }
  if (f.book) {
    params.push(f.book.order);
    parts.push(`${alias}book_order = $${params.length}`);
  }
  if (f.kind === "verse") parts.push(`${alias}is_verse`);
  if (f.kind === "word") parts.push(`NOT ${alias}is_verse AND ${alias}word_count = 1`);
  if (f.kind === "phrase") parts.push(`NOT ${alias}is_verse AND ${alias}word_count > 1`);
  return parts.map((p) => ` AND ${p}`).join("");
}

/**
 * Texts in Tanach with the given gematria, ranked:
 *   1. by how many times the text occurs (most frequent first),
 *   2. then shorter before longer (words, then 2- and 3-word phrases, then verses),
 *   3. then by where it first appears, in canonical order (Genesis 1:1 first).
 * Identical texts are grouped into one match. `exclude` drops the queried text itself.
 */
export async function findMatches(
  q: Query,
  value: number,
  opts: Filters & { limit: number; offset?: number; exclude?: string },
): Promise<{ total: number; matches: Match[] }> {
  const params: unknown[] = [value, opts.exclude ?? ""];
  const where = `value = $1 AND text <> $2${filterSql(opts, params)}`;
  params.push(opts.limit, opts.offset ?? 0);
  const rows = await q(
    `WITH grouped AS (
       SELECT text, is_verse, count(*)::int AS occurrences, min(id) AS first_id
       FROM entries WHERE ${where}
       GROUP BY text, is_verse
     ), ranked AS (
       SELECT g.*, e.word_count, count(*) OVER ()::int AS total
       FROM grouped g JOIN entries e ON e.id = g.first_id
       ORDER BY g.occurrences DESC, g.is_verse, e.word_count, g.first_id
       LIMIT $${params.length - 1} OFFSET $${params.length}
     )
     SELECT r.occurrences, r.total, e.*
     FROM ranked r JOIN entries e ON e.id = r.first_id
     ORDER BY r.occurrences DESC, e.is_verse, e.word_count, e.id`,
    params,
  );
  return {
    total: rows[0]?.total ?? 0,
    matches: rows.map((r) => ({
      text: r.text,
      pointed: r.pointed,
      words: r.word_count,
      kind: kindOf(r),
      occurrences: r.occurrences,
      source: source(r),
    })),
  };
}

/** Every place an exact word or phrase (1–3 words) or verse text appears. */
export async function findOccurrences(
  q: Query,
  text: string,
  opts: Filters & { limit: number; offset?: number },
): Promise<{ total: number; occurrences: (Source & { pointed: string; kind: Match["kind"] })[] }> {
  const params: unknown[] = [text];
  const where = `text COLLATE "C" = $1${filterSql(opts, params)}`;
  params.push(opts.limit, opts.offset ?? 0);
  const rows = await q(
    `SELECT *, count(*) OVER ()::int AS total FROM entries WHERE ${where}
     ORDER BY id LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    total: rows[0]?.total ?? 0,
    occurrences: rows.map((r) => ({ ...source(r), pointed: r.pointed, kind: kindOf(r) })),
  };
}

export interface Verse {
  source: Source;
  text: string;
  pointed: string;
  value: number;
  words: number;
}

/** One verse, or a whole chapter when verse is null. */
export async function getVerses(q: Query, book: Book, chapter: number, verse: number | null): Promise<Verse[]> {
  const params: unknown[] = [book.order, chapter];
  let where = "is_verse AND book_order = $1 AND chapter = $2";
  if (verse !== null) {
    params.push(verse);
    where += " AND verse = $3";
  }
  const rows = await q(`SELECT * FROM entries WHERE ${where} ORDER BY verse`, params);
  return rows.map((r) => ({ source: source(r), text: r.text, pointed: r.pointed, value: r.value, words: r.word_count }));
}

export async function stats(q: Query) {
  const [r] = await q(
    `SELECT count(*)::int AS rows,
            count(*) FILTER (WHERE is_verse)::int AS verses,
            count(*) FILTER (WHERE NOT is_verse AND word_count = 1)::int AS words,
            count(*) FILTER (WHERE NOT is_verse AND word_count > 1)::int AS phrases
     FROM entries`,
    [],
  );
  return r;
}
