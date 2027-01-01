# Tanach Gematria — REST API + MCP server

A gematria index of all of Tanach in Postgres, a REST API over it, and a remote MCP server that wraps the API so Claude can use it.

| | URL |
|---|---|
| REST API | `https://gematria.allotify.dev` |
| MCP server (Streamable HTTP) | `https://gematria-mcp.allotify.dev/mcp` |

Both require the class key on **every** request, and reject anything without it (HTTP 401):

```
Authorization: Bearer MCON_368
```

```sh
curl -H "Authorization: Bearer MCON_368" "https://gematria.allotify.dev/search?q=משה"
```

## Architecture

```
Claude ──MCP (Streamable HTTP, Bearer key)──▶ gematria-mcp Worker ──HTTPS (Bearer key)──▶ gematria-api Worker ──▶ Neon Postgres
                                                                                              ├─▶ bundled letter text (Torah codes, long phrases)
                                                                                              ├─▶ @hebcal (calendar, computed locally)
                                                                                              └─▶ Sefaria API (sources, commentaries, translation)
```

- **Database:** Neon Postgres. `entries` holds the gematria index (870,050 rows, [`scripts/schema.sql`](scripts/schema.sql)); `word_roots` holds the lemma and root of every word (305,454 rows, [`scripts/roots-schema.sql`](scripts/roots-schema.sql)). 207 MB in all.
- **REST API:** Cloudflare Worker ([`src/`](src)), queries Neon over HTTP with `@neondatabase/serverless`. It also bundles the consonantal text of Tanach ([`src/data/tanach.js`](src/data/tanach.js), 1.2 million letters) for the letter-level tools.
- **MCP server:** a separate Cloudflare Worker ([`mcp/src/`](mcp/src)). Every tool calls the REST API over HTTP; it never touches the database.

## Source text

