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
```

- **Database:** Neon Postgres, one `entries` table with 870,050 rows (162 MB) — see [`scripts/schema.sql`](scripts/schema.sql).
- **REST API:** Cloudflare Worker ([`src/`](src)), queries Neon over HTTP with `@neondatabase/serverless`.
- **MCP server:** a separate Cloudflare Worker ([`mcp/src/`](mcp/src)). Every tool calls the REST API over HTTP; it never touches the database.

## Source text

**Westminster Leningrad Codex**, Unicode/XML Leningrad Codex (UXLC) edition, downloaded from [tanach.us](https://tanach.us/Books/Tanach.xml.zip) (public domain). The written text (**ketiv**) is indexed; where the Masoretes give a different reading (qere), the qere is not used, since gematria counts the letters that are written.

## The index (Part 1)

[`scripts/build-index.mjs`](scripts/build-index.mjs) walks every verse of the 39 books and writes:

- one row for each **verse** (23,213), and
- one row for each **1-, 2- and 3-word sequence** within a verse (305,492 + 541,345 rows).

Words joined by a maqaf (־) count as two words. Vowels, cantillation, and all other marks are stripped before computing. Gematria is **standard** (mispar hechrechi): א = 1 … ת = 400, final letters counted as their regular letters. Genesis 1:1 = 2701.

Every row keeps its consonantal Hebrew text, its vowelled text for display, its gematria, and its source: book (English and Hebrew), chapter, verse, and the position of its first word.

```sh
npm run build-index -- path/to/Books entries.tsv   # 870,050 rows
npm run load-db -- entries.tsv                     # needs DATABASE_URL (direct) in .env
```

## Ranking rule

Given a value, identical texts are grouped into one match (each match reports how often it occurs and where it first appears), and matches are ranked:

1. **by how many times the text occurs in Tanach**, most frequent first;
2. then **shorter before longer**: single words, then 2- and 3-word phrases, then whole verses;
3. then by **first appearance in canonical order** (Torah, Nevi'im, Ketuvim; Genesis 1:1 first).

The queried text itself is left out of its own results. Frequency comes first because a common word or phrase is the most recognizable — and most meaningful — equivalence; a verse or a long phrase almost never repeats, so ranking those first would fill the top 20 with one-off sequences. Use `kind=verse` (or `word`, `phrase`) to see only one kind.

## REST API (Part 2)

All endpoints take query parameters with `GET`, or a JSON body with `POST`.

| Endpoint | What it returns |
|---|---|
| `GET /search?q=…` | **The required endpoint.** `q` is a number, a Hebrew word, or a name (one or more words). For text: its gematria, and the top 20 matches for that value. For a number: the top 20 matches. Each match has its text (plain and vowelled), kind, occurrence count, and source (book, chapter, verse, word, `ref`). Optional: `scope`, `kind`, `limit` (≤ 20), `offset`. |
| `GET /occurrences?text=…` | Every place a word, phrase or verse appears, with references. Optional: `scope`, `kind`, `limit` (≤ 200), `offset`. |
| `GET /verse?ref=…` | A verse with its gematria and other verses with the same total, or a whole chapter with each verse's value. `ref` in English or Hebrew. |
| `GET /gematria?text=…` | Standard, gadol, katan and ordinal values, a letter-by-letter breakdown, the atbash cipher, and the value as a Hebrew numeral. `transliterate=true` for English input. |
| `GET /compare?texts=…&texts=…` | Values of 2–20 texts and the methods in which they are equal. |
| `GET /transliterate?text=…` | English spelled in Hebrew letters by sound, with its gematria. |
| `GET /hebrew-numeral?n=…` | A number written as a Hebrew numeral (5786 → ה׳תשפ״ו). |
| `GET /methods`, `GET /stats`, `GET /` | Method descriptions, index counts, and an endpoint list. |

`scope` is `torah`, `neviim`, `ketuvim` (English or Hebrew), or a book name (`Psalms`, `תהלים`, `1 Kings`). `kind` is `any` (default), `word`, `phrase` or `verse`. Errors come back as `{"error": "…"}` with a 4xx status.

## MCP server (Part 3)

Endpoint `https://gematria-mcp.allotify.dev/mcp`, stateless Streamable HTTP (JSON responses), protected by the same key.

**Connect it to Claude:** Settings → Connectors → Add custom connector → URL above → sign-in method **API key** → `MCON_368`.

| Tool | What it does |
|---|---|
| `search_tanach_gematria` | Gematria of a number, Hebrew word, or name (Hebrew or English), and the top matches in Tanach with sources. |
| `calculate_gematria` | Value of a text in four methods with a letter breakdown, atbash, and Hebrew numeral — no search. |
| `find_occurrences` | Every place an exact word, phrase or verse appears in Tanach. |
| `get_verse` | A verse or chapter with its gematria, plus other verses with the same value. |
| `compare_gematria` | Whether 2–20 words or names have equal gematria, by method. |
| `english_to_hebrew` | Spell English in Hebrew letters by sound, with its gematria. |
| `number_to_hebrew` | Write a number as a Hebrew numeral. |

## Part 4: what was added, and what it is for

| Addition | What it is for |
|---|---|
| **English names in search** (`/search?q=David Cohen`) — spelled in Hebrew letters by sound, then searched | Finding "what in Tanach equals my name" when the user can't type Hebrew. |
| **Scope filter** (`scope=torah`, `neviim`, `ketuvim`, or any book) | Restricting equivalences to the Torah, a book of Tehillim, etc. — the usual way gematria is studied. |
| **Kind filter** (`kind=word`, `phrase`, `verse`) | Looking only for single-word equivalents, or only for whole verses with a given total. |
| **Paging** (`offset`) | Going beyond the top 20 when a value has hundreds of matches (משה has 367). |
| **Occurrence counts and `/occurrences`** | Seeing how common a match is, and every verse it comes from — for checking context before quoting it. |
| **Verse and chapter lookup** (`/verse`), in English or Hebrew references | Getting a pasuk's gematria (e.g. for a sign-off or a dvar Torah) and finding **other verses with the same total**. |
| **Other gematria methods** — gadol (finals 500–900), katan, ordinal | Methods used in Kabbalistic and Chassidic sources, not just standard. |
| **Atbash cipher** | The letter-substitution cipher used in Tanach itself (ששך = בבל, Jeremiah 25:26). |
| **Compare** | Checking whether two words or names are equal, and in which methods. |
| **Hebrew numerals** | Writing years and numbers the traditional way (ה׳תשפ״ו, ט״ו not י״ה). |
| **English → Hebrew transliteration** | Spelling an English name in Hebrew letters (James → ג׳יימס) to get its gematria. |

## Develop and deploy

```sh
npm install
npm test                 # unit tests for gematria, ranking queries, references, auth, and the MCP server (with a fake API)
npm run dev              # API on :8787 (put DATABASE_URL in .dev.vars)
npm run dev:mcp          # MCP server on :8788
npx wrangler secret put DATABASE_URL   # pooled Neon connection string
npm run deploy           # deploys the API, then the MCP server
```

Hosting: Cloudflare Workers (free plan) on custom domains, Neon Postgres (free plan).
