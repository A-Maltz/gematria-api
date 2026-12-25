// Loads the TSV from build-index.mjs into Postgres (replacing the entries table) and builds the indexes.
//
//   DATABASE_URL=postgres://... node scripts/load-db.mjs <entries.tsv>
//
// Use a direct (non-pooled) connection string.

import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { from as copyFrom } from "pg-copy-streams";

const [, , tsv] = process.argv;
const url = process.env.DATABASE_URL;
if (!tsv || !url) {
  console.error("usage: DATABASE_URL=... node scripts/load-db.mjs <entries.tsv>");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const step = async (label, fn) => {
  const t = Date.now();
  await fn();
  console.log(`${label} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
};

await step("schema", () => client.query(fs.readFileSync(new URL("./schema.sql", import.meta.url), "utf8")));
await step("copy rows", () =>
  pipeline(
    fs.createReadStream(tsv),
    client.query(
      copyFrom(
        "COPY entries (id, value, text, pointed, word_count, is_verse, book, book_he, book_order, section, chapter, verse, word_start) FROM STDIN",
      ),
    ),
  ),
);
await step("indexes", async () => {
  await client.query("CREATE INDEX entries_value ON entries (value, section)");
  await client.query('CREATE INDEX entries_text ON entries (text COLLATE "C")');
  await client.query("CREATE INDEX entries_ref ON entries (book_order, chapter, verse) WHERE is_verse");
});
await step("analyze", () => client.query("ANALYZE entries"));

const { rows } = await client.query(
  "SELECT count(*)::int AS rows, count(*) FILTER (WHERE is_verse)::int AS verses, pg_size_pretty(pg_total_relation_size('entries')) AS size FROM entries",
);
console.log(rows[0]);
await client.end();
