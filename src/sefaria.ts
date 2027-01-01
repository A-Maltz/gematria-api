// What is learned from a verse: the Gemara, Midrash, rishonim and acharonim that cite it, the text of a commentary,
// and the JPS 1917 English translation. Data comes live from Sefaria's public API (https://www.sefaria.org).

import type { Book } from "./books";

const BASE = "https://www.sefaria.org";
const JPS = "The Holy Scriptures: A New Translation (JPS 1917)";

export class SourceError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/** Sefaria's name for a verse or chapter: "I_Samuel.3.5", "Genesis.1". */
export function sefariaRef(book: Book, chapter: number, verse?: number | null): string {
  const name = book.name.replace(/^1 /, "I ").replace(/^2 /, "II ").replace(/ /g, "_");
  return `${name}.${chapter}${verse ? "." + verse : ""}`;
}

const sefariaUrl = (ref: string) => `${BASE}/${encodeURIComponent(ref.replace(/ /g, "_")).replace(/%2C/g, ",").replace(/%3A/g, ":")}`;

async function getJson(fetcher: typeof fetch, path: string): Promise<any> {
  let res: Response;
  try {
    res = await fetcher(BASE + path, {
      headers: { Accept: "application/json" },
      cf: { cacheTtl: 86400, cacheEverything: true },
    } as RequestInit);
  } catch {
    throw new SourceError("Sefaria could not be reached. Try again.");
  }
  if (!res.ok) throw new SourceError(`Sefaria returned HTTP ${res.status}`);
  return res.json();
}

/** Plain text from Sefaria's HTML: tags, footnotes and entities removed. */
export function plain(html: unknown, max = Infinity): string {
  const flat = Array.isArray(html) ? html.flat(Infinity).join(" ") : String(html ?? "");
  const text = flat
    .replace(/<sup[^>]*>.*?<\/sup>\s*<i class="footnote">.*?<\/i>/gs, "")
    .replace(/<i class="footnote">.*?<\/i>/gs, "")
    .replace(/<br\s*\/?>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, "") + " …" : text;
}

// ---------------------------------------------------------------------------------------------
// Translation

/** The JPS 1917 translation of a verse, or of each verse in a chapter. */
export async function translation(fetcher: typeof fetch, book: Book, chapter: number, verse?: number | null): Promise<string[]> {
  const j = await getJson(fetcher, `/api/v3/texts/${sefariaRef(book, chapter, verse)}?version=${encodeURIComponent("english|" + JPS)}`);
  const text = j.versions?.[0]?.text;
  if (text === undefined) return [];
  return (Array.isArray(text) ? text : [text]).map((t: unknown) => plain(t));
}

// ---------------------------------------------------------------------------------------------
// Sources that cite a verse

/** The period of a work from its composition date (start year, CE). */
export function eraOf(year: number | undefined, category: string): string {
  if (category === "Tanakh") return "Tanach";
  if (year === undefined || Number.isNaN(year)) return "Unknown";
  if (year < 220) return "Tannaim";
  if (year < 550) return "Amoraim";
  if (year < 1040) return "Geonim";
  if (year < 1570) return "Rishonim";
  if (year < 1900) return "Acharonim";
  return "Modern";
}

const CATEGORY_ORDER = [
  "Talmud", "Mishnah", "Tosefta", "Midrash", "Targum", "Commentary", "Halakhah", "Kabbalah", "Chasidut",
  "Jewish Thought", "Musar", "Liturgy", "Responsa", "Quoting Commentary", "Tanakh", "Reference",
];
const ERA_ORDER = ["Tannaim", "Amoraim", "Geonim", "Rishonim", "Acharonim", "Modern", "Tanach", "Unknown"];
const rank = (list: string[], x: string) => (list.includes(x) ? list.indexOf(x) : list.length);

export interface CitingSource {
  work: string;
  work_he: string;
  category: string;
  era: string;
  written: string | null; // "1075–1105"
  refs: string[]; // every passage of the work that cites the verse
  he_ref: string;
  url: string;
  excerpt?: { he: string; en?: string };
}

