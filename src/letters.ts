// Letter-level tools over the bundled text of Tanach: equidistant letter sequences ("Torah codes") and phrases of
// any length with a given value. The text is parsed once per Worker instance.

import { BOOKS, type Book } from "./books";
import TEXT from "./data/tanach.js";
import type { Filters } from "./db";
import { baseLetter } from "./gematria";

const BASE = "אבגדהוזחטיכלמנסעפצקרשת";
const FINAL_CODES: Record<string, string> = { K: "ך", M: "ם", N: "ן", P: "ף", C: "ץ" };
const BASE_OF_FINAL: Record<string, number> = { K: 10, M: 12, N: 13, P: 16, C: 17 };
const VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400];

interface Corpus {
  book: Uint8Array;
  chapter: Uint16Array;
  verse: Uint16Array;
  letterStart: Int32Array; // index of each verse's first letter; length = verses + 1
  wordStart: Int32Array; // index of each verse's first word; length = verses + 1
  text: string[]; // encoded text of each verse
  letters: Uint8Array; // base letter codes 0..21, no spaces
  words: Int32Array; // standard value of every word
  positions: Int32Array[]; // for each letter code, every index where it appears (ascending)
}

let corpus: Corpus | null = null;

function load(): Corpus {
  if (corpus) return corpus;
  const lines = TEXT.split("\n");
  const n = lines.length;
  const c: Corpus = {
    book: new Uint8Array(n),
    chapter: new Uint16Array(n),
    verse: new Uint16Array(n),
    letterStart: new Int32Array(n + 1),
    wordStart: new Int32Array(n + 1),
    text: new Array(n),
    letters: new Uint8Array(1_250_000),
    words: new Int32Array(320_000),
    positions: [],
  };
  let li = 0, wi = 0;
  for (let i = 0; i < n; i++) {
    const line = lines[i];
    const a = line.indexOf(" "), b = line.indexOf(" ", a + 1), d = line.indexOf(" ", b + 1);
    c.book[i] = +line.slice(0, a);
    c.chapter[i] = +line.slice(a + 1, b);
    c.verse[i] = +line.slice(b + 1, d);
    const t = line.slice(d + 1);
    c.text[i] = t;
    c.letterStart[i] = li;
    c.wordStart[i] = wi;
    let wv = 0;
    for (let k = 0; k < t.length; k++) {
      const code = t.charCodeAt(k);
      if (code === 32) {
        c.words[wi++] = wv;
        wv = 0;
        continue;
      }
      const letter = code >= 97 ? code - 97 : BASE_OF_FINAL[t[k]];
      c.letters[li++] = letter;
      wv += VALUES[letter];
    }
    c.words[wi++] = wv;
  }
  c.letterStart[n] = li;
  c.wordStart[n] = wi;
  c.letters = c.letters.slice(0, li);
  c.words = c.words.slice(0, wi);
  const counts = new Int32Array(22);
  for (let i = 0; i < li; i++) counts[c.letters[i]]++;
  c.positions = Array.from({ length: 22 }, (_, x) => new Int32Array(counts[x]));
  const fill = new Int32Array(22);
  for (let i = 0; i < li; i++) {
    const x = c.letters[i];
    c.positions[x][fill[x]++] = i;
  }
  corpus = c;
  return c;
}

/** Decode a verse's stored text to Hebrew letters. */
const decode = (t: string) =>
  [...t].map((ch) => (ch === " " ? " " : FINAL_CODES[ch] ?? BASE[ch.charCodeAt(0) - 97])).join("");

const bookOf = (order: number): Book => BOOKS.find((b) => b.order === order)!;
const refOf = (c: Corpus, v: number) => `${bookOf(c.book[v]).name} ${c.chapter[v]}:${c.verse[v]}`;

/** The verses [start, end) a filter covers (the corpus is in canonical order, so every scope is contiguous). */
function verseSpan(c: Corpus, f: Filters): [number, number] {
  const inScope = (v: number) => {
    const bo = c.book[v];
    if (f.book && bo !== f.book.order) return false;
    if (f.section && bookOf(bo).section !== f.section) return false;
    if (f.range) {
      if (bo !== f.range.book.order) return false;
      const cv = c.chapter[v] * 1000 + c.verse[v];
      if (cv < f.range.from[0] * 1000 + f.range.from[1] || cv > f.range.to[0] * 1000 + f.range.to[1]) return false;
    }
    return true;
  };
  const n = c.book.length;
  let s = 0;
  while (s < n && !inScope(s)) s++;
  let e = s;
  while (e < n && inScope(e)) e++;
  return [s, e];
}

