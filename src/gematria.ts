// Core gematria calculations. Pure functions, no I/O.

interface LetterInfo {
  name: string;
  ordinal: number; // position in the alef-bet, 1..22 (finals share their base letter's position)
  standard: number; // mispar hechrechi
  gadol: number; // mispar gadol (final letters 500..900)
}

const LETTERS: Record<string, LetterInfo> = {
  "א": { name: "alef", ordinal: 1, standard: 1, gadol: 1 },
  "ב": { name: "bet", ordinal: 2, standard: 2, gadol: 2 },
  "ג": { name: "gimel", ordinal: 3, standard: 3, gadol: 3 },
  "ד": { name: "dalet", ordinal: 4, standard: 4, gadol: 4 },
  "ה": { name: "he", ordinal: 5, standard: 5, gadol: 5 },
  "ו": { name: "vav", ordinal: 6, standard: 6, gadol: 6 },
  "ז": { name: "zayin", ordinal: 7, standard: 7, gadol: 7 },
  "ח": { name: "chet", ordinal: 8, standard: 8, gadol: 8 },
  "ט": { name: "tet", ordinal: 9, standard: 9, gadol: 9 },
  "י": { name: "yod", ordinal: 10, standard: 10, gadol: 10 },
  "כ": { name: "kaf", ordinal: 11, standard: 20, gadol: 20 },
  "ך": { name: "final kaf", ordinal: 11, standard: 20, gadol: 500 },
  "ל": { name: "lamed", ordinal: 12, standard: 30, gadol: 30 },
  "מ": { name: "mem", ordinal: 13, standard: 40, gadol: 40 },
  "ם": { name: "final mem", ordinal: 13, standard: 40, gadol: 600 },
  "נ": { name: "nun", ordinal: 14, standard: 50, gadol: 50 },
  "ן": { name: "final nun", ordinal: 14, standard: 50, gadol: 700 },
  "ס": { name: "samekh", ordinal: 15, standard: 60, gadol: 60 },
  "ע": { name: "ayin", ordinal: 16, standard: 70, gadol: 70 },
  "פ": { name: "pe", ordinal: 17, standard: 80, gadol: 80 },
  "ף": { name: "final pe", ordinal: 17, standard: 80, gadol: 800 },
  "צ": { name: "tsadi", ordinal: 18, standard: 90, gadol: 90 },
  "ץ": { name: "final tsadi", ordinal: 18, standard: 90, gadol: 900 },
  "ק": { name: "qof", ordinal: 19, standard: 100, gadol: 100 },
  "ר": { name: "resh", ordinal: 20, standard: 200, gadol: 200 },
  "ש": { name: "shin", ordinal: 21, standard: 300, gadol: 300 },
  "ת": { name: "tav", ordinal: 22, standard: 400, gadol: 400 },
};

// Base (non-final) letters indexed by ordinal - 1, used for the ciphers.
const BASE_LETTERS = "אבגדהוזחטיכלמנסעפצקרשת";

// Each letter spelled out as its name, for mispar ha-milui.
export const MILUI: Record<string, string> = {
  "א": "אלף", "ב": "בית", "ג": "גימל", "ד": "דלת", "ה": "הא", "ו": "ויו", "ז": "זין", "ח": "חית", "ט": "טית",
  "י": "יוד", "כ": "כף", "ל": "למד", "מ": "מם", "נ": "נון", "ס": "סמך", "ע": "עין", "פ": "פא", "צ": "צדי",
  "ק": "קוף", "ר": "ריש", "ש": "שין", "ת": "תו",
};