const CATEGORY_ALIASES: Record<string, string> = {
  gemara: "Talmud", talmud: "Talmud", bavli: "Talmud", yerushalmi: "Talmud", midrash: "Midrash", mishnah: "Mishnah",
  mishna: "Mishnah", commentary: "Commentary", meforshim: "Commentary", halakha: "Halakhah", halacha: "Halakhah",
  halakhah: "Halakhah", kabbalah: "Kabbalah", zohar: "Kabbalah", chasidut: "Chasidut", chassidus: "Chasidut",
  chasidus: "Chasidut", musar: "Musar", mussar: "Musar", thought: "Jewish Thought", machshava: "Jewish Thought",
  targum: "Targum", tanakh: "Tanakh", tanach: "Tanakh", liturgy: "Liturgy", responsa: "Responsa", tosefta: "Tosefta",
};
const ERA_ALIASES: Record<string, string> = {
  tannaim: "Tannaim", amoraim: "Amoraim", chazal: "Chazal", geonim: "Geonim", rishonim: "Rishonim", acharonim: "Acharonim",
  modern: "Modern",
};

export function parseCategory(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "" || raw === "all") return null;
  const c = CATEGORY_ALIASES[String(raw).toLowerCase().trim()];
  if (!c) throw new SourceError(`\`category\` must be one of: ${[...new Set(Object.values(CATEGORY_ALIASES))].join(", ")}`, 400);
  return c;
}

export function parseEra(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "" || raw === "all") return null;
  const e = ERA_ALIASES[String(raw).toLowerCase().trim()];
  if (!e) throw new SourceError("`era` must be one of: tannaim, amoraim, chazal (both), geonim, rishonim, acharonim, modern", 400);
  return e;
}

function workOf(l: any): { work: string; work_he: string } {
  const en: string = l.collectiveTitle?.en ?? l.index_title ?? l.sourceRef;
  const he: string = l.collectiveTitle?.he ?? l.heTitle ?? "";
  // Talmud tractates keep their names; commentaries are grouped by commentator.
  if (l.category === "Talmud" && !/^Jerusalem Talmud/.test(en) && !/Talmud/.test(en)) return { work: `Talmud Bavli ${en}`, work_he: `תלמוד בבלי ${he}` };
  return { work: en, work_he: he };
}

/** Group Sefaria's links to a verse by the work that cites it. */
export function groupLinks(links: any[], commentaryFirst = false): CitingSource[] {
  const works = new Map<string, CitingSource>();
  for (const l of links) {
    if (!l || typeof l.sourceRef !== "string" || l.type === "sheet") continue;
    const category: string = l.category ?? "Other";
    const { work, work_he } = workOf(l);
    const id = `${category}|${work}`;
    const existing = works.get(id);
    if (existing) {
      existing.refs.push(l.sourceRef);
      continue;
    }
    const dates: number[] | undefined = Array.isArray(l.compDate) ? l.compDate : undefined;
    works.set(id, {
      work,
      work_he,
      category,
      era: eraOf(dates?.[0], category),
      written: dates ? (dates[0] === dates[1] || dates.length === 1 ? `${dates[0]}` : `${dates[0]}–${dates[1]}`) : null,
      refs: [l.sourceRef],
      he_ref: l.sourceHeRef ?? "",
      url: sefariaUrl(l.sourceRef),
    });
  }
  const order = commentaryFirst ? ["Commentary", ...CATEGORY_ORDER.filter((c) => c !== "Commentary")] : CATEGORY_ORDER;
  const bavliFirst = (s: CitingSource) => (s.category === "Talmud" && s.work.startsWith("Jerusalem") ? 1 : 0);
  return [...works.values()].sort(
    (a, b) =>
      rank(order, a.category) - rank(order, b.category) ||
      bavliFirst(a) - bavliFirst(b) ||
      rank(ERA_ORDER, a.era) - rank(ERA_ORDER, b.era) ||
      (parseInt(a.written ?? "9999") || 9999) - (parseInt(b.written ?? "9999") || 9999) ||
      b.refs.length - a.refs.length,
  );
}

