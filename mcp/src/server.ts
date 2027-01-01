// Remote MCP server (Streamable HTTP, stateless, JSON responses) for the Tanach Gematria API.
// Every tool calls the REST API over HTTP; this Worker never touches the database.
// Every request must carry `Authorization: Bearer <API_KEY>`.

export interface Env {
  API_URL: string; // e.g. https://gematria.allotify.dev
  API_KEY: string;
}

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "tanach-gematria", title: "Tanach Gematria", version: "2.0.0" };

const INSTRUCTIONS =
  "Gematria tools backed by an index of every verse in Tanach and every 1-, 2- and 3-word sequence in it " +
  "(Westminster Leningrad Codex, standard gematria with final letters counted as regular letters). " +
  "Use them whenever the user asks about gematria, numerical equivalences in Tanach, Hebrew numerals, or " +
  "the value of a name. Do not compute gematria by hand; call a tool. Cite the verse references the tools return.";

const SCOPE = {
  type: "string",
  description:
    'Optional. Limit to "torah", "neviim", "ketuvim", or one book (English or Hebrew name, e.g. "Psalms", "תהלים").',
};
const KIND = {
  type: "string",
  enum: ["any", "word", "phrase", "verse"],
  description: 'Optional. "word" = single words, "phrase" = 2–3 word sequences, "verse" = whole verses. Default "any".',
};