export const METHODS = {
  standard: "Mispar Hechrechi: standard values (א=1 … י=10 … ק=100 … ת=400); final letters count like their regular forms.",
  gadol: "Mispar Gadol: like standard, but final letters ך ם ן ף ץ are 500, 600, 700, 800, 900.",
  katan: "Mispar Katan: each letter's value with the zeros dropped (י=1, ק=1, ש=3), summed.",
  ordinal: "Mispar Siduri: each letter's position in the alef-bet (א=1 … ת=22).",
  kolel: "Im HaKolel: the standard value plus 1 for the word as a whole.",
  kadmi: "Mispar Kadmi (triangular): each letter is worth the sum of all letters up to it (א=1, ב=3, ג=6 … ת=1495).",
  perati: "Mispar Perati / HaMeruba: each letter's standard value squared, summed (ב=4, י=100, ת=160000).",
  milui: "Mispar HaMilui: each letter spelled out as its name and counted (א=אלף=111, ב=בית=412). Spellings: " +
    "הא, ויו, פא, תו.",
  atbash: "Atbash cipher: each letter replaced by its mirror (א↔ת, ב↔ש, ג↔ר …); the value is that of the new text.",
  albam: "Albam cipher: the alef-bet split in two halves that swap (א↔ל, ב↔מ, ג↔נ … כ↔ת).",
  avgad: "Avgad cipher: each letter replaced by the next one (א→ב, ב→ג … ת→א).",
  english_ordinal: "English ordinal (for Latin letters only): A=1 … Z=26. See /english for full English gematria.",
} as const;

export type Method = keyof typeof METHODS;

export interface LetterBreakdown {
  char: string;
  name: string;
  standard: number;
  gadol: number;
  katan: number;
  ordinal: number;
  milui: string; // the letter spelled out
  atbash: string; // the mirror letter
}

export interface Values {
  standard: number;
  gadol: number;
  katan: number;
  ordinal: number;
  kolel: number;
  kadmi: number;
  perati: number;
  milui: number;
}

export const VALUE_METHODS = ["standard", "gadol", "katan", "ordinal", "kolel", "kadmi", "perati", "milui"] as const;

export interface GematriaResult {
  input: string;
  hebrew_letters: string;
  values: Values;
  atbash: string;
  ciphers: Record<"atbash" | "albam" | "avgad", { text: string; value: number }>;
  english_ordinal: number | null;
  letters: LetterBreakdown[];
  words: { word: string; value: number }[];
  hebrew_numeral: string | null;
}

/** Remove niqqud, cantillation marks and other Hebrew points so only letters remain. */
export function stripMarks(text: string): string {
  return text.normalize("NFD").replace(/[\u0591-\u05C7]/g, "");
}

const TO_FINAL: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
const FROM_FINAL: Record<string, string> = Object.fromEntries(Object.entries(TO_FINAL).map(([a, b]) => [b, a]));

/** The regular (non-final) form of a letter. */
export const baseLetter = (ch: string) => FROM_FINAL[ch] ?? ch;

/** Replace each letter by map(ordinal) and give word-final letters their final form. */
function substitute(text: string, map: (ordinal: number) => number): string {
  const chars = [...stripMarks(text)].map((ch) => {
    const info = LETTERS[ch];
    return info ? BASE_LETTERS[map(info.ordinal) - 1] : ch;
  });
  return chars
    .map((ch, i) => {
      if (!LETTERS[ch]) return ch;
      const endsWord = !LETTERS[chars[i + 1]];
      return endsWord ? (TO_FINAL[ch] ?? ch) : (FROM_FINAL[ch] ?? ch);
    })
    .join("");
}

/**
 * Atbash cipher: replace each Hebrew letter with its mirror (א↔ת, ב↔ש, ג↔ר, …).
 * Other characters are kept. Letters that end a word take their final form, so ששך → בבל.
 */
export const atbash = (text: string) => substitute(text, (o) => 23 - o);
/** Albam cipher: א↔ל, ב↔מ … כ↔ת. */
export const albam = (text: string) => substitute(text, (o) => (o <= 11 ? o + 11 : o - 11));
/** Avgad cipher: each letter moves one forward, ת wraps to א. */
export const avgad = (text: string) => substitute(text, (o) => (o % 22) + 1);

const katanOf = (n: number) => ((n - 1) % 9) + 1;
const KADMI = (() => {
  const out: Record<number, number> = {};
  let acc = 0;
  for (let o = 1; o <= 22; o++) out[o] = acc += LETTERS[BASE_LETTERS[o - 1]].standard;
  return out;
})();

