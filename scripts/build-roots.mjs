// Builds roots.tsv: the lemma and shoresh (root) of every word in the index, from
//   - the Open Scriptures Hebrew Bible (morphhb, CC BY 4.0), which tags each word of the WLC with its Strong's lemma
//   - the Open Scriptures Hebrew Lexicon (LexicalIndex + AugIndex), which groups lemmas under their BDB roots.
//
//   node scripts/build-roots.mjs <morphhb wlc dir> <HebrewLexicon dir> <entries.tsv> <out roots.tsv>
//
// Columns: book_order, chapter, verse, word, text, lemma, lemma_he, root, root_listed (t/f), pos, gloss
import { readFileSync, writeFileSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";

const [, , wlcDir, lexDir, tsv, out] = process.argv;
if (!out) {
  console.error("usage: node scripts/build-roots.mjs <wlc dir> <lexicon dir> <entries.tsv> <out.tsv>");
  process.exit(1);
}

const FILES = {
  Gen: 1, Exod: 2, Lev: 3, Num: 4, Deut: 5, Josh: 6, Judg: 7, "1Sam": 8, "2Sam": 9, "1Kgs": 10, "2Kgs": 11, Isa: 12,
  Jer: 13, Ezek: 14, Hos: 15, Joel: 16, Amos: 17, Obad: 18, Jonah: 19, Mic: 20, Nah: 21, Hab: 22, Zeph: 23, Hag: 24,
  Zech: 25, Mal: 26, Ps: 27, Prov: 28, Job: 29, Song: 30, Ruth: 31, Lam: 32, Eccl: 33, Esth: 34, Dan: 35, Ezra: 36,
  Neh: 37, "1Chr": 38, "2Chr": 39,
};

const consonants = (s) => s.normalize("NFD").replace(/[^\u05D0-\u05EA]/g, "");

// ---- Lexicon: augmented Strong's → entry → root
const lex = readFileSync(join(lexDir, "LexicalIndex.xml"), "utf8");
const entries = new Map(); // id → { word, pos, def, root, sub }
for (const m of lex.matchAll(/<entry id="([^"]+)">([\s\S]*?)<\/entry>/g)) {
  const body = m[2];
  const word = body.match(/<w[^>]*>([^<]*)<\/w>/)?.[1] ?? "";
  const pos = body.match(/<pos>([^<]*)<\/pos>/)?.[1] ?? "";
  const def = body.match(/<def>([^<]*)<\/def>/)?.[1] ?? "";
  const etym = body.match(/<etym([^>]*)>([^<]*)<\/etym>/);
  const root = etym?.[1].match(/root="([^"]+)"/)?.[1] ?? null;
  const type = etym?.[1].match(/type="([^"]+)"/)?.[1] ?? null;
  entries.set(m[1], { word: consonants(word), pos, def, root: root ? consonants(root) : null, sub: type === "sub" ? etym[2].trim().split(/[,\s]+/)[0] : null });
}
const rootOf = (id, depth = 0) => {
  const e = entries.get(id);
  if (!e || depth > 5) return null;
  if (e.root) return e.root;
  if (e.sub) return rootOf(e.sub, depth + 1);
  return null;
};
const aug = new Map();
for (const m of readFileSync(join(lexDir, "AugIndex.xml"), "utf8").matchAll(/<w aug="([^"]+)">([^<]+)<\/w>/g)) aug.set(m[1], m[2]);

// Prepositions written alone with a suffix (לו, בו, ממנו) carry only a prefix code as their lemma.
const PARTICLES = {
  l: { lemma: "l", lemma_he: "ל", pos: "R", gloss: "to, for" },
  b: { lemma: "b", lemma_he: "ב", pos: "R", gloss: "in, with" },
  m: { lemma: "m", lemma_he: "מ", pos: "R", gloss: "from" },
  k: { lemma: "k", lemma_he: "כ", pos: "R", gloss: "like, as" },
};

function lemmaInfo(lemma) {
  // "c/b/3605", "1254 a", "d/7431", "3068+", "1035+ 1021 a"
  const parts = lemma.split("/").map((p) => p.trim());
  const main = parts.reverse().find((p) => /\d/.test(p));
  if (!main) {
    const p = PARTICLES[parts[0]];
    return p ? { ...p, root: "", listed: false } : null;
  }
  const m = main.match(/(\d+)\s*([a-z])?/);
  if (!m) return null;
  const key = m[1] + (m[2] ?? "");
  const id = aug.get(key) ?? aug.get(m[1]);
  const e = id ? entries.get(id) : null;
  const listed = (id && rootOf(id)) || "";
  // Primitive words (ארץ, היה) have no separate root in the lexicon: the word is its own root.
  return { lemma: key, lemma_he: e?.word ?? "", root: listed || e?.word || "", listed: !!listed, pos: e?.pos ?? "", gloss: e?.def ?? "" };
}

// ---- Our words, per verse
const ours = new Map(); // "book.ch.v" → words[]
const rl = createInterface({ input: createReadStream(tsv) });
for await (const row of rl) {
  const c = row.split("\t");
  if (c[5] !== "t") continue;
  ours.set(`${c[8]}.${c[10]}.${c[11]}`, c[2].split(" "));
}

// ---- Walk morphhb
const rows = [];
let aligned = 0, missing = 0, versesOff = 0;
for (const [file, order] of Object.entries(FILES)) {
  const xml = readFileSync(join(wlcDir, file + ".xml"), "utf8");
  for (const v of xml.matchAll(/<verse osisID="[^.]+\.(\d+)\.(\d+)">([\s\S]*?)<\/verse>/g)) {
    const key = `${order}.${v[1]}.${v[2]}`;
    const mine = ours.get(key);
    if (!mine) continue;
    const body = v[3].replace(/<note[\s\S]*?<\/note>/g, "");
    const theirs = [...body.matchAll(/<w ([^>]*)>([^<]*)<\/w>/g)].map((w) => ({
      text: consonants(w[2]),
      lemma: w[1].match(/lemma="([^"]+)"/)?.[1] ?? "",
    }));
    // Align: equal words pair up; on a mismatch look a few words ahead on either side.
    let i = 0, j = 0, off = false;
    while (i < mine.length && j < theirs.length) {
      if (mine[i] === theirs[j].text) {
        const info = lemmaInfo(theirs[j].lemma);
        if (info) rows.push([order, v[1], v[2], i + 1, mine[i], info.lemma, info.lemma_he, info.root, info.listed ? "t" : "f", info.pos, info.gloss.replace(/[\t\n]/g, " ")]);
        aligned++;
        i++, j++;
        continue;
      }
      off = true;
      let found = false;
      for (let k = 1; k <= 3 && !found; k++) {
        if (j + k < theirs.length && mine[i] === theirs[j + k].text) { j += k; found = true; }
        else if (i + k < mine.length && mine[i + k] === theirs[j].text) { missing += k; i += k; found = true; }
      }
      if (!found) { missing++; i++; j++; }
    }
    missing += mine.length - i;
    if (off) versesOff++;
  }
}
writeFileSync(out, rows.map((r) => r.join("\t")).join("\n") + "\n");
const withRoot = rows.filter((r) => r[8] === "t").length;
console.log(`words aligned=${aligned} unaligned=${missing} verses with differences=${versesOff} rows=${rows.length} with root=${withRoot}`);
