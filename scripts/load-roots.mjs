// Loads roots.tsv from build-roots.mjs into Postgres (replacing the word_roots table) and builds its indexes.
//
//   node --env-file=.env scripts/load-roots.mjs <roots.tsv>      (DATABASE_URL = a direct connection string)
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { from as copyFrom } from "pg-copy-streams";

const [, , tsv] = process.argv;
const url = process.env.DATABASE_URL;
if (!tsv || !url) {
  console.error("usage: node --env-file=.env scripts/load-roots.mjs <roots.tsv>");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
const step = async (label, fn) => {
  const t = Date.now();
  await fn();
  console.log(`${label} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
};
await step("schema", () => client.query(fs.readFileSync(new URL("./roots-schema.sql", import.meta.url), "utf8")));
await step("copy rows", () =>
  pipeline(
    fs.createReadStream(tsv),
    client.query(copyFrom("COPY word_roots (book_order, chapter, verse, word, text, lemma, lemma_he, root, root_listed, pos, gloss) FROM STDIN")),
  ),
);
await step("indexes", async () => {
  await client.query('CREATE INDEX word_roots_text ON word_roots (text COLLATE "C")');
  await client.query('CREATE INDEX word_roots_root ON word_roots (root COLLATE "C")');
  await client.query("CREATE INDEX word_roots_lemma ON word_roots (lemma)");
});
await step("analyze", () => client.query("ANALYZE word_roots"));
const { rows } = await client.query(
  "SELECT count(*)::int AS rows, count(DISTINCT root)::int AS roots, pg_size_pretty(pg_total_relation_size('word_roots')) AS size, pg_size_pretty(pg_database_size(current_database())) AS database FROM word_roots",
);
console.log(rows[0]);
await client.end();
