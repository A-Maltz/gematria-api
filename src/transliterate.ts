import { NAME_SPELLINGS } from "./names";
// Phonetic transliteration of English into Hebrew letters (not translation),
// following the conventions Israelis use for English names and words:
// most short vowels are left out, i → י, o/u → ו, a word-initial vowel takes א,
// and sounds Hebrew lacks get a geresh (ג׳ for j, צ׳ for ch, ת׳ for th).
// English spelling is ambiguous, so the result is a reasonable approximation.

const VOWELS = "aeiou";
const isVowel = (c: string | undefined) => !!c && VOWELS.includes(c);

const TO_FINAL: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };

// Consonant clusters, longest first. Values are the Hebrew spelling.
const CLUSTERS: [string, string][] = [
  ["tch", "צ׳"],
  ["chr", "כר"],
  ["chl", "כל"],
  ["igh", "יי"],
  ["sch", "סק"],
  ["sh", "ש"],
  ["ch", "צ׳"],
  ["th", "ת׳"],
  ["ph", "פ"],
  ["ck", "ק"],
  ["kh", "ח"],
  ["zh", "ז׳"],
  ["wh", "ו"],
  ["qu", "קו"],
  ["tz", "צ"],
  ["ts", "צ"],
];

// Vowel pairs that make one sound. Word-initially they get an א in front.
const VOWEL_PAIRS: [string, string][] = [
  ["ee", "י"],
  ["ea", "י"],
  ["oo", "ו"],
  ["ou", "ו"],
  ["oa", "ו"],
  ["au", "ו"],
  ["aw", "ו"],
  ["ai", "יי"],
  ["ay", "יי"],
  ["ei", "יי"],
  ["ey", "יי"],
  ["oi", "וי"],
  ["oy", "וי"],
  ["ew", "יו"],
  ["ow", "ו"],
];

const SINGLE: Record<string, string> = {
  b: "ב", d: "ד", f: "פ", g: "ג", j: "ג׳", k: "ק", l: "ל", m: "מ", n: "נ",
  p: "פ", q: "ק", r: "ר", s: "ס", t: "ט", v: "ו", w: "ו", x: "קס", y: "י", z: "ז",
};

function transliterateWord(word: string): string {
  const s = word.toLowerCase();
  const out: string[] = [];
  let i = 0;

  // Silent first letters: knife, write, gnome.
  if (/^(kn|wr|gn)/.test(s)) i = 1;

  while (i < s.length) {
    const c = s[i];
    const prev = s[i - 1];
    const next = s[i + 1];
    const atStart = i === 0;
    const atEnd = i === s.length - 1;

    // "gh" is silent except at the start of a word (ghost).
    if (c === "g" && next === "h") {
      if (atStart) out.push("ג");
      i += 2;
      continue;
    }

    const cluster = CLUSTERS.find(([en]) => s.startsWith(en, i));
    if (cluster) {
      out.push(cluster[1]);
      i += cluster[0].length;
      continue;
    }

    // "ea"/"oa" before a final h are two sounds: Leah → לאה, Noah → נואה.
    const pair = VOWEL_PAIRS.find(([en]) => s.startsWith(en, i) && !(en[1] === "a" && s[i + 2] === "h"));
    if (pair) {
      out.push((atStart ? "א" : "") + pair[1]);
      i += 2;
      continue;
    }

    if (isVowel(c)) {
      // Long vowel before consonant + silent e: James → ג׳יימס, Mike → מייק, Steve → סטיב.
      const magicE =
        (c === "a" || c === "i" || c === "e") &&
        !atStart &&
        next && !isVowel(next) && next !== "h" && next !== "r" &&
        s[i + 2] === "e" &&
        /^(|s|d)$/.test(s.slice(i + 3));
      if (magicE) out.push(c === "e" ? "י" : "יי");
      else if (c === "i") out.push(atStart ? "אי" : "י");
      else if (c === "o" || c === "u") out.push(atStart ? "או" : "ו");
      else if (atStart) out.push("א"); // a, e
      else if (isVowel(prev) || (prev === "y" && i > 1)) out.push("א"); // Daniel → דניאל, Ryan → ריאן
      else if (c === "a" && atEnd) out.push("ה"); // Sara → סרה
      else if (c === "e" && atEnd && ![...s.slice(0, -1)].some(isVowel)) out.push("י"); // me, she, the
      // otherwise a final e is silent
      // other a/e are left out, as in Hebrew spelling
      i += 1;
      continue;
    }

    if (c === "h") {
      // Silent after a vowel unless it ends the word after a/e: John → ג׳ון, Sarah → סרה.
      if (!isVowel(prev) || (atEnd && (prev === "a" || prev === "e"))) out.push("ה");
      i += 1;
      continue;
    }

    if (c === "y") {
      out.push("י");
      i += 1;
      continue;
    }

    // Doubled consonants are written once: Matt → מט.
    if (c === prev) {
      i += 1;
      continue;
    }

    // v/w in the middle of a word are written וו, a final v is ב: Kevin → קווין, Steve → סטיב.
    if ((c === "v" || c === "w") && !atStart) {
      const rest = s.slice(i + 1);
      if (c === "v" && (atEnd || rest === "e")) out.push("ב");
      else out.push("וו");
      i += 1;
      continue;
    }

    if (c === "c") out.push(next === "e" || next === "i" || next === "y" ? "ס" : "ק");
    else if (SINGLE[c]) out.push(SINGLE[c]);
    i += 1;
  }

  // Use the final form for the last letter of the word (a geresh may follow it).
  const joined = out.join("");
  return joined.replace(/([כמנפצ])(׳?)$/, (_, letter: string, geresh: string) => TO_FINAL[letter] + geresh);
}

/** Spell English text with Hebrew letters. Non-Latin characters are kept as they are. */
/**
 * Spell English in Hebrew letters. Common Jewish and biblical names and surnames use their conventional Hebrew
 * spelling (Sarah → שרה, Cohen → כהן); other words are spelled by sound.
 */
export function transliterate(text: string, bySoundOnly = false): string {
  return text.replace(/[A-Za-z']+/g, (w) => {
    const known = bySoundOnly ? undefined : NAME_SPELLINGS[w.toLowerCase()];
    return known ?? transliterateWord(w.replace(/'/g, ""));
  });
}

/** True when every English word is a name with a conventional Hebrew spelling (so nothing was guessed by sound). */
export function isKnownName(text: string): boolean {
  const words = text.match(/[A-Za-z']+/g) ?? [];
  return words.length > 0 && words.every((w) => NAME_SPELLINGS[w.toLowerCase()] !== undefined);
}
