import { describe, expect, it } from "vitest";
import { findBook } from "../src/books";
import { birthday, findParsha, parseCivilDate, parshaForDate, toHDate } from "../src/calendar";
import { englishGematria } from "../src/english";
import { solveEquation } from "../src/equation";
import { albam, avgad, calculate } from "../src/gematria";
import { findEls, findPhrases, letterCounts } from "../src/letters";
import { numberProfile } from "../src/numbers";
import { eraOf, groupLinks, plain, sefariaRef } from "../src/sefaria";
import { transliterate } from "../src/transliterate";

describe("more Hebrew methods", () => {
  it("computes kolel, kadmi, perati and milui", () => {
    const v = calculate("אב").values;
    expect(v.kolel).toBe(4);
    expect(v.kadmi).toBe(1 + 3);
    expect(v.perati).toBe(1 + 4);
    expect(v.milui).toBe(111 + 412); // אלף + בית
  });
  it("gives final forms at word end in ciphers", () => {
    expect(albam("אב")).toBe("לם");
    expect(avgad("את")).toBe("בא");
  });
});

describe("English gematria", () => {
  it("continues the Hebrew pattern", () => {
    const e = englishGematria("a j s z");
    expect(e.letters.map((l) => l.standard)).toEqual([1, 10, 100, 800]);
    expect(englishGematria("abc").values.standard).toBe(6);
    expect(englishGematria("Avi").values.standard).toBe(1 + 400 + 9);
  });
  it("has the ciphers", () => {
    const e = englishGematria("Hello");
    expect(e.ciphers.atbash.text).toBe("Svool");
    expect(e.ciphers.albam.text).toBe("Uryyb"); // ROT13
    expect(e.ciphers.avgad.text).toBe("Ifmmp");
  });
});

describe("names", () => {
  it("uses conventional spellings of Jewish names", () => {
    expect(transliterate("Sarah")).toBe("שרה");
    expect(transliterate("David Cohen")).toBe("דוד כהן");
    expect(transliterate("Michael")).toBe("מיכאל");
    expect(transliterate("James")).toBe("ג׳יימס"); // by sound
  });
});

describe("number profile", () => {
  it("describes numbers", () => {
    const p = numberProfile(613);
    expect(p.prime).toBe(true);
    expect(p.hebrew_numeral).toBe("תרי״ג");
    expect(numberProfile(36).facts).toEqual(expect.arrayContaining(["36 = 6²", "36 is triangular: 1 + 2 + … + 8", "36 = 2 × 18 (חי)"]));
    expect(numberProfile(787).as_hebrew_year?.hebrew_year).toBe(5787);
    expect(numberProfile(28).facts).toContain("28 is a perfect number");
  });
});

describe("equations", () => {
  it("solves for ?", () => {
    expect(solveEquation("משה + ? = 700").unknown).toBe(355);
    expect(solveEquation("? - 10 = אמת").unknown).toBe(451);
    expect(solveEquation("2 * ? = 52").unknown).toBe(26);
  });
  it("evaluates and compares", () => {
    expect(solveEquation("דוד + שרה")).toMatchObject({ result: 519 });
    expect(solveEquation("יין = סוד")).toMatchObject({ equal: true });
  });
  it("rejects nonsense", () => {
    expect(() => solveEquation("? * ? = 4")).toThrow();
    expect(() => solveEquation("משה + ?")).toThrow();
  });
});

describe("calendar", () => {
  it("finds parshiyot by any spelling", () => {
    expect(findParsha("Shemos")?.ref).toBe("Exodus 1:1-6:1");
    expect(findParsha("Ki Sisa")?.name).toBe("Ki Tisa");
    expect(findParsha("פרשת וישלח")?.name).toBe("Vayishlach");
    expect(findParsha("Vayakhel Pekudei")?.ref).toBe("Exodus 35:1-40:38");
    expect(findParsha("nothing")).toBeNull();
  });
  it("gives the parsha for a date and a bar mitzvah", () => {
    expect(parshaForDate(toHDate(parseCivilDate("2026-12-31"))).parsha?.name).toBe("Shemot");
    const b = birthday(parseCivilDate("2014-03-05"), {});
    expect(b.born.hebrew_date).toBe("3 Adar II 5774");
    expect(b.hebrew_birthday.date).toBe("2027-03-12");
  });
  it("rejects bad dates", () => {
    expect(() => parseCivilDate("2026-02-30")).toThrow();
    expect(() => parseCivilDate("tomorrow")).toThrow();
  });
});

describe("letters", () => {
  it("finds the classic תורה at skip 50 from the first ת of Genesis", () => {
    const r = findEls("תורה", { book: findBook("Genesis")! }, { minSkip: 50, maxSkip: 50, fromFirstLetter: true, limit: 5 });
    expect(r.total_found).toBe(1);
    expect(r.results[0].letters.map((l) => l.ref)).toEqual(["Genesis 1:1", "Genesis 1:2", "Genesis 1:4", "Genesis 1:5"]);
  });
  it("searches both directions and reports where to continue", () => {
    const r = findEls("אברהם", { section: "torah" }, { minSkip: 2, maxSkip: 5000, fromFirstLetter: false, limit: 5, budget: 200_000 });
    expect(r.complete).toBe(false);
    expect(r.next_min_skip).toBe(r.skips_searched[1] + 1);
    expect(r.results.every((x) => x.letters.map((l) => l.letter).join("") === "אברהמ")).toBe(true);
  });
  it("finds longer phrases with a value", () => {
    const r = findPhrases(2701, { book: findBook("Genesis")! }, { minWords: 7, maxWords: 7, crossVerses: false, limit: 1, offset: 0 });
    expect(r.phrases[0]).toMatchObject({ text: "בראשית ברא אלהים את השמים ואת הארץ", ref: "Genesis 1:1", word: 1 });
  });
  it("counts letters", () => {
    const c = letterCounts({ book: findBook("Genesis")! });
    expect(c.verses).toBe(1533);
    expect(c.letters).toBeGreaterThan(78000);
  });
});

describe("Sefaria", () => {
  it("builds references", () => {
    expect(sefariaRef(findBook("1 Samuel")!, 3, 5)).toBe("I_Samuel.3.5");
    expect(sefariaRef(findBook("Song of Songs")!, 1)).toBe("Song_of_Songs.1");
  });
  it("classifies eras", () => {
    expect(eraOf(1090, "Commentary")).toBe("Rishonim");
    expect(eraOf(450, "Talmud")).toBe("Amoraim");
    expect(eraOf(1740, "Commentary")).toBe("Acharonim");
  });
  it("groups links by work, Gemara first", () => {
    const links = [
      { sourceRef: "Rashi on Exodus 20:8:1", category: "Commentary", collectiveTitle: { en: "Rashi", he: "רש\"י" }, compDate: [1075, 1105] },
      { sourceRef: "Rashi on Exodus 20:8:2", category: "Commentary", collectiveTitle: { en: "Rashi", he: "רש\"י" }, compDate: [1075, 1105] },
      { sourceRef: "Shabbat 86b:5", category: "Talmud", collectiveTitle: { en: "Shabbat", he: "שבת" }, compDate: [450, 550] },
    ];
    const g = groupLinks(links);
    expect(g.map((x) => x.work)).toEqual(["Talmud Bavli Shabbat", "Rashi"]);
    expect(g[1].refs).toHaveLength(2);
  });
  it("strips HTML and footnotes", () => {
    expect(plain('<b>זכור</b> את<sup>1</sup><i class="footnote">note</i> יום')).toBe("זכור את יום");
  });
});
