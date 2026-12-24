# Gematria API + MCP server

A Cloudflare Worker that serves a gematria REST API and an MCP server, at `https://gematria.allotify.dev`.

## Endpoints

| Request | What it does |
|---|---|
| `GET /gematria?text=שלום` | Gematria of a word or phrase |
| `GET /gematria/שלום` | Same, with the text in the path |
| `POST /gematria` `{"text":"שלום"}` | Same, with a JSON body |
| `GET /hebrew-numeral?n=5786` | A number as a Hebrew numeral (ה׳תשפ״ו) |
| `GET /transliterate?text=Daniel` | English spelled in Hebrew letters (דניאל), with its gematria |
| `GET /gematria?text=Daniel&transliterate=true` | Transliterate first, then full gematria |
| `GET /methods` | Descriptions of the methods |
| `POST /mcp` | MCP server (Streamable HTTP) |

Methods: standard (hechrechi), gadol, katan, ordinal (siduri), plus an English ordinal value for Latin letters. Each result also includes the text transformed by the atbash cipher (א↔ת, ב↔ש, …). Niqqud and cantillation marks are ignored.

MCP tools: `calculate_gematria`, `compare_gematria`, `english_to_hebrew`, `number_to_hebrew`.

## Develop

```sh
npm install
npm test          # unit + HTTP + MCP tests
npm run dev       # http://localhost:8787
```

## Deploy (free tier)

```sh
npx wrangler login
npm run deploy
```

`wrangler.jsonc` attaches the Worker to `gematria.allotify.dev` as a Custom Domain, so Cloudflare creates the DNS record and certificate. Don't create one by hand.

## Connect to Claude

Claude → Settings → Connectors → Add custom connector → URL `https://gematria.allotify.dev/mcp`.

Claude Code: `claude mcp add --transport http gematria https://gematria.allotify.dev/mcp`