/** Standard value of Hebrew text (letters only, finals as regular letters). */
export function standardValue(text: string): number {
  let v = 0;
  for (const ch of stripMarks(text)) v += LETTERS[ch]?.standard ?? 0;
  return v;
}

export function calculate(text: string): GematriaResult {
  const clean = stripMarks(text);
  const letters: LetterBreakdown[] = [];
  let english = 0;
  let hasLatin = false;
  let kadmi = 0;
  let perati = 0;

  for (const ch of clean) {
    const info = LETTERS[ch];
    if (info) {
      const base = BASE_LETTERS[info.ordinal - 1];
      letters.push({
        char: ch,
        name: info.name,
        standard: info.standard,
        gadol: info.gadol,
        katan: katanOf(info.standard),
        ordinal: info.ordinal,
        milui: MILUI[base],
        atbash: BASE_LETTERS[22 - info.ordinal],
      });
      kadmi += KADMI[info.ordinal];
      perati += info.standard * info.standard;
      continue;
    }
    const code = ch.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) {
      hasLatin = true;
      english += code - 64;
    }
  }

  const sum = (k: "standard" | "gadol" | "katan" | "ordinal") => letters.reduce((acc, l) => acc + l[k], 0);
  const standard = sum("standard");
  const cipher = (f: (t: string) => string) => {
    const t = f(text);
    return { text: t, value: standardValue(t) };
  };
  const words = clean
    .replace(/\u05BE/g, " ")
    .split(/\s+/)
    .map((w) => [...w].filter((ch) => LETTERS[ch]).join(""))
    .filter(Boolean);
  const ciphers = { atbash: cipher(atbash), albam: cipher(albam), avgad: cipher(avgad) };
  return {
    input: text,
    hebrew_letters: letters.map((l) => l.char).join(""),
    values: {
      standard,
      gadol: sum("gadol"),
      katan: sum("katan"),
      ordinal: sum("ordinal"),
      kolel: standard > 0 ? standard + 1 : 0,
      kadmi,
      perati,
      milui: letters.reduce((acc, l) => acc + standardValue(l.milui), 0),
    },
    atbash: ciphers.atbash.text,
    ciphers,
    english_ordinal: hasLatin ? english : null,
    letters,
    words: words.length > 1 ? words.map((w) => ({ word: w, value: standardValue(w) })) : [],
    hebrew_numeral: standard > 0 && standard <= 999_999 ? toHebrewNumeral(standard) : null,
  };
}

const ONES = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"];
const HUNDREDS = ["", "ק", "ר", "ש", "ת"];

function under1000(n: number): string {
  let out = "";
  let h = Math.floor(n / 100);
  while (h >= 4) {
    out += "ת";
    h -= 4;
  }
  out += HUNDREDS[h];
  const rest = n % 100;
  // 15 and 16 are written ט״ו / ט״ז to avoid spelling the divine name.
  if (rest === 15) return out + "טו";
  if (rest === 16) return out + "טז";
  return out + TENS[Math.floor(rest / 10)] + ONES[rest % 10];
}

function punctuate(letters: string): string {
  const chars = [...letters];
  if (chars.length === 1) return chars[0] + "׳";
  return chars.slice(0, -1).join("") + "״" + chars[chars.length - 1];
}

/** Write a number (1..999,999) as a Hebrew numeral, e.g. 5786 → ה׳תשפ״ו. */
export function toHebrewNumeral(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999_999) {
    throw new RangeError("Number must be an integer between 1 and 999999");
  }
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (thousands > 0) parts.push(under1000(thousands) + "׳");
  if (rest > 0) parts.push(punctuate(under1000(rest)));
  return parts.join("");
}

/**
 * Reduce Hebrew text to the form stored in the index: consonants only, one space between words.
 * A maqaf separates words, as in the index.
 */
export function normalizeHebrew(text: string): string {
  return stripMarks(text.replace(/\u05BE/g, " "))
    .split(/\s+/)
    .map((w) => [...w].filter((ch) => LETTERS[ch]).join(""))
    .filter(Boolean)
    .join(" ");
}
