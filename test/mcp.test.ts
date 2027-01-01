import { describe, expect, it } from "vitest";
import { handle } from "../mcp/src/server";

const env = { API_URL: "https://api.test", API_KEY: "MCON_368" };
const AUTH = { Authorization: "Bearer MCON_368", "Content-Type": "application/json" };

function fakeApi(body: unknown = { ok: true }, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const rpc = (body: unknown, fetcher = fakeApi().fetcher, headers: Record<string, string> = AUTH) =>
  handle(new Request("https://mcp.test/mcp", { method: "POST", headers, body: JSON.stringify(body) }), env, fetcher);

describe("MCP auth", () => {
  it("rejects requests without the key", async () => {
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: {} };
    expect((await rpc(init, undefined, { "Content-Type": "application/json" })).status).toBe(401);
    expect((await rpc(init, undefined, { Authorization: "Bearer nope" })).status).toBe(401);
    expect((await handle(new Request("https://mcp.test/mcp"), env)).status).toBe(401);
    expect((await handle(new Request("https://mcp.test/mcp", { method: "OPTIONS" }), env)).status).toBe(401);
  });
});

describe("MCP protocol", () => {
  it("initializes and lists tools", async () => {
    const init: any = await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list: any = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    const names = list.result.tools.map((t: any) => t.name);
    expect(names).toEqual(expect.arrayContaining(["search_tanach_gematria", "calculate_gematria", "find_occurrences", "get_verse"]));
    expect(list.result.tools.every((t: any) => !("call" in t) && t.description.length > 40)).toBe(true);
  });

  it("calls the REST API over HTTP with the key", async () => {
    const api = fakeApi({ value: 345, matches: [] });
    const res: any = await (
      await rpc(
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_tanach_gematria", arguments: { query: "משה", scope: "torah" } } },
        api.fetcher,
      )
    ).json();
    expect(res.result.structuredContent).toEqual({ value: 345, matches: [] });
    const url = new URL(api.calls[0].url);
    expect(url.origin + url.pathname).toBe("https://api.test/search");
    expect(url.searchParams.get("q")).toBe("משה");
    expect(url.searchParams.get("scope")).toBe("torah");
    expect(url.searchParams.has("kind")).toBe(false);
    expect((api.calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer MCON_368");
  });

  it("posts compare requests", async () => {
    const api = fakeApi({ equal_in: ["standard"] });
    await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "compare_gematria", arguments: { texts: ["יין", "סוד"] } } }, api.fetcher);
    expect(api.calls[0].init.method).toBe("POST");
    expect(JSON.parse(api.calls[0].init.body as string)).toEqual({ texts: ["יין", "סוד"] });
  });

  it("turns API errors into tool errors", async () => {
    const api = fakeApi({ error: "Could not read the reference" }, 400);
    const res: any = await (
      await rpc({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "get_verse", arguments: { ref: "Nowhere 1:1" } } }, api.fetcher)
    ).json();
    expect(res.result).toMatchObject({ isError: true, content: [{ text: "Could not read the reference" }] });
  });

  it("returns protocol errors", async () => {
    const res: any = await (await rpc({ jsonrpc: "2.0", id: 6, method: "nope" })).json();
    expect(res.error.code).toBe(-32601);
  });
});
