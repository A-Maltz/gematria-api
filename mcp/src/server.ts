// Remote MCP server (Streamable HTTP, stateless, JSON responses) for the Tanach Gematria API.
// Every tool calls the REST API over HTTP; this Worker never touches the database.
// Every request must carry `Authorization: Bearer <API_KEY>`.

export interface Env {
  API_URL: string; // e.g. https://gematria.allotify.dev
  API_KEY: string;
}

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "tanach-gematria", title: "Tanach Gematria", version: "3.0.0" };

const INSTRUCTIONS =
  "Gematria and Torah-study tools over all of Tanach: an index of every verse and every 1-, 2- and 3-word sequence " +
  "(Westminster Leningrad Codex, standard gematria, final letters counted as regular letters), the full letter text " +
  "for Torah codes and long phrases, the Jewish calendar, and Sefaria's library of Gemara, Midrash and commentaries. " +
  "Use them whenever the user asks about gematria, numerical equivalences, a Hebrew name, a verse, a parsha, a " +
  "Hebrew date, Torah codes, or what Chazal and the meforshim learn from a pasuk. Never compute gematria by hand; " +
  "call a tool. Cite the verse references the tools return. For a dvar Torah or a simcha, start with simcha_gematria.";

const SCOPE = {
  type: "string",
  description:
    'Optional. Limit to "torah", "neviim", "ketuvim", one book ("Psalms", "תהלים"), or a parsha ("parsha Vayechi", ' +
    '"פרשת נח").',
};
const KIND = {
  type: "string",
  enum: ["any", "word", "phrase", "verse"],
  description: 'Optional. "word" = single words, "phrase" = 2–3 word sequences, "verse" = whole verses. Default "any".',
};
const REF = { type: "string", description: "A verse: 'Genesis 1:1', 'Gen 1 1', '1 Kings 3:5', 'בראשית א:א'." };
const LIMIT = (max: number, def: number) => ({ type: "integer", minimum: 1, maximum: max, description: `Optional, default ${def}.` });
const OFFSET = { type: "integer", minimum: 0, description: "Optional, for paging." };
const DATE = { type: "string", description: "Optional civil date YYYY-MM-DD; default today." };

const READ_ONLY = { readOnlyHint: true, openWorldHint: false };
const OPEN = { readOnlyHint: true, openWorldHint: true };

