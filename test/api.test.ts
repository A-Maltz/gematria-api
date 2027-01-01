import { describe, expect, it } from "vitest";
import { parseRef, parseScope } from "../src/books";
import type { Query } from "../src/db";
import { normalizeHebrew } from "../src/gematria";
import { handle, interpretQuery } from "../src/app";

const env = { API_KEY: "MCON_368", DATABASE_URL: "" };
const AUTH = { Authorization: "Bearer MCON_368" };

// A fake database that records each query and returns canned rows.
function fakeDb(rows: Record<string, any>[] = []) {
  const calls: { text: string; params: unknown[] }[] = [];
  const q: Query = async (text, params) => {
    calls.push({ text, params });
    return rows;
  };
  return { q, calls };
}

const get = (path: string, headers: Record<string, string> = AUTH, q = fakeDb().q) =>
  handle(new Request("https://api.test" + path, { headers }), env, q);

describe("auth", () => {
  it("rejects requests without the key", async () => {
    const cases: Record<string, string>[] = [{}, { Authorization: "Bearer wrong" }, { Authorization: "MCON_368" }];
    for (const headers of cases) {
      const res = await get("/gematria?text=" + encodeURIComponent("שלום"), headers);
      expect(res.status).toBe(401);
    }
    expect((await get("/", {})).status).toBe(401);
    expect((await get("/nope", {})).status).toBe(401);
    expect((await handle(new Request("https://api.test/search", { method: "OPTIONS" }), env, fakeDb().q)).status).toBe(401);
  });
  it("accepts the key", async () => {
    expect((await get("/gematria?text=" + encodeURIComponent("שלום"))).status).toBe(200);
  });
});

describe("interpretQuery", () => {
  it("reads numbers, Hebrew and English", () => {
    expect(interpretQuery("1,000")).toEqual({ type: "number", value: 1000 });
    expect(interpretQuery("משֶׁה")).toMatchObject({ type: "hebrew", hebrew: "משה", value: 345 });
    expect(interpretQuery("Dan")).toMatchObject({ type: "english", hebrew: "דן", value: 54 });
  });
  it("treats a maqaf as a word break", () => {
    expect(normalizeHebrew("עַל־פְּנֵי")).toBe("על פני");
  });
});

describe("search", () => {
  it("queries the value, excludes the query text and applies filters", async () => {
    const db = fakeDb([
      { occurrences: 3, total: 1, text: "השם", pointed: "הַשֵּׁם", word_count: 1, is_verse: false,
        book: "Leviticus", book_he: "ויקרא", chapter: 24, verse: 11, word_start: 4 },
    ]);
    const res = await get("/search?q=" + encodeURIComponent("משה") + "&scope=torah&kind=word", AUTH, db.q);
    const body: any = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ value: 345, hebrew: "משה", total_matches: 1, scope: "torah" });
    expect(body.matches[0]).toMatchObject({ text: "השם", kind: "word", occurrences: 3, source: { ref: "Leviticus 24:11", word: 4 } });
    expect(db.calls[0].params).toEqual([345, "משה", "torah", 20, 0]);
    expect(db.calls[0].text).toContain("word_count = 1");
  });
  it("searches a number without excluding anything", async () => {
    const db = fakeDb();
    await get("/search?q=26", AUTH, db.q);
    expect(db.calls[0].params).toEqual([26, "", 20, 0]);
  });
  it("accepts POST and the path form", async () => {
    const db = fakeDb();
    const res = await handle(
      new Request("https://api.test/search", { method: "POST", headers: AUTH, body: JSON.stringify({ q: "26", limit: 5 }) }),
      env,
      db.q,
    );
    expect(res.status).toBe(200);
    expect(db.calls[0].params).toEqual([26, "", 5, 0]);
    expect((await get("/search/" + encodeURIComponent("משה"))).status).toBe(200);
  });
  it("validates input", async () => {
    expect((await get("/search")).status).toBe(400);
    expect((await get("/search?q=26&limit=50")).status).toBe(400);
    expect((await get("/search?q=26&scope=nowhere")).status).toBe(400);
    expect((await get("/search?q=26&kind=book")).status).toBe(400);
  });
  it("reports database failures as 502", async () => {
    const res = await get("/search?q=26", AUTH, async () => {
      throw new Error("down");
    });
    expect(res.status).toBe(502);
  });
});

describe("references", () => {
  it.each([
    ["Genesis 1:1", "Genesis", 1, 1],
    ["gen 1 1", "Genesis", 1, 1],
    ["1 Kings 3:5", "1 Kings", 3, 5],
    ["II Kings 2:11", "2 Kings", 2, 11],
    ["Psalms 119", "Psalms", 119, null],
    ["בראשית א:א", "Genesis", 1, 1],
    ["תהלים קיט", "Psalms", 119, null],
    ["Song of Songs 2:3", "Song of Songs", 2, 3],
  ])("%s", (ref, book, chapter, verse) => {
    expect(parseRef(ref)).toMatchObject({ book: { name: book }, chapter, verse });
  });
  it("rejects nonsense", () => {
    expect(parseRef("Hello 1:1")).toBeNull();
    expect(parseRef("Genesis")).toBeNull();
  });
  it("parses scopes", () => {
    expect(parseScope("Torah")).toEqual({ section: "torah" });
    expect(parseScope("תהלים")).toMatchObject({ book: { name: "Psalms" } });
    expect(parseScope("Atlantis")).toBeNull();
  });
});