/** Hebrew and English text of one passage, shortened. */
export async function passageText(fetcher: typeof fetch, ref: string, max = 600): Promise<{ he: string; en?: string }> {
  const j = await getJson(fetcher, `/api/v3/texts/${encodeURIComponent(ref.replace(/ /g, "_"))}?version=hebrew&version=english`);
  const heV = j.versions?.find((v: any) => v.language === "he");
  const enV = j.versions?.find((v: any) => v.language === "en");
  const out: { he: string; en?: string } = { he: plain(heV?.text, max) };
  if (enV?.text && plain(enV.text)) out.en = plain(enV.text, max);
  return out;
}

export async function citingSources(
  fetcher: typeof fetch,
  book: Book,
  chapter: number,
  verse: number,
  opts: { category: string | null; era: string | null; limit: number; offset: number; excerpts: number },
) {
  const links = await getJson(fetcher, `/api/links/${sefariaRef(book, chapter, verse)}?with_text=0&with_sheet_links=0`);
  if (!Array.isArray(links)) throw new SourceError("Sefaria returned no sources");
  const all = groupLinks(links, !!opts.era && !["Tannaim", "Amoraim", "Chazal"].includes(opts.era));
  const summary: Record<string, Record<string, number>> = {};
  for (const s of all) {
    summary[s.category] ??= {};
    summary[s.category][s.era] = (summary[s.category][s.era] ?? 0) + 1;
  }
  const chazal = ["Tannaim", "Amoraim"];
  const filtered = all.filter(
    (s) =>
      (!opts.category || s.category === opts.category) &&
      (!opts.era || (opts.era === "Chazal" ? chazal.includes(s.era) : s.era === opts.era)),
  );
  const page = filtered.slice(opts.offset, opts.offset + opts.limit);
  // Fetch the text of the first few, in parallel.
  await Promise.all(
    page.slice(0, opts.excerpts).map(async (s) => {
      try {
        s.excerpt = await passageText(fetcher, s.refs[0], 500);
      } catch {
        // leave without an excerpt
      }
    }),
  );
  return {
    works_citing_verse: all.length,
    by_category_and_era: summary,
    total: filtered.length,
    offset: opts.offset,
    sources: page.map((s) => ({ ...s, refs: s.refs.slice(0, 10), more_refs: Math.max(0, s.refs.length - 10) })),
  };
}

/** What one commentator (Rashi, Ramban, Ibn Ezra …) says on a verse, in Hebrew and, where available, English. */
export async function commentary(fetcher: typeof fetch, book: Book, chapter: number, verse: number, commentator: string) {
  const links = await getJson(fetcher, `/api/links/${sefariaRef(book, chapter, verse)}?with_text=0&with_sheet_links=0`);
  if (!Array.isArray(links)) throw new SourceError("Sefaria returned no sources");
  const want = commentator.toLowerCase().replace(/[^a-z\u05D0-\u05EA]/g, "");
  const works = groupLinks(links);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z\u05D0-\u05EA]/g, "");
  const found =
    works.find((w) => norm(w.work) === want || norm(w.work_he) === want) ??
    works.find((w) => norm(w.work).startsWith(want) || norm(w.work_he).startsWith(want)) ??
    works.find((w) => norm(w.work).includes(want));
  if (!found) {
    const commentators = works.filter((w) => w.category === "Commentary").map((w) => w.work);
    return { found: false as const, commentator, available_commentaries: commentators.slice(0, 60) };
  }
  const refs = found.refs.slice(0, 8);
  const passages = await Promise.all(
    refs.map(async (ref) => ({ ref, url: sefariaUrl(ref), ...(await passageText(fetcher, ref, 3000).catch(() => ({ he: "" }))) })),
  );
  return {
    found: true as const,
    work: found.work,
    work_he: found.work_he,
    category: found.category,
    era: found.era,
    written: found.written,
    passages,
    more_passages: Math.max(0, found.refs.length - refs.length),
  };
}
