import { describe, expect, it } from "vitest";
import { calculate, toHebrewNumeral } from "../src/gematria";

describe("calculate", () => {
  it("computes standard values", () => {
    expect(calculate("שלום").values.standard).toBe(376);
    expect(calculate("חי").values.standard).toBe(18);
    expect(calculate("אמת").values.standard).toBe(441);
  });
  it("computes gadol, katan, ordinal", () => {
    const r = calculate("שלום");
    expect(r.values.gadol).toBe(936); // ם = 600
    expect(r.values.katan).toBe(3 + 3 + 6 + 4);
    expect(r.values.ordinal).toBe(21 + 12 + 6 + 13);
  });
  it("applies the atbash cipher as letter substitution", () => {
    expect(calculate("ששך").atbash).toBe("בבל");
    expect(calculate("לב קמי").atbash).toBe("כש דים");
    expect(calculate("אב").letters.map((l) => l.atbash)).toEqual(["ת", "ש"]);
  });
  it("ignores niqqud and non-letters", () => {
    expect(calculate("שָׁלוֹם!").values.standard).toBe(376);
    expect(calculate("בְּרֵאשִׁית").values.standard).toBe(913);
  });
  it("gives English ordinal for Latin text", () => {
    expect(calculate("abc").english_ordinal).toBe(6);
    expect(calculate("שלום").english_ordinal).toBeNull();
  });
});

describe("toHebrewNumeral", () => {
  it.each([
    [1, "א׳"],
    [15, "ט״ו"],
    [16, "ט״ז"],
    [18, "י״ח"],
    [376, "שע״ו"],
    [913, "תתקי״ג"],
    [5786, "ה׳תשפ״ו"],
    [5000, "ה׳"],
  ])("%i → %s", (n, s) => expect(toHebrewNumeral(n)).toBe(s));
});

import { transliterate } from "../src/transliterate";

describe("transliterate", () => {
  it.each([
    ["Daniel", "דניאל"],
    ["James", "ג׳יימס"],
    ["Anthropic", "אנת׳רופיק"],
    ["Christopher", "כריסטופר"],
    ["Kevin", "קווין"],
    ["Steve", "סטיב"],
    ["Maltz", "מלץ"],
    ["Noah", "נואה"],
    ["Rich", "ריץ׳"],
    ["hello world", "הלו וורלד"],
    ["New York", "ניו יורק"],
  ])("%s → %s", (en, he) => expect(transliterate(en)).toBe(he));

  it("keeps Hebrew and punctuation as is", () => {
    expect(transliterate("שלום, Dan!")).toBe("שלום, דן!");
  });
});