const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const TOOLS = [
  {
    name: "search_tanach_gematria",
    title: "Find Tanach matches by gematria",
    description:
      "Find words, 2–3 word phrases and verses in Tanach whose gematria equals a value. Accepts a number (e.g. 26), " +
      "a Hebrew word or phrase (e.g. משה), or a name — a person's full name in Hebrew (e.g. אברהם אבינו), or in English " +
      "(e.g. 'David Cohen'), which is spelled in Hebrew letters by sound first. Returns the value, the Hebrew spelling " +
      "used, and up to 20 matches, each with its text, how often it occurs, and the first verse it appears in. " +
      "Matches are ranked by frequency in Tanach. Use offset to page further. Use this for 'what equals X', " +
      "'what verses/words have the same gematria as my name', or 'what is the gematria of X and what matches it'.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "A number, Hebrew text, or an English word or name." },
        scope: SCOPE,
        kind: KIND,
        limit: { type: "integer", minimum: 1, maximum: 20, description: "Optional, default 20." },
        offset: { type: "integer", minimum: 0, description: "Optional, for paging past the first 20." },
      },
      required: ["query"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/search", { q: a.query, scope: a.scope, kind: a.kind, limit: a.limit, offset: a.offset }),
  },
  {
    name: "calculate_gematria",
    title: "Calculate gematria",
    description:
      "Calculate the gematria of Hebrew text without searching Tanach. Returns standard (mispar hechrechi), gadol " +
      "(final letters 500–900), katan (digits reduced) and ordinal (א=1…ת=22) values, a letter-by-letter breakdown, " +
      "the atbash cipher of the text (letters swapped א↔ת, ב↔ש…), and the total as a Hebrew numeral. Set " +
      "transliterate to true to spell English text in Hebrew letters first. Use this when the user wants the value " +
      "itself or a non-standard method, not matches.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Hebrew text, e.g. שלום" },
        transliterate: { type: "boolean", description: "Optional. true if text is English." },
      },
      required: ["text"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/gematria", { text: a.text, transliterate: a.transliterate ? "true" : undefined }),
  },
  {
    name: "find_occurrences",
    title: "Find where a word or phrase appears",
    description:
      "List every place an exact Hebrew word, 2–3 word phrase, or verse text appears in Tanach (vowels and " +
      "cantillation are ignored), with references and the vowelled text. Returns the total count and up to 200 " +
      "places per call. Use it after a search to show all verses a match comes from, or to answer 'where does X " +
      "appear' and 'how many times does X appear'.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Hebrew word or phrase, e.g. ויאמר משה" },
        scope: SCOPE,
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Optional, default 50." },
        offset: { type: "integer", minimum: 0 },
      },
      required: ["text"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/occurrences", { text: a.text, scope: a.scope, limit: a.limit, offset: a.offset }),
  },
  {
    name: "get_verse",
    title: "Get a verse or chapter with its gematria",
    description:
      "Get the Hebrew text and gematria of a verse, or of every verse in a chapter if no verse is given. For a single " +
      "verse it also lists other verses in Tanach with the same total. References may be in English or Hebrew: " +
      "'Genesis 1:1', 'Gen 1 1', '1 Kings 3:5', 'Psalms 119', 'בראשית א:א'.",
    inputSchema: {
      type: "object",
      properties: { ref: { type: "string", description: "Book, chapter and optional verse." } },
      required: ["ref"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/verse", { ref: a.ref }),
  },
  {
    name: "compare_gematria",
    title: "Compare gematria",
    description:
      "Compare the gematria of 2 to 20 words or names (Hebrew, or English spelled in Hebrew by sound) and report " +
      "which methods (standard, gadol, katan, ordinal) give them equal values. Use it for 'do X and Y have the " +
      "same gematria'.",
    inputSchema: {
      type: "object",
      properties: { texts: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 20 } },
      required: ["texts"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/compare", { texts: a.texts }, "POST"),
  },
  {
    name: "english_to_hebrew",
    title: "Spell English in Hebrew letters",
    description:
      "Spell English words or names in Hebrew letters by sound (transliteration, not translation), the way Israelis " +
      "write English names: Daniel → דניאל, James → ג׳יימס. Returns the spelling and its gematria. If you know the " +
      "conventional Hebrew spelling of a name (e.g. a biblical name), use that instead.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    annotations: READ_ONLY,
    call: (a: any) => api("/transliterate", { text: a.text }),
  },
  {
    name: "number_to_hebrew",
    title: "Number to Hebrew numeral",
    description: "Write a number from 1 to 999999 as a Hebrew numeral, e.g. 5786 → ה׳תשפ״ו, 15 → ט״ו.",
    inputSchema: {
      type: "object",
      properties: { number: { type: "integer", minimum: 1, maximum: 999999 } },
      required: ["number"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/hebrew-numeral", { n: a.number }),
  },
];

// ---------------------------------------------------------------------------------------------
// REST client

type ApiCall = (path: string, params: Record<string, unknown>, method?: "GET" | "POST") => Promise<unknown>;
let api: ApiCall;

class ToolFailure extends Error {}

function makeApi(env: Env, fetcher: typeof fetch): ApiCall {
  return async (path, params, method = "GET") => {
    const url = new URL(path, env.API_URL);
    const init: RequestInit = { method, headers: { Authorization: `Bearer ${env.API_KEY}`, Accept: "application/json" } };
    if (method === "GET") {
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    } else {
      init.body = JSON.stringify(params);
      (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    }
    let res: Response;
    try {
      res = await fetcher(url.toString(), init);
    } catch {
      throw new ToolFailure("The gematria API could not be reached. Try again.");
    }
    const body: any = await res.json().catch(() => null);
    if (!res.ok) throw new ToolFailure(body?.error ?? `The gematria API returned HTTP ${res.status}`);
    return body;
  };
}

// ---------------------------------------------------------------------------------------------
// JSON-RPC

type JsonRpcId = string | number | null;
interface JsonRpcMessage {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method?: string;
  params?: any;
}

class RpcError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

async function callTool(name: string, args: any) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${name}`);
  try {
    const data = await tool.call(args ?? {});
    return { content: [{ type: "text", text: JSON.stringify(data, null, 1) }], structuredContent: data };
  } catch (e) {
    if (e instanceof ToolFailure) return { content: [{ type: "text", text: e.message }], isError: true };
    throw e;
  }
}

async function dispatch(msg: JsonRpcMessage): Promise<unknown> {
  switch (msg.method) {
    case "initialize": {
      const requested = msg.params?.protocolVersion;
      return {
        protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS.map(({ call, ...t }) => t) };
    case "tools/call":
      return callTool(msg.params?.name, msg.params?.arguments);
    default:
      throw new RpcError(-32601, `Method not found: ${msg.method}`);
  }
}

async function handleOne(msg: JsonRpcMessage): Promise<object | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  const isNotification = msg.id === undefined;
  try {
    const result = await dispatch(msg);
    return isNotification ? null : { jsonrpc: "2.0", id: msg.id, result };
  } catch (e) {
    if (isNotification) return null;
    const code = e instanceof RpcError ? e.code : -32603;
    const message = e instanceof Error ? e.message : "Internal error";
    return { jsonrpc: "2.0", id: msg.id, error: { code, message } };
  }
}

// ---------------------------------------------------------------------------------------------
// HTTP

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function authorized(request: Request, env: Env): boolean {
  const m = (request.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  return !!m && !!env.API_KEY && m[1].trim() === env.API_KEY;
}

export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  if (!authorized(request, env)) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized: send Authorization: Bearer <key>" } },
      { status: 401, headers: { ...CORS, "WWW-Authenticate": 'Bearer realm="gematria-mcp"' } },
    );
  }
  // Every request must carry the key, OPTIONS included.
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  if (path !== "/mcp" && path !== "/") return Response.json({ error: "Not found. The MCP endpoint is /mcp" }, { status: 404, headers: CORS });
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { ...CORS, Allow: "POST" } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: CORS });
  }

  api = makeApi(env, fetcher);
  const messages = Array.isArray(body) ? body : [body];
  const responses = (await Promise.all(messages.map((m) => handleOne(m as JsonRpcMessage)))).filter((r) => r !== null);
  if (responses.length === 0) return new Response(null, { status: 202, headers: CORS });
  return Response.json(Array.isArray(body) ? responses : responses[0], { headers: CORS });
}
