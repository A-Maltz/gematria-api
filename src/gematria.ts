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

// Base (non-final) letters indexed by ordinal - 1, used for atbash.
const BASE_LETTERS = "אבגדהוזחטיכלמנסעפצקרשת";

export const METHODS = {
  standard: "Mispar Hechrechi: standard values (א=1 … י=10 … ק=100 … ת=400); final letters count like their regular forms.",
  gadol: "Mispar Gadol: like standard, but final letters ך ם ן ף ץ are 500, 600, 700, 800, 900.",
  katan: "Mispar Katan: each letter's value with the zeros dropped (י=1, ק=1, ש=3), summed.",
  ordinal: "Mispar Siduri: each letter's position in the alef-bet (א=1 … ת=22).",
  english_ordinal: "English ordinal (for Latin letters only): A=1 … Z=26.",
} as const;

export type Method = keyof typeof METHODS;

export interface LetterBreakdown {
  char: string;
  name: string;
  standard: number;
  gadol: number;
  katan: number;
  ordinal: number;
  atbash: string; // the mirror letter
}

export interface GematriaResult {
  input: string;
  hebrew_letters: string;
  values: {
    standard: number;
    gadol: number;
    katan: number;
    ordinal: number;
  };
  atbash: string;
  english_ordinal: number | null;
  letters: LetterBreakdown[];
  hebrew_numeral: string | null;
}

/** Remove niqqud, cantillation marks and other Hebrew points so only letters remain. */
export function stripMarks(text: string): string {
  return text.normalize("NFD").replace(/[\u0591-\u05C7]/g, "");
}

const TO_FINAL: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
const FROM_FINAL: Record<string, string> = Object.fromEntries(Object.entries(TO_FINAL).map(([a, b]) => [b, a]));

/**
 * Atbash cipher: replace each Hebrew letter with its mirror (א↔ת, ב↔ש, ג↔ר, …).
 * Other characters are kept. Letters that end a word take their final form, so ששך → בבל.
 */
export function atbash(text: string): string {
  const chars = [...stripMarks(text)].map((ch) => {
    const info = LETTERS[ch];
    return info ? BASE_LETTERS[22 - info.ordinal] : ch;
  });
  return chars
    .map((ch, i) => {
      if (!LETTERS[ch]) return ch;
      const endsWord = !LETTERS[chars[i + 1]];
      return endsWord ? (TO_FINAL[ch] ?? ch) : (FROM_FINAL[ch] ?? ch);
    })
    .join("");
}

const katanOf = (n: number) => ((n - 1) % 9) + 1;

export function calculate(text: string): GematriaResult {
  const clean = stripMarks(text);
  const letters: LetterBreakdown[] = [];
  let english = 0;
  let hasLatin = false;

  for (const ch of clean) {
    const info = LETTERS[ch];
    if (info) {
      letters.push({
        char: ch,
        name: info.name,
        standard: info.standard,
        gadol: info.gadol,
        katan: katanOf(info.standard),
        ordinal: info.ordinal,
        atbash: BASE_LETTERS[22 - info.ordinal],
      });
      continue;
    }
    const code = ch.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) {
      hasLatin = true;
      english += code - 64;
    }
  }

  const sum = (k: "standard" | "gadol" | "katan" | "ordinal") =>
    letters.reduce((acc, l) => acc + l[k], 0);

  const standard = sum("standard");
  return {
    input: text,
    hebrew_letters: letters.map((l) => l.char).join(""),
    values: {
      standard,
      gadol: sum("gadol"),
      katan: sum("katan"),
      ordinal: sum("ordinal"),
    },
    atbash: atbash(text),
    english_ordinal: hasLatin ? english : null,
    letters,
    hebrew_numeral: standard > 0 ? toHebrewNumeral(standard) : null,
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
