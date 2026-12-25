import BOOK_LIST from "./books.json";
import { calculate } from "./gematria";

export interface Book {
  order: number;
  file: string;
  name: string;
  hebrew: string;
  section: "torah" | "neviim" | "ketuvim";
}

export const BOOKS = BOOK_LIST as Book[];
export const SECTIONS = ["torah", "neviim", "ketuvim"] as const;
export type Section = (typeof SECTIONS)[number];

const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u0591-\u05C7"'׳״.\-_\s]/g, "")
    .replace(/^(iii|ii|i)(?=[a-z])/, (r) => String(r.length)); // "II Kings" → "2kings"

const ALIASES: Record<string, string[]> = {
  "Song of Songs": ["song", "songofsolomon", "canticles", "שירהשירים", "שיר"],
  Ecclesiastes: ["koheles", "kohelet", "qohelet", "קהלת"],
  Lamentations: ["eicha", "eichah", "איכה"],
  Psalms: ["psalm", "tehillim", "תהילים"],
  Proverbs: ["mishlei", "משלי"],
  Deuteronomy: ["devarim"],
  Numbers: ["bamidbar"],
  Leviticus: ["vayikra"],
  Exodus: ["shemot", "shemos"],
  Genesis: ["bereshit", "bereishis", "bereishit"],
  Isaiah: ["ישעיה", "yeshayahu"],
  Jeremiah: ["ירמיה", "yirmiyahu"],
  Ezekiel: ["yechezkel"],
  Obadiah: ["עבדיה"],
  Joshua: ["yehoshua"],
  Judges: ["shoftim"],
};

const INDEX = new Map<string, Book>();
for (const b of BOOKS) {
  const names = [b.name, b.hebrew, ...(ALIASES[b.name] ?? [])];
  // "1 Samuel" is also "Samuel 1", "Samuel I", "שמואל 1".
  const m = b.name.match(/^(\d) (.+)$/);
  if (m) names.push(`${m[2]} ${m[1]}`, `${m[2]}${"I".repeat(Number(m[1]))}`, b.hebrew.replace(/ [אב]$/, m[1]));
  for (const n of names) INDEX.set(key(n), b);
}

/** Find a book by English or Hebrew name, alias, or an unambiguous English prefix ("Gen", "1 Kgs" excepted). */
export function findBook(name: string): Book | null {
  const k = key(name);
  if (!k) return null;
  const exact = INDEX.get(k);
  if (exact) return exact;
  if (k.length < 2) return null;
  const hits = new Set([...INDEX.entries()].filter(([n]) => n.startsWith(k)).map(([, b]) => b));
  return hits.size === 1 ? [...hits][0] : null;
}

/** A chapter or verse number written in digits or as a Hebrew numeral (א, יד, קי״ט). */
function parseNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  const v = calculate(s).values.standard;
  return v > 0 && /^[\u05D0-\u05EA'"׳״]+$/.test(s) ? v : null;
}

export interface Ref {
  book: Book;
  chapter: number;
  verse: number | null;
}

/**
 * Parse a reference like "Genesis 1:1", "Gen 1 1", "1 Kings 3:5", "בראשית א:א" or "תהלים קיט".
 * The verse is optional.
 */
export function parseRef(input: string): Ref | null {
  const s = input.trim().replace(/\s+/g, " ");
  const m = s.match(/^(.+?)[ .]+([\u05D0-\u05EA'"׳״]+|\d+)(?:[ :.,]+([\u05D0-\u05EA'"׳״]+|\d+))?$/);
  if (!m) return null;
  const book = findBook(m[1]);
  const chapter = parseNumber(m[2]);
  const verse = m[3] === undefined ? null : parseNumber(m[3]);
  if (!book || !chapter || (m[3] !== undefined && !verse)) return null;
  return { book, chapter, verse };
}

/** Resolve a scope filter: a section name (torah / neviim / ketuvim, also in Hebrew) or a book. */
export function parseScope(input: string | null | undefined): { section?: Section; book?: Book } | null {
  if (!input) return {};
  const k = key(input);
  const sections: Record<string, Section> = {
    torah: "torah", תורה: "torah", chumash: "torah", pentateuch: "torah",
    neviim: "neviim", nevim: "neviim", prophets: "neviim", נביאים: "neviim",
    ketuvim: "ketuvim", writings: "ketuvim", כתובים: "ketuvim",
  };
  if (sections[k]) return { section: sections[k] };
  const book = findBook(input);
  return book ? { book } : null;
}