const TOOLS = [
  // ---- Gematria and matches
  {
    name: "search_tanach_gematria",
    title: "Find Tanach matches by gematria",
    description:
      "The main tool. Find words, 2–3 word phrases and verses in Tanach whose gematria equals a value. Accepts a " +
      "number (26), a Hebrew word or phrase (משה), or a name — a full Hebrew name (אברהם אבינו) or English ('David " +
      "Cohen'; common Jewish names get their usual Hebrew spelling, others are spelled by sound). Several words are " +
      "added together. Returns the value, the Hebrew used, and up to 20 matches with text, how often each occurs, and " +
      "the first verse it appears in, ranked by frequency. Filter with scope (Torah, a book, or a parsha) and kind; " +
      "page with offset. Use it for 'what equals X' and 'what has the same gematria as my name'.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "A number, Hebrew text, or an English word or name." },
        scope: SCOPE,
        kind: KIND,
        limit: LIMIT(20, 20),
        offset: OFFSET,
      },
      required: ["query"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/search", { q: a.query, scope: a.scope, kind: a.kind, limit: a.limit, offset: a.offset }),
  },
  {
    name: "calculate_gematria",
    title: "Calculate gematria in every method",
    description:
      "The value of Hebrew text without searching Tanach, in eight methods: standard, gadol (finals 500–900), katan, " +
      "ordinal (siduri), kolel (+1), kadmi (triangular), perati (squares) and milui (letters spelled out, א=אלף=111). " +
      "Also the atbash, albam and avgad cipher texts with their values, a letter-by-letter and word-by-word " +
      "breakdown, and the Hebrew numeral. Set transliterate=true for English text. Use it to show the working or for " +
      "a method other than standard.",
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
    name: "compare_gematria",
    title: "Compare gematria",
    description:
      "Check whether 2 to 20 words or names have the same gematria and in which of the eight methods or three ciphers. " +
      "Also reports the difference and whether they are equal im hakolel (within 1). All-English inputs are also " +
      "compared in English gematria. Use it to verify a claim like 'יין = סוד'.",
    inputSchema: {
      type: "object",
      properties: { texts: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 20 } },
      required: ["texts"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/compare", { texts: a.texts }, "POST"),
  },
  {
    name: "solve_gematria_equation",
    title: "Solve gematria arithmetic",
    description:
      "Evaluate or solve arithmetic on Hebrew words and names: 'משה + ? = 700', 'דוד + שרה', '(אהבה + אחד) * 2', " +
      "'אמת - שקר = ?'. Words count by standard gematria; English names are spelled in Hebrew first. One ? is allowed. " +
      "Returns each term's value, the answer, and the top Tanach matches for the answer. Use it for 'what do X and Y " +
      "add up to', 'what must be added to X to reach N', or checking an equation.",
    inputSchema: {
      type: "object",
      properties: { expression: { type: "string", description: "Words, numbers, + - * / ( ), one optional ?, and =." }, scope: SCOPE },
      required: ["expression"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/equation", { expr: a.expression, scope: a.scope }),
  },
  {
    name: "find_longer_phrases",
    title: "Find phrases of any length with a value",
    description:
      "Find runs of consecutive words (4 to 50 words, default 4–12) whose standard gematria equals a value, within one " +
      "verse or across verses. This goes beyond the 1–3 word index. Give a number, or Hebrew text to use its value. " +
      "Returns every phrase with its reference and starting word. Use it when short matches aren't enough, or for " +
      "'a phrase that equals my name's value'.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "A number or Hebrew text." },
        min_words: { type: "integer", minimum: 1, maximum: 50 },
        max_words: { type: "integer", minimum: 1, maximum: 50 },
        cross_verses: { type: "boolean", description: "Optional. true to let phrases run across verse breaks." },
        scope: SCOPE,
        limit: LIMIT(100, 20),
        offset: OFFSET,
      },
      required: ["query"],
    },
    annotations: READ_ONLY,
    call: (a: any) =>
      api("/phrases", {
        q: a.query, min_words: a.min_words, max_words: a.max_words, cross_verses: a.cross_verses ? "true" : undefined,
        scope: a.scope, limit: a.limit, offset: a.offset,
      }),
  },
  {
    name: "number_profile",
    title: "Everything about a number",
    description:
      "Describe a number: its Hebrew numeral (5787 → ה׳תשפ״ז, 15 → ט״ו), prime factors, divisors, notable facts " +
      "(prime, square, triangular, multiple of 18 or 26), which Hebrew year it stands for, how many words, phrases " +
      "and verses in Tanach have that value, and the top matches. Use it to write a number in Hebrew or to explain " +
      "what is special about a number.",
    inputSchema: { type: "object", properties: { number: { type: "integer", minimum: 1, maximum: 10000000 } }, required: ["number"] },
    annotations: READ_ONLY,
    call: (a: any) => api("/number", { n: a.number }),
  },
  // ---- English
  {
    name: "english_gematria",
    title: "English gematria",
    description:
      "Gematria of English text on the Hebrew pattern continued: a–i = 1–9, j–r = 10–90, s–z = 100–800; also reduced, " +
      "ordinal, reverse ordinal, kolel, triangular and squares, and the English atbash (a↔z), albam (= ROT13) and " +
      "avgad ciphers with their values. Also returns Tanach matches for the English value and the name spelled in " +
      "Hebrew with its own value. Use it when the user wants the gematria of English words themselves.",
    inputSchema: { type: "object", properties: { text: { type: "string" }, scope: SCOPE }, required: ["text"] },
    annotations: READ_ONLY,
    call: (a: any) => api("/english", { text: a.text, scope: a.scope }),
  },
  {
    name: "english_to_hebrew",
    title: "Spell English in Hebrew letters",
    description:
      "Spell English words or names in Hebrew letters (transliteration, not translation). About 250 common Jewish " +
      "and biblical names and surnames get their conventional spelling (Sarah → שרה, Moses → משה, Cohen → כהן); " +
      "other words are spelled by sound the way Israelis write them (James → ג׳יימס). Returns the spelling and its " +
      "gematria.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    annotations: READ_ONLY,
    call: (a: any) => api("/transliterate", { text: a.text }),
  },
  // ---- Text of Tanach
  {
    name: "get_verse",
    title: "Get a verse or chapter",
    description:
      "The Hebrew text (with and without vowels), JPS 1917 English translation, and gematria of a verse, or of every " +
      "verse in a chapter with the chapter's total. For one verse it also gives each word's value and other verses " +
      "with the same total. " +
      "References in English or Hebrew: 'Genesis 1:1', 'Psalms 23', 'בראשית א:א'.",
    inputSchema: { type: "object", properties: { ref: { type: "string", description: "Book, chapter and optional verse." } }, required: ["ref"] },
    annotations: OPEN,
    call: (a: any) => api("/verse", { ref: a.ref }),
  },
  {
    name: "find_occurrences",
    title: "Find where a word or phrase appears",
    description:
      "Every place an exact Hebrew word, 2–3 word phrase, or verse appears in Tanach (vowels ignored), with references " +
      "and vowelled text, and the total count. Use it for 'where does X appear' and 'how many times', or to show all " +
      "the places a search match comes from.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "Hebrew word or phrase, e.g. ויאמר משה" }, scope: SCOPE, limit: LIMIT(200, 50), offset: OFFSET },
      required: ["text"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/occurrences", { text: a.text, scope: a.scope, limit: a.limit, offset: a.offset }),
  },
  {
    name: "verses_for_name",
    title: "Verse for a name (pasuk l'shmo)",
    description:
      "Find the verses that begin with the first letter of a name and end with its last letter — the verse many say " +
      "for their name at the end of Shemoneh Esrei. Verses that contain the name itself come first. Accepts Hebrew or " +
      "English names. Use it for 'what is my pasuk', bar mitzvah and naming gifts.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, scope: SCOPE, limit: LIMIT(50, 20), offset: OFFSET }, required: ["name"] },
    annotations: READ_ONLY,
    call: (a: any) => api("/name-verses", { name: a.name, scope: a.scope, limit: a.limit, offset: a.offset }),
  },
  {
    name: "find_acrostic",
    title: "Find roshei or sofei teivot",
    description:
      "Find consecutive words within a verse whose first letters (roshei teivot) or last letters (sofei teivot) spell " +
      "a word or name, e.g. the first letters of שתי לחם ולקחת מידם spell שלום. Returns each verse, the words and " +
      "where they start. Use it for hidden names and acronyms in the text.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The word or name to spell (Hebrew or English)." },
        type: { type: "string", enum: ["roshei", "sofei"], description: "Optional, default roshei (first letters)." },
        scope: SCOPE,
        limit: LIMIT(50, 20),
        offset: OFFSET,
      },
      required: ["text"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/acrostic", { text: a.text, type: a.type, scope: a.scope, limit: a.limit, offset: a.offset }),
  },
  {
    name: "find_torah_codes",
    title: "Find Torah codes (equidistant letters)",
    description:
      "Search for a word spelled by letters at equal spacing (equidistant letter sequences, 'Torah codes', dilugim), " +
      "forward and backward, with spaces removed. Default scope is the Torah. Two modes: an open search over a range " +
      "of skips (it stops early to stay fast and returns next_min_skip to continue), or from_first_letter=true, which " +
      "starts at the first occurrence of the word's first letter (optionally after a start verse) and tries every " +
      "skip — e.g. from the first ת of Genesis every 50th letter spells תורה. Each result gives the skip and the " +
      "verse of every letter, and expected_by_chance says how many a random text would give.",
    inputSchema: {
      type: "object",
      properties: {
        term: { type: "string", description: "Hebrew word, 2–12 letters." },
        scope: { ...SCOPE, description: "Optional, default torah. A book (Genesis), section, or parsha." },
        skip: { type: "integer", minimum: 1, description: "Optional. Search one exact skip." },
        min_skip: { type: "integer", minimum: 1 },
        max_skip: { type: "integer", minimum: 1 },
        from_first_letter: { type: "boolean" },
        start: { type: "string", description: "Optional verse to start from, e.g. Genesis 1:1 (implies from_first_letter)." },
        limit: LIMIT(100, 20),
      },
      required: ["term"],
    },
    annotations: READ_ONLY,
    call: (a: any) =>
      api("/torah-codes", {
        term: a.term, scope: a.scope, skip: a.skip, min_skip: a.min_skip, max_skip: a.max_skip,
        from_first_letter: a.from_first_letter ? "true" : undefined, start: a.start, limit: a.limit,
      }),
  },
  {
    name: "find_shoresh",
    title: "Find the shoresh (root) of a word",
    description:
      "The shoresh of a Hebrew word as written in Tanach (prefixes, suffixes and vowels are handled: וַיִּשְׁלַח → שלח), " +
      "with its dictionary form, meaning and part of speech — or, given root, the root directly. Returns every " +
      "dictionary word from that root (ראש → ראש head, ראשון, ראשית), its most common written forms with counts and " +
      "first verse, the root's gematria, and words that share its value. Data: Open Scriptures Hebrew Bible and BDB " +
      "roots. Use it for 'what is the root of X', 'what words come from the same root', or word-study in a dvar Torah.",
    inputSchema: {
      type: "object",
      properties: {
        word: { type: "string", description: "A Hebrew word as it appears, e.g. בראשית" },
        root: { type: "string", description: "Or a root, e.g. ברא" },
        scope: SCOPE,
        limit: LIMIT(100, 20),
      },
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/root", { word: a.word, root: a.root, scope: a.scope, limit: a.limit }),
  },
  // ---- Calendar
  {
    name: "hebrew_date",
    title: "Hebrew date, parsha and the year's gematria",
    description:
      "Convert a civil date (default today) to the Hebrew date, with the parsha of that week and its aliyot, holidays " +
      "that day and in the next three weeks, the daf yomi, and the gematria of the Hebrew year with Tanach matches " +
      "(תשפ״ז = 787). Set after_sunset for an evening date, israel for the Israeli parsha schedule.",
    inputSchema: { type: "object", properties: { date: DATE, after_sunset: { type: "boolean" }, israel: { type: "boolean" } } },
    annotations: READ_ONLY,
    call: (a: any) => api("/date", { date: a.date, after_sunset: a.after_sunset ? "true" : undefined, israel: a.israel ? "true" : undefined }),
  },
  {
    name: "hebrew_birthday",
    title: "Hebrew birthday and bar/bat mitzvah",
    description:
      "From a civil birth date, the Hebrew birth date and the Hebrew birthday at a given age (default 13, use 12 for a " +
      "bat mitzvah), with the parsha of that Shabbat. Handles Adar in leap years. Set after_sunset if born after sunset.",
    inputSchema: {
      type: "object",
      properties: { date: { type: "string", description: "Birth date YYYY-MM-DD." }, age: { type: "integer", minimum: 1, maximum: 120 }, after_sunset: { type: "boolean" }, israel: { type: "boolean" } },
      required: ["date"],
    },
    annotations: READ_ONLY,
    call: (a: any) =>
      api("/birthday", { date: a.date, age: a.age, after_sunset: a.after_sunset ? "true" : undefined, israel: a.israel ? "true" : undefined }),
  },
  {
    name: "get_parsha",
    title: "A parsha and gematria inside it",
    description:
      "A weekly parsha by name (any spelling: Shemos, Shemot, שמות) or the one for a date: its verses, aliyot, " +
      "verse/word/letter counts, and the value of its name. With query, also the top gematria matches for that value " +
      "inside the parsha — for a dvar Torah connecting a name or number to the week's reading.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, date: DATE, query: { type: "string", description: "Optional number, Hebrew or English to match inside the parsha." } } },
    annotations: READ_ONLY,
    call: (a: any) => api("/parsha", { name: a.name, date: a.name ? undefined : a.date, q: a.query }),
  },
  {
    name: "simcha_gematria",
    title: "Gematria for a simcha or dvar Torah",
    description:
      "Everything for a bris, baby naming, bar or bat mitzvah, wedding, or memorial in one call. Give 1–6 names " +
      "(Hebrew or English) and optionally the date. Returns each name's value, numeral, atbash, top Tanach matches, " +
      "verse for the name, and matches inside that week's parsha; the names' combined value and its matches; and the " +
      "Hebrew date, parsha and year gematria. Start here for any dvar Torah about people, then use torah_sources on " +
      "the verses it finds.",
    inputSchema: {
      type: "object",
      properties: {
        names: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 6 },
        date: DATE,
        occasion: { type: "string", description: "Optional, e.g. bar mitzvah, wedding." },
      },
      required: ["names"],
    },
    annotations: READ_ONLY,
    call: (a: any) => api("/simcha", { names: a.names, date: a.date, occasion: a.occasion }, "POST"),
  },
  // ---- What is learned from a verse
  {
    name: "torah_sources",
    title: "What Chazal and the meforshim learn from a verse",
    description:
      "Every work that cites a verse, from Sefaria's library: Gemara (Bavli and Yerushalmi), Mishnah, Midrash, " +
      "Targum, rishonim, acharonim, halacha, Kabbalah and Chasidut, each with its period (Tannaim, Amoraim, Geonim, " +
      "Rishonim, Acharonim, Modern), date, references and links, and a Hebrew/English excerpt for the first few. " +
      "Filter with category (gemara, midrash, commentary, halacha, kabbalah, chasidut…) and era (chazal, rishonim, " +
      "acharonim…). Use it for 'what does the Gemara learn from this pasuk', 'what do the rishonim say', or to deepen " +
      "a dvar Torah. Then read_commentary for a full commentary.",
    inputSchema: {
      type: "object",
      properties: {
        ref: REF,
        category: { type: "string", description: "Optional: gemara, mishnah, midrash, targum, commentary, halacha, kabbalah, chasidut, musar, thought." },
        era: { type: "string", description: "Optional: tannaim, amoraim, chazal, geonim, rishonim, acharonim, modern." },
        limit: LIMIT(50, 15),
        offset: OFFSET,
        excerpts: { type: "integer", minimum: 0, maximum: 15, description: "How many of the results get a text excerpt (default 6)." },
      },
      required: ["ref"],
    },
    annotations: OPEN,
    call: (a: any) => api("/sources", { ref: a.ref, category: a.category, era: a.era, limit: a.limit, offset: a.offset, excerpts: a.excerpts }),
  },
  {
    name: "read_commentary",
    title: "Read a commentary on a verse",
    description:
      "The full text of one commentator on a verse, in Hebrew and (where Sefaria has it) English: Rashi, Ramban, " +
      "Ibn Ezra, Rashbam, Sforno, Or HaChaim, Baal HaTurim, Kli Yakar, and others. If the name isn't found, returns " +
      "the commentators available on that verse. Use it after torah_sources, or whenever the user asks what Rashi " +
      "(or another) says.",
    inputSchema: { type: "object", properties: { ref: REF, commentator: { type: "string", description: "e.g. Rashi, Ramban, Ibn Ezra, רש\"י" } }, required: ["ref", "commentator"] },
    annotations: OPEN,
    call: (a: any) => api("/commentary", { ref: a.ref, commentator: a.commentator }),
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