**Westminster Leningrad Codex**, Unicode/XML Leningrad Codex (UXLC) edition, downloaded from [tanach.us](https://tanach.us/Books/Tanach.xml.zip) (public domain). The written text (**ketiv**) is indexed; where the Masoretes give a different reading (qere), the qere is not used, since gematria counts the letters that are written.

Other data, used by the Part 4 tools:

| Data | Source | License |
|---|---|---|
| Lemma and root of each word | [Open Scriptures Hebrew Bible](https://github.com/openscriptures/morphhb) (morphology of the same WLC text) and [Open Scriptures Hebrew Lexicon](https://github.com/openscriptures/HebrewLexicon) (Brown-Driver-Briggs roots) | CC BY 4.0 |
| Gemara, Midrash, commentaries citing a verse; commentary text; JPS 1917 translation | [Sefaria](https://www.sefaria.org) public API, fetched live | Texts' own licenses (JPS 1917 is public domain) |
| Hebrew dates, parshiyot, holidays, daf yomi | [@hebcal/core, @hebcal/leyning, @hebcal/learning](https://github.com/hebcal) | GPL-2.0+ (core), BSD-2 (leyning, learning) |

## The index (Part 1)

[`scripts/build-index.mjs`](scripts/build-index.mjs) walks every verse of the 39 books and writes:

- one row for each **verse** (23,213), and
- one row for each **1-, 2- and 3-word sequence** within a verse (305,492 + 541,345 rows).

Words joined by a maqaf (־) count as two words. Vowels, cantillation, and all other marks are stripped before computing. Gematria is **standard** (mispar hechrechi): א = 1 … ת = 400, final letters counted as their regular letters. Genesis 1:1 = 2701.

Every row keeps its consonantal Hebrew text, its vowelled text for display, its gematria, and its source: book (English and Hebrew), chapter, verse, and the position of its first word.

```sh
npm run build-index -- path/to/Books entries.tsv                          # 870,050 rows
npm run load-db -- entries.tsv                                            # needs DATABASE_URL (direct) in .env
node scripts/build-text.mjs entries.tsv                                   # src/data/tanach.js, for the letter tools
node scripts/build-roots.mjs morphhb/wlc HebrewLexicon entries.tsv roots.tsv   # 305,454 words, 99.99% aligned
node --env-file=.env scripts/load-roots.mjs roots.tsv
```

## Ranking rule

Given a value, identical texts are grouped into one match (each match reports how often it occurs and where it first appears), and matches are ranked:

1. **by how many times the text occurs in Tanach**, most frequent first;
2. then **shorter before longer**: single words, then 2- and 3-word phrases, then whole verses;
3. then by **first appearance in canonical order** (Torah, Nevi'im, Ketuvim; Genesis 1:1 first).

The queried text itself is left out of its own results. Frequency comes first because a common word or phrase is the most recognizable — and most meaningful — equivalence; a verse or a long phrase almost never repeats, so ranking those first would fill the top 20 with one-off sequences. Use `kind=verse` (or `word`, `phrase`) to see only one kind.

## REST API (Part 2)

All endpoints take query parameters with `GET`, or a JSON body with `POST`. `GET /` lists them all.

| Endpoint | What it returns |
|---|---|
| `GET /search?q=…` | **The required endpoint.** `q` is a number, a Hebrew word, or a name (one or more words; English names are spelled in Hebrew). For text: its gematria, and the top 20 matches for that value. For a number: the top 20 matches. Each match has its text (plain and vowelled), kind, occurrence count, and source (book, chapter, verse, word, `ref`). Optional: `scope`, `kind`, `limit` (≤ 20), `offset`. |
| `GET /gematria?text=…` | Eight methods, three ciphers, letter and word breakdown, Hebrew numeral. |
| `POST /compare {texts}` | Values of 2–20 texts, and the methods and ciphers in which they are equal. |
| `GET /equation?expr=…` | Solve or evaluate gematria arithmetic (`משה + ? = 700`), with matches for the answer. |
| `GET /phrases?value=…` | Phrases of 4–50 consecutive words with a value, within verses or across them. |
| `GET /number?n=…` | Hebrew numeral, factors, facts, Hebrew year, how common the value is, top matches. |
| `GET /english?text=…` | English gematria and ciphers, with Tanach matches. |
| `GET /transliterate?text=…` | English spelled in Hebrew letters, with its gematria. |
| `GET /hebrew-numeral?n=…` | A number written as a Hebrew numeral. |
| `GET /verse?ref=…` | A verse or chapter: Hebrew, JPS 1917 English, gematria, each word's value, verses with the same total. |
| `GET /occurrences?text=…` | Every place a word, phrase or verse appears. |
| `GET /name-verses?name=…` | Verses beginning with a name's first letter and ending with its last. |
| `GET /acrostic?text=…&type=roshei|sofei` | Consecutive words whose first (or last) letters spell a word. |
| `GET /torah-codes?term=…` | Equidistant letter sequences. `skip`, `min_skip`, `max_skip`, `from_first_letter`, `start`. |
| `GET /root?word=…` or `?root=…` | A word's shoresh, meaning and part of speech, and every word from that root. |
| `GET /date?date=…` | Hebrew date, parsha, holidays, daf yomi, the year's gematria. `after_sunset`, `israel`. |
| `GET /birthday?date=…&age=13` | Hebrew birthday and bar/bat mitzvah date and parsha. |
| `GET /parsha?name=…` | A parsha's range, aliyot and counts; with `q`, gematria matches inside it. |
| `POST /simcha {names, date}` | Names, verses for names, combined value, parsha and year, for a simcha or dvar Torah. |
| `GET /sources?ref=…` | Works citing a verse (Gemara, Midrash, rishonim, acharonim …), grouped by category and era, with excerpts. `category`, `era`. |
| `GET /commentary?ref=…&commentator=…` | One commentator's text on a verse, Hebrew and English. |
| `GET /letters?scope=…`, `/books`, `/methods`, `/stats` | Letter counts, the books, method descriptions, index counts. |

`scope` is `torah`, `neviim`, `ketuvim` (English or Hebrew), a book (`Psalms`, `תהלים`, `1 Kings`), or a parsha (`parsha Vayechi`, `פרשת נח`, any common spelling). `kind` is `any` (default), `word`, `phrase` or `verse`. Errors come back as `{"error": "…"}` with a 4xx status (502 if the database or Sefaria is unreachable).

## MCP server (Part 3)

Endpoint `https://gematria-mcp.allotify.dev/mcp`, stateless Streamable HTTP (JSON responses), protected by the same key.

**Connect it to Claude:** Settings → Connectors → Add custom connector → URL above → sign-in method **API key** → `MCON_368`.

| Tool | What it does |
|---|---|
| `search_tanach_gematria` | Gematria of a number, word or name (Hebrew or English) and the top matches in Tanach, by scope (Torah, book, parsha) and kind. |
| `calculate_gematria` | A text's value in eight methods and three ciphers, letter by letter. |
| `compare_gematria` | Whether words or names are equal, and in which methods. |
| `solve_gematria_equation` | Gematria arithmetic: `משה + ? = 700`, `דוד + שרה`, with matches for the answer. |
| `find_longer_phrases` | Phrases of any length with a value, within or across verses. |
| `number_profile` | A number's Hebrew numeral, factors, facts, Hebrew year and how common it is. |
| `english_gematria` | English gematria on the Hebrew pattern, its ciphers, and Tanach matches. |
| `english_to_hebrew` | Spell English in Hebrew letters (conventional spellings for Jewish names). |
| `get_verse` | A verse or chapter with vowels, English, gematria, word values and same-value verses. |
| `find_occurrences` | Every place a word or phrase appears. |
| `verses_for_name` | The verse for a name (first and last letters). |
| `find_acrostic` | Roshei and sofei teivot. |
| `find_torah_codes` | Equidistant letter sequences ("Torah codes"). |
| `find_shoresh` | A word's root, meaning, and every word from the same root. |
| `hebrew_date` | Hebrew date, parsha, holidays, daf yomi, and the year's gematria. |
| `hebrew_birthday` | Hebrew birthday and bar/bat mitzvah date and parsha. |
| `get_parsha` | A parsha's range and aliyot, and gematria matches inside it. |
| `simcha_gematria` | Everything for a simcha or dvar Torah from names and a date. |
| `torah_sources` | What the Gemara, Midrash, rishonim and acharonim say on a verse. |
| `read_commentary` | The text of Rashi, Ramban, Ibn Ezra or another commentator on a verse. |

## Part 4: what was added, and what it is for

**Search**

| Addition | What it is for |
|---|---|
| **English names in search**, with conventional spellings for ~250 Jewish names and surnames (Sarah → שרה, Cohen → כהן) and sound rules for the rest | Finding "what in Tanach equals my name" without typing Hebrew, and getting the spelling a family would actually use. |
| **Scope filter**: Torah, Nevi'im, Ketuvim, any book, or **any parsha** | Restricting equivalences to this week's parsha or a book, the usual way gematria is used in a dvar Torah. |
| **Kind filter**, **paging**, **occurrence counts** and `/occurrences` | Single-word or verse-only equivalents; going past the top 20 (משה has 367); checking context before quoting. |
| **Phrases of any length** (`/phrases`), within or across verses | Matches longer than the 3-word index, e.g. the 294 runs of 4–12 words worth 2701. |
| **Equation solver** (`/equation`) | "What must be added to משה to reach 700?", adding names together, checking a claimed equation. |

**Methods**

| Addition | What it is for |
|---|---|
| **Eight methods**: standard, gadol, katan, ordinal, kolel, kadmi (triangular), perati (squares), milui (letters spelled out) | The methods used in Kabbalistic and Chassidic sources, not just standard. |
| **Three ciphers**: atbash, albam, avgad, with the values of the results | The substitutions used in Tanach itself (ששך = בבל, Jeremiah 25:26) and by the meforshim. |
| **Compare** in every method and cipher, with im hakolel | Checking whether two words or names are equal, and how. |
| **English gematria** on the Hebrew pattern continued (a–i = 1–9, j–r = 10–90, s–z = 100–800), with reduced, ordinal, reverse, kolel, triangular and squares, and English atbash, albam (= ROT13) and avgad | Gematria of English words themselves, matched against Tanach. |
| **Number profile**: Hebrew numeral, factors, primes, squares, triangular numbers, multiples of 18 and 26, the Hebrew year | Explaining what is special about a number, writing years in Hebrew (ה׳תשפ״ז, ט״ו not י״ה). |

**Text study**

| Addition | What it is for |
|---|---|
| **Verse and chapter lookup** with vowels, **JPS 1917 English**, each word's value, and other verses with the same total | Quoting a pasuk with its translation and finding its gematria "twins". |
| **Verse for a name** (pasuk l'shmo), verses containing the name first | The verse many say at the end of Shemoneh Esrei; bar mitzvah and naming gifts. |
| **Roshei and sofei teivot** | Names and words hidden in the first or last letters of consecutive words. |
| **Torah codes**: equidistant letter sequences forward and backward, over the Torah, a book or a parsha, either over a range of skips or from the first letter (from the first ת of Genesis, every 50th letter spells תורה), with an expected-by-chance count | The well-known dilugim, with an honest measure of how surprising a find is. |
| **Shoresh finder**: a word's root, dictionary form, meaning and part of speech, every word from the root and its common forms, the root's gematria | Word study: what בראשית, ראש and ראשון share, or every form of שלח in Tanach. |
| **What is learned from a verse**: every work that cites it (Bavli and Yerushalmi, Mishnah, Midrash, Targum, rishonim, acharonim, halacha, Kabbalah, Chasidut), grouped by category and era (Tannaim to modern) with dates, links and Hebrew/English excerpts; and the full text of any commentator (Rashi, Ramban, Ibn Ezra …) | Going from a gematria to what Chazal and the meforshim actually learn from the pasuk. |

**Calendar and simchas**

| Addition | What it is for |
|---|---|
| **Hebrew date** for any day: parsha and aliyot, holidays today and in the next three weeks, daf yomi, and the year's gematria with matches | "What is this week's parsha", and the year (תשפ״ז = 787) in gematria. |
| **Hebrew birthday** and bar/bat mitzvah date and parsha, handling Adar in leap years | Planning a bar or bat mitzvah. |
| **Parsha lookup** by any spelling (Shemos, Shemot, שמות), with counts and gematria matches inside it | Connecting a name or number to the week's reading. |
| **Simcha helper**: names' values, matches, verses for each name, matches in that week's parsha, the names' combined value, and the date's parsha and year, in one call | A dvar Torah for a bris, naming, bar mitzvah or wedding in one step. |

## Develop and deploy

```sh
npm install
npm test                 # unit tests: gematria, ciphers, English, numbers, equations, calendar, letters, Sefaria parsing, the API (with a fake database) and the MCP server (with a fake API)
npm run dev              # API on :8787 (put DATABASE_URL in .dev.vars)
npm run dev:mcp          # MCP server on :8788
npx wrangler secret put DATABASE_URL   # pooled Neon connection string
npm run deploy           # deploys the API, then the MCP server
```

Hosting: Cloudflare Workers (free plan) on custom domains, Neon Postgres (free plan). Torah-code searches are sized to stay within the free plan's CPU limit; a search that stops early returns `next_min_skip` to continue from.