describe("other endpoints", () => {
  it("compares texts", async () => {
    const res: any = await (await get("/compare?texts=" + encodeURIComponent("יין") + "&texts=" + encodeURIComponent("סוד"))).json();
    expect(res.equal_in).toContain("standard");
  });
  it("transliterates", async () => {
    const res: any = await (await get("/transliterate?text=Dan")).json();
    expect(res).toMatchObject({ hebrew: "דן", gematria: { standard: 54 } });
  });
  it("writes Hebrew numerals", async () => {
    const res: any = await (await get("/hebrew-numeral?n=5786")).json();
    expect(res.hebrew).toBe("ה׳תשפ״ו");
  });
  it("404s unknown paths", async () => {
    expect((await get("/nope")).status).toBe(404);
  });
});

describe("Part 4 endpoints", () => {
  const call = (path: string, q = fakeDb().q, fetcher: typeof fetch = fetch, init: RequestInit = {}) =>
    handle(new Request("https://api.test" + path, { ...init, headers: { ...AUTH, ...(init.headers ?? {}) } }), env, q, fetcher);

  it("searches inside a parsha", async () => {
    const db = fakeDb();
    const res = await call("/search?q=26&scope=" + encodeURIComponent("parsha Vayechi"), db.q);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).scope).toContain("Parashat Vayechi");
    expect(db.calls[0].params).toEqual(expect.arrayContaining([1, 47, 28, 50, 26]));
  });

  it("finds verses for a name by first and last letter", async () => {
    const db = fakeDb();
    await call("/name-verses?name=" + encodeURIComponent("אברהם"), db.q);
    expect(db.calls[0].params.slice(0, 3)).toEqual(["א%", ["מ", "ם"], "אברהם"]);
  });

  it("builds a roshei teivot pattern from letters only", async () => {
    const db = fakeDb();
    await call("/acrostic?text=" + encodeURIComponent("שלום"), db.q);
    expect(db.calls[0].params[0]).toBe("(^| )ש\\S* ל\\S* ו\\S* מ\\S*( |$)");
  });

  it("solves equations and rejects bad ones", async () => {
    const ok: any = await (await call("/equation?expr=" + encodeURIComponent("משה + ? = 700"))).json();
    expect(ok.unknown).toBe(355);
    expect((await call("/equation?expr=" + encodeURIComponent("? * ? = 4"))).status).toBe(400);
  });

  it("finds Torah codes without the database", async () => {
    const r: any = await (await call("/torah-codes?term=" + encodeURIComponent("תורה") + "&scope=Genesis&skip=50&from_first_letter=true")).json();
    expect(r.total_found).toBe(1);
  });

  it("gets sources from Sefaria and reports outages", async () => {
    const links = [{ sourceRef: "Shabbat 86b:5", category: "Talmud", collectiveTitle: { en: "Shabbat", he: "שבת" }, compDate: [450, 550] }];
    const seen: string[] = [];
    const sefaria = (async (url: string) => {
      seen.push(url);
      if (url.includes("/api/links/")) return Response.json(links);
      return Response.json({ versions: [{ language: "he", text: "זכור" }, { language: "en", text: "Remember" }] });
    }) as unknown as typeof fetch;
    const r: any = await (await call("/sources?ref=Exodus 20:8&category=gemara", fakeDb().q, sefaria)).json();
    expect(seen[0]).toContain("/api/links/Exodus.20.8");
    expect(r.sources[0]).toMatchObject({ work: "Talmud Bavli Shabbat", era: "Amoraim", excerpt: { he: "זכור", en: "Remember" } });
    const down = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect((await call("/sources?ref=Exodus 20:8", fakeDb().q, down)).status).toBe(502);
    expect((await call("/sources?ref=Exodus 20:8&era=nope")).status).toBe(400);
  });

  it("gives the Hebrew date and parsha", async () => {
    const r: any = await (await call("/date?date=2026-12-31")).json();
    expect(r.hebrew_date).toBe("21 Tevet 5787");
    expect(r.this_week.parsha.name).toBe("Shemot");
    expect(r.year_gematria.value).toBe(787);
    expect((await call("/date?date=2026-13-01")).status).toBe(400);
  });
});

describe("roots", () => {
  const call = (path: string, q: Query) => handle(new Request("https://api.test" + path, { headers: AUTH }), env, q);
  it("looks up a word's root and its family", async () => {
    const db = fakeDb([{ lemma: "7225", lemma_he: "ראשית", root: "ראש", root_listed: true, pos: "N", gloss: "beginning", occurrences: 5, text: "ראש", first: 1001001 }]);
    const r: any = await (await call("/root?word=" + encodeURIComponent("בְּרֵאשִׁית"), db.q)).json();
    expect(db.calls[0].params).toEqual(["בראשית"]);
    expect(r.readings[0]).toMatchObject({ dictionary_form: "ראשית", root: "ראש", part_of_speech: "noun" });
    expect(r.root.value).toBe(501);
    expect(r.root.common_forms[0].first).toBe("Genesis 1:1");
  });
  it("matches roots with or without a final letter", async () => {
    const db = fakeDb([{ occurrences: 1, forms: 1, listed: true }]);
    await call("/root?root=" + encodeURIComponent("שלם"), db.q);
    expect(db.calls[0].params[0]).toEqual(["שלמ", "שלם"]);
  });
});
