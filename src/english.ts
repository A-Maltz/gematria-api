// English gematria on the Hebrew pattern: units, tens, hundreds, continued to the end of the alphabet.
//   a–i = 1–9, j–r = 10–90, s–z = 100–800
// with the same family of methods and ciphers as the Hebrew side. Pure functions, no I/O.

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

/** Standard value of the nth letter (0-based): 1..9, 10..90, 100..800. */
const standardOf = (i: number) => (i % 9 + 1) * 10 ** Math.floor(i / 9);

export const ENGLISH_METHODS = {
  standard: "Hebrew pattern continued: a–i = 1–9, j–r = 10–90, s–z = 100–800 (like א–ט, י–צ, ק–ת).",
  katan: "Reduced: each letter's standard value with the zeros dropped (a=1, j=1, s=1), summed.",
  ordinal: "Ordinal: a=1 … z=26.",
  reverse_ordinal: "Reverse ordinal: z=1 … a=26.",
  kolel: "Standard plus 1 for the word as a whole.",
  kadmi: "Triangular: each letter is worth the sum of all standard values up to it (a=1, b=3, c=6 …).",
  perati: "Squares: each letter's standard value squared, summed.",
  atbash: "Atbash: a↔z, b↔y, c↔x …; the value is the standard value of the new text.",
  albam: "Albam: the alphabet's halves swap, a↔n, b↔o … (the same as ROT13).",
  avgad: "Avgad: each letter becomes the next one, a→b … z→a.",
} as const;

export interface EnglishResult {
  input: string;
  letters_counted: string;
  values: { standard: number; katan: number; ordinal: number; reverse_ordinal: number; kolel: number; kadmi: number; perati: number };
  ciphers: Record<"atbash" | "albam" | "avgad", { text: string; value: number }>;
  letters: { char: string; standard: number; ordinal: number; atbash: string }[];
  words: { word: string; value: number }[];
}

const KADMI: number[] = [];
for (let i = 0, acc = 0; i < 26; i++) KADMI.push((acc += standardOf(i)));

function substitute(text: string, map: (i: number) => number): string {
  return [...text]
    .map((ch) => {
      const i = ALPHABET.indexOf(ch.toLowerCase());
      if (i < 0) return ch;
      const out = ALPHABET[map(i)];
      return ch === ch.toUpperCase() ? out.toUpperCase() : out;
    })
    .join("");
}

export const englishAtbash = (t: string) => substitute(t, (i) => 25 - i);
export const englishAlbam = (t: string) => substitute(t, (i) => (i + 13) % 26);
export const englishAvgad = (t: string) => substitute(t, (i) => (i + 1) % 26);

export function englishValue(text: string): number {
  let v = 0;
  for (const ch of text.toLowerCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i >= 0) v += standardOf(i);
  }
  return v;
}

export function englishGematria(text: string): EnglishResult {
  const letters: EnglishResult["letters"] = [];
  let katan = 0, ordinal = 0, reverse = 0, kadmi = 0, perati = 0;
  for (const ch of text.toLowerCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) continue;
    const v = standardOf(i);
    letters.push({ char: ch, standard: v, ordinal: i + 1, atbash: ALPHABET[25 - i] });
    katan += (i % 9) + 1;
    ordinal += i + 1;
    reverse += 26 - i;
    kadmi += KADMI[i];
    perati += v * v;
  }
  const standard = letters.reduce((a, l) => a + l.standard, 0);
  const cipher = (f: (t: string) => string) => {
    const t = f(text);
    return { text: t, value: englishValue(t) };
  };
  const words = text.split(/[^A-Za-z']+/).filter((w) => /[A-Za-z]/.test(w));
  return {
    input: text,
    letters_counted: letters.map((l) => l.char).join(""),
    values: { standard, katan, ordinal, reverse_ordinal: reverse, kolel: standard > 0 ? standard + 1 : 0, kadmi, perati },
    ciphers: { atbash: cipher(englishAtbash), albam: cipher(englishAlbam), avgad: cipher(englishAvgad) },
    letters,
    words: words.length > 1 ? words.map((w) => ({ word: w, value: englishValue(w) })) : [],
  };
}