/** The verse containing a letter index (binary search). */
function verseAt(c: Corpus, letter: number, lo = 0, hi = c.book.length - 1): number {
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c.letterStart[mid] <= letter) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function corpusStats() {
  const c = load();
  return { verses: c.book.length, words: c.words.length, letters: c.letters.length };
}

// ---------------------------------------------------------------------------------------------
// Torah codes (equidistant letter sequences)

export interface ElsOptions {
  minSkip: number;
  maxSkip: number;
  fromFirstLetter: boolean; // only sequences that start at the first occurrence of the term's first letter
  startRef?: { book: Book; chapter: number; verse: number } | null; // with fromFirstLetter: start looking here
  limit: number;
  budget?: number; // letter comparisons allowed in one call
}

const toCodes = (term: string) =>
  [...term].filter((ch) => BASE.includes(baseLetter(ch))).map((ch) => BASE.indexOf(baseLetter(ch)));

export function findEls(term: string, f: Filters, o: ElsOptions) {
  const c = load();
  const codes = toCodes(term);
  const k = codes.length;
  const [vs, ve] = verseSpan(c, f);
  const L0 = c.letterStart[vs], L1 = c.letterStart[ve];
  const len = L1 - L0;
  const L = c.letters;
  const budget = o.budget ?? 4_000_000;

  // Letter frequencies in scope, for the anchor choice and the chance estimate.
  const freq = new Float64Array(22);
  for (let i = L0; i < L1; i++) freq[L[i]]++;
  const p = codes.map((x) => freq[x] / len);

  const found: { skip: number; start: number }[] = [];
  let total = 0;
  let searchedTo = o.maxSkip;
  const maxPossible = Math.floor((len - 1) / Math.max(1, k - 1));

  if (o.fromFirstLetter) {
    let from = L0;
    if (o.startRef) {
      const v = c.book.findIndex((b, i) => b === o.startRef!.book.order && c.chapter[i] === o.startRef!.chapter && c.verse[i] === o.startRef!.verse);
      if (v >= 0) from = Math.max(L0, c.letterStart[v]);
    }
    let s = from;
    while (s < L1 && L[s] !== codes[0]) s++;
    if (s < L1) {
      const hi = Math.min(o.maxSkip, Math.floor((L1 - 1 - s) / Math.max(1, k - 1)));
      for (let d = o.minSkip; d <= hi; d++) {
        let ok = true;
        for (let j = 1; j < k && ok; j++) ok = L[s + j * d] === codes[j];
        if (ok) {
          total++;
          if (found.length < o.limit) found.push({ skip: d, start: s });
        }
      }
    }
    searchedTo = Math.min(o.maxSkip, maxPossible);
  } else {
    // Anchor on the rarest letter of the term; for each skip and direction, test only sequences through it.
    let anchor = 0;
    for (let j = 1; j < k; j++) if (freq[codes[j]] < freq[codes[anchor]]) anchor = j;
    const all = c.positions[codes[anchor]];
    const lower = (x: number) => {
      let lo = 0, hi = all.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (all[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const inScope = lower(L1) - lower(L0);
    const affordable = Math.max(1, Math.floor(budget / Math.max(1, inScope * 2)));
    searchedTo = Math.min(o.maxSkip, o.minSkip + affordable - 1, maxPossible);
    const before = anchor, after = k - 1 - anchor;
    for (let d = o.minSkip; d <= searchedTo; d++) {
      for (let dir = 0; dir < 2; dir++) {
        const step = dir === 0 ? d : -d;
        // The anchor must leave room for the letters before and after it inside the scope.
        const lo = dir === 0 ? L0 + before * d : L0 + after * d;
        const hi = dir === 0 ? L1 - 1 - after * d : L1 - 1 - before * d;
        if (lo > hi) continue;
        for (let i = lower(lo), end = lower(hi + 1); i < end; i++) {
          const s = all[i] - anchor * step;
          let j = 0;
          for (; j < k; j++) if (j !== anchor && L[s + j * step] !== codes[j]) break;
          if (j === k) {
            total++;
            if (found.length < o.limit) found.push({ skip: step, start: s });
          }
        }
      }
    }
  }

  // Expected number by chance in this scope and range of skips (a shuffled text with the same letter counts).
  const prob = p.reduce((a, b) => a * b, 1);
  let expected = 0;
  if (!o.fromFirstLetter) {
    for (let d = o.minSkip; d <= searchedTo; d++) expected += 2 * Math.max(0, len - (k - 1) * d) * prob;
  } else {
    expected = (searchedTo - o.minSkip + 1) * p.slice(1).reduce((a, b) => a * b, 1);
  }

  return {
    term: codes.map((x) => BASE[x]).join(""),
    scope_letters: len,
    skips_searched: [o.minSkip, searchedTo],
    direction: o.fromFirstLetter ? "forward, from the first " + BASE[codes[0]] : "forward and backward",
    complete: searchedTo >= Math.min(o.maxSkip, maxPossible),
    next_min_skip: searchedTo < Math.min(o.maxSkip, maxPossible) ? searchedTo + 1 : null,
    total_found: total,
    expected_by_chance: Math.round(expected * 1000) / 1000,
    results: found.map(({ skip, start }) => {
      const idx = Array.from({ length: k }, (_, j) => start + j * skip);
      const verses = idx.map((i) => verseAt(c, i));
      const first = verses[0];
      return {
        skip,
        start_letter: start - L0 + 1,
        starts_in: refOf(c, first),
        ends_in: refOf(c, verses[verses.length - 1]),
        letters: idx.map((i, j) => ({
          letter: BASE[L[i]],
          ref: refOf(c, verses[j]),
          letter_in_verse: i - c.letterStart[verses[j]] + 1,
        })),
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Phrases of any length with a value

export function findPhrases(value: number, f: Filters, o: { minWords: number; maxWords: number; crossVerses: boolean; limit: number; offset: number }) {
  const c = load();
  const [vs, ve] = verseSpan(c, f);
  const W = c.words;
  // Map each word back to its verse and position for output.
  const results: { words: number; firstWord: number; v: number }[] = [];
  let total = 0;
  const scan = (w0: number, w1: number) => {
    // Two pointers: all word values are positive, so each window start has at most one matching end.
    let end = w0, sum = 0;
    for (let start = w0; start < w1; start++) {
      if (end < start) { end = start; sum = 0; }
      while (end < w1 && (sum < value || end - start < o.minWords) && end - start < o.maxWords) sum += W[end++];
      const n = end - start;
      if (sum === value && n >= o.minWords && n <= o.maxWords) {
        total++;
        if (total > o.offset && results.length < o.limit) results.push({ words: n, firstWord: start, v: -1 });
      }
      sum -= W[start];
    }
  };
  if (o.crossVerses) scan(c.wordStart[vs], c.wordStart[ve]);
  else for (let v = vs; v < ve; v++) scan(c.wordStart[v], c.wordStart[v + 1]);

  const verseOfWord = (w: number) => {
    let lo = vs, hi = ve - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (c.wordStart[mid] <= w) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  return {
    value,
    total,
    offset: o.offset,
    phrases: results.map((r) => {
      const out: string[] = [];
      const v0 = verseOfWord(r.firstWord);
      let v = v0, w = r.firstWord;
      while (out.length < r.words) {
        const ws = decode(c.text[v]).split(" ");
        for (let i = w - c.wordStart[v]; i < ws.length && out.length < r.words; i++) out.push(ws[i]);
        v++;
        w = c.wordStart[v];
      }
      const vEnd = verseOfWord(r.firstWord + r.words - 1);
      return {
        text: out.join(" "),
        words: r.words,
        ref: refOf(c, v0),
        ...(vEnd !== v0 ? { ends_in: refOf(c, vEnd) } : {}),
        word: r.firstWord - c.wordStart[v0] + 1,
      };
    }),
  };
}

/** Letter counts and positions in a scope: how many times each letter appears. */
export function letterCounts(f: Filters) {
  const c = load();
  const [vs, ve] = verseSpan(c, f);
  const counts = new Array(22).fill(0);
  for (let i = c.letterStart[vs]; i < c.letterStart[ve]; i++) counts[c.letters[i]]++;
  return {
    verses: ve - vs,
    words: c.wordStart[ve] - c.wordStart[vs],
    letters: c.letterStart[ve] - c.letterStart[vs],
    by_letter: Object.fromEntries(BASE.split("").map((ch, i) => [ch, counts[i]])),
  };
}
