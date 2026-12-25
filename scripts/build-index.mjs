// Builds the Tanach gematria index from the Westminster Leningrad Codex XML (tanach.us, UXLC edition).
//
//   node scripts/build-index.mjs <path to the unzipped Books folder> <output .tsv>
//
// One row per verse and per 1-, 2- and 3-word sequence inside each verse.
// Words joined by a maqaf are separate words (the XML already gives each its own <w>).
// The written text (ketiv) is used; a qere reading (<q>) is skipped, since gematria counts what is written.

import fs from "node:fs";
import path from "node:path";

const [, , booksDir, outFile] = process.argv;
if (!booksDir || !outFile) {
  console.error("usage: node scripts/build-index.mjs <Books folder> <out.tsv>");
  process.exit(1);
}

// Canonical Jewish order: Torah, Nevi'im, Ketuvim (shared with the API).
const BOOKS = JSON.parse(fs.readFileSync(new URL("../src/books.json", import.meta.url), "utf8"));

const VALUES = {
  "א": 1, "ב": 2, "ג": 3, "ד": 4, "ה": 5, "ו": 6, "ז": 7, "ח": 8, "ט": 9, "י": 10,
  "כ": 20, "ך": 20, "ל": 30, "מ": 40, "ם": 40, "נ": 50, "ן": 50, "ס": 60, "ע": 70,
  "פ": 80, "ף": 80, "צ": 90, "ץ": 90, "ק": 100, "ר": 200, "ש": 300, "ת": 400,
};

const lettersOnly = (s) => [...s].filter((ch) => VALUES[ch]).join("");
const valueOf = (s) => [...s].reduce((acc, ch) => acc + (VALUES[ch] ?? 0), 0);

// Pointed form for display: drop cantillation (U+0591–U+05AF), meteg/paseq/sof pasuq and other
// marks, keep letters and vowel points, and drop the trailing maqaf.
const pointedOf = (s) =>
  s
    .replace(/[\u0591-\u05AF\u05BD\u05BE\u05C0\u05C3\u05C6\u034F\u200C\u200D]/g, "")
    .replace(/[^\u05B0-\u05C7\u05D0-\u05EA]/g, "")
    .trim();

const esc = (s) => String(s).replace(/[\t\n\\]/g, " ");

const out = fs.createWriteStream(outFile, "utf8");
let id = 0;
let verses = 0;
let words = 0;

for (const { order, file, name, hebrew, section } of BOOKS) {
  const xml = fs.readFileSync(path.join(booksDir, `${file}.xml`), "utf8");
  for (const c of xml.matchAll(/<c n="(\d+)">([\s\S]*?)<\/c>/g)) {
    const chapter = Number(c[1]);
    for (const v of c[2].matchAll(/<v n="(\d+)"[^>]*>([\s\S]*?)<\/v>/g)) {
      const verse = Number(v[1]);
      const tokens = [];
      for (const t of v[2].matchAll(/<(w|k)>([\s\S]*?)<\/\1>/g)) {
        const raw = t[2].replace(/<x>[\s\S]*?<\/x>/g, "").replace(/<[^>]+>/g, "");
        const plain = lettersOnly(raw);
        if (plain) tokens.push({ plain, pointed: pointedOf(raw) || plain });
      }
      if (tokens.length === 0) continue;
      verses += 1;
      words += tokens.length;

      const row = (start, count, isVerse) => {
        const slice = tokens.slice(start, start + count);
        const text = slice.map((t) => t.plain).join(" ");
        const pointed = slice.map((t) => t.pointed).join(" ");
        id += 1;
        out.write(
          [id, valueOf(text), esc(text), esc(pointed), count, isVerse ? "t" : "f",
            esc(name), hebrew, order, section, chapter, verse, start + 1].join("\t") + "\n",
        );
      };

      row(0, tokens.length, true);
      for (let n = 1; n <= 3; n++) {
        for (let s = 0; s + n <= tokens.length; s++) row(s, n, false);
      }
    }
  }
}

out.end(() => console.log(`books=${BOOKS.length} verses=${verses} words=${words} rows=${id}`));
