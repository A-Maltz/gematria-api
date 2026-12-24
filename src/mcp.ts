// A minimal, stateless MCP server over Streamable HTTP (JSON responses, no SSE).
// Spec: https://modelcontextprotocol.io/specification

import { calculate, METHODS, toHebrewNumeral } from "./gematria";
import { transliterate } from "./transliterate";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "gematria", title: "Gematria", version: "1.0.0" };

const INSTRUCTIONS =
  "Use these tools whenever the user asks for the gematria (numerical value) of a Hebrew word or phrase, " +
  "or wants a number written as a Hebrew numeral. Prefer these tools over mental arithmetic.";

const TOOLS = [
  {
    name: "calculate_gematria",
    title: "Calculate gematria",
    description:
      "Calculate the gematria of Hebrew text. Returns totals for several methods " +
      `(${Object.keys(METHODS).join(", ")}), a letter-by-letter breakdown, ` +
      "and the text transformed by the atbash cipher (א↔ת, ב↔ש, …; e.g. ששך → בבל). " +
      "Niqqud and cantillation are ignored. Pass Hebrew text. For English words or names, " +
      "use english_to_hebrew instead (or set transliterate: true here).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The word or phrase, e.g. שלום" },
        transliterate: {
          type: "boolean",
          description: "If true, spell English text in Hebrew letters first, then calculate. Default false.",
        },
      },
      required: ["text"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "english_to_hebrew",
    title: "Spell English in Hebrew letters",
    description:
      "Spell English words or names in Hebrew letters by sound (transliteration, not translation), " +
      "the way Israelis write English names: e.g. Daniel → דניאל, James → ג׳יימס, Anthropic → אנת׳רופיק. " +
      "Returns the Hebrew spelling and its gematria. English spelling is ambiguous, so this is a rule-based " +
      "approximation; if you know the conventional Hebrew spelling of a name, you may prefer to pass that " +
      "to calculate_gematria directly.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "English text, e.g. Daniel" },
      },
      required: ["text"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "compare_gematria",
    title: "Compare gematria",
    description:
      "Calculate the gematria of several Hebrew words or phrases and report which methods give equal values.",
    inputSchema: {
      type: "object",
      properties: {
        texts: {
          type: "array",
          items: { type: "string" },
          minItems: 2,
          maxItems: 20,
          description: "Two or more words or phrases to compare.",
        },
      },
      required: ["texts"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "number_to_hebrew",
    title: "Number to Hebrew numeral",
    description: "Write a number (1 to 999999) as a Hebrew numeral, e.g. 5786 → ה׳תשפ״ו.",
    inputSchema: {
      type: "object",
      properties: {
        number: { type: "integer", minimum: 1, maximum: 999999 },
      },
      required: ["number"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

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

function toolResult(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function toolError(message: string) {
  return { content: [{ type: "text", text: message }], isError: true };
}

function callTool(name: string, args: any) {
  switch (name) {
    case "calculate_gematria": {
      if (typeof args?.text !== "string" || !args.text.trim()) return toolError("`text` must be a non-empty string.");
      if (args.transliterate === true) {
        const hebrew = transliterate(args.text);
        return toolResult({ ...calculate(hebrew), input: args.text, transliterated: hebrew });
      }
      return toolResult(calculate(args.text));
    }
    case "english_to_hebrew": {
      if (typeof args?.text !== "string" || !args.text.trim()) return toolError("`text` must be a non-empty string.");
      const hebrew = transliterate(args.text);
      return toolResult({ input: args.text, hebrew, gematria: calculate(hebrew).values });
    }
    case "compare_gematria": {
      const texts = args?.texts;
      if (!Array.isArray(texts) || texts.length < 2 || !texts.every((t) => typeof t === "string")) {
        return toolError("`texts` must be an array of at least two strings.");
      }
      const results = texts.slice(0, 20).map(calculate);
      const methods = Object.keys(results[0].values) as (keyof (typeof results)[0]["values"])[];
      const equal_in = methods.filter((m) => results.every((r) => r.values[m] === results[0].values[m]));
      return toolResult({
        results: results.map((r) => ({ input: r.input, values: r.values })),
        equal_in,
      });
    }
    case "number_to_hebrew": {
      const n = args?.number;
      if (!Number.isInteger(n) || n < 1 || n > 999999) return toolError("`number` must be an integer from 1 to 999999.");
      return toolResult({ number: n, hebrew: toHebrewNumeral(n) });
    }
    default:
      throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

function dispatch(msg: JsonRpcMessage): unknown {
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
      return { tools: TOOLS };
    case "tools/call":
      return callTool(msg.params?.name, msg.params?.arguments ?? {});
    default:
      throw new RpcError(-32601, `Method not found: ${msg.method}`);
  }
}

function handleOne(msg: JsonRpcMessage): object | null {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  const isNotification = msg.id === undefined;
  try {
    const result = dispatch(msg);
    return isNotification ? null : { jsonrpc: "2.0", id: msg.id, result };
  } catch (e) {
    if (isNotification) return null;
    const code = e instanceof RpcError ? e.code : -32603;
    const message = e instanceof Error ? e.message : "Internal error";
    return { jsonrpc: "2.0", id: msg.id, error: { code, message } };
  }
}

export async function handleMcp(request: Request, headers: Record<string, string>): Promise<Response> {
  if (request.method === "GET") {
    // No server-initiated stream is offered.
    return new Response("Method Not Allowed", { status: 405, headers: { ...headers, Allow: "POST" } });
  }
  if (request.method === "DELETE") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  }
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers });
  }

  const responses = Array.isArray(body)
    ? body.map((m) => handleOne(m)).filter((r) => r !== null)
    : [handleOne(body as JsonRpcMessage)].filter((r) => r !== null);

  if (responses.length === 0) return new Response(null, { status: 202, headers });
  return Response.json(Array.isArray(body) ? responses : responses[0], { headers });
}
