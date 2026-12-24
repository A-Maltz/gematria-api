import { calculate, METHODS, toHebrewNumeral } from "./gematria";
import { handleMcp } from "./mcp";
import { transliterate } from "./transliterate";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const MAX_TEXT = 2000;

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { ...CORS, "Cache-Control": status === 200 ? "public, max-age=86400" : "no-store" } });

const error = (message: string, status = 400) => json({ error: message }, status);

function checkText(text: string | null | undefined, example: string): Response | null {
  if (!text || !text.trim()) return error(`Provide the text, e.g. ${example}`);
  if (text.length > MAX_TEXT) return error(`Text is longer than ${MAX_TEXT} characters`);
  return null;
}

function gematriaFor(text: string | null | undefined, translit = false): Response {
  const bad = checkText(text, "/gematria?text=שלום");
  if (bad) return bad;
  if (!translit) return json(calculate(text!));
  const hebrew = transliterate(text!);
  return json({ ...calculate(hebrew), input: text, transliterated: hebrew });
}

function transliterationFor(text: string | null | undefined): Response {
  const bad = checkText(text, "/transliterate?text=Daniel");
  if (bad) return bad;
  const hebrew = transliterate(text!);
  return json({ input: text, hebrew, gematria: calculate(hebrew).values });
}

const truthy = (v: unknown) => v === true || v === "true" || v === "1";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (path === "/mcp") return handleMcp(request, CORS);

    if (path === "/") {
      return json({
        name: "Gematria API",
        endpoints: {
          "GET /gematria?text=שלום": "Gematria of a word or phrase",
          "GET /gematria/שלום": "Same, with the text in the path",
          "POST /gematria": 'Same, with a JSON body: {"text": "שלום"}',
          "GET /hebrew-numeral?n=5786": "A number written as a Hebrew numeral",
          "GET /transliterate?text=Daniel": "English spelled out in Hebrew letters (not translated), with its gematria",
          "POST /transliterate": 'Same, with a JSON body: {"text": "Daniel"}',
          "GET /gematria?text=Daniel&transliterate=true": "Transliterate English first, then calculate the gematria",
          "GET /methods": "The gematria methods returned",
          "POST /mcp": "MCP server (Streamable HTTP) for Claude and other MCP clients",
        },
      });
    }

    if (path === "/methods") return json(METHODS);

    if (path === "/gematria" && request.method === "GET") {
      return gematriaFor(url.searchParams.get("text"), truthy(url.searchParams.get("transliterate")));
    }

    if (path === "/transliterate" && request.method === "GET") return transliterationFor(url.searchParams.get("text"));

    if (path === "/transliterate" && request.method === "POST") {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return error('Body must be JSON like {"text": "Daniel"}');
      }
      return transliterationFor(typeof body?.text === "string" ? body.text : null);
    }

    if (path === "/gematria" && request.method === "POST") {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return error('Body must be JSON like {"text": "שלום"}');
      }
      return gematriaFor(typeof body?.text === "string" ? body.text : null, truthy(body?.transliterate));
    }

    if (path.startsWith("/gematria/") && request.method === "GET") {
      let text: string;
      try {
        text = decodeURIComponent(path.slice("/gematria/".length));
      } catch {
        return error("Malformed URL encoding");
      }
      return gematriaFor(text, truthy(url.searchParams.get("transliterate")));
    }

    if (path === "/hebrew-numeral" && request.method === "GET") {
      const n = Number(url.searchParams.get("n"));
      if (!Number.isInteger(n) || n < 1 || n > 999999) return error("`n` must be an integer from 1 to 999999");
      return json({ number: n, hebrew: toHebrewNumeral(n) });
    }

    return error("Not found", 404);
  },
};
