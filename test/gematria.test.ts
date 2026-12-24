import { describe, expect, it } from "vitest";
import { calculate, toHebrewNumeral } from "../src/gematria";
import worker from "../src/index";

describe("calculate", () => {
  it("computes standard values", () => {
    expect(calculate("שלום").values.standard).toBe(376);
    expect(calculate("חי").values.standard).toBe(18);
    expect(calculate("אמת").values.standard).toBe(441);
  });
  it("computes gadol, katan, ordinal", () => {
    const r = calculate("שלום");
    expect(r.values.gadol).toBe(936); // ם = 600
    expect(r.values.katan).toBe(3 + 3 + 6 + 4);
    expect(r.values.ordinal).toBe(21 + 12 + 6 + 13);
  });
  it("applies the atbash cipher as letter substitution", () => {
    expect(calculate("ששך").atbash).toBe("בבל");
    expect(calculate("לב קמי").atbash).toBe("כש דים");
    expect(calculate("אב").letters.map((l) => l.atbash)).toEqual(["ת", "ש"]);
  });
  it("ignores niqqud and non-letters", () => {
    expect(calculate("שָׁלוֹם!").values.standard).toBe(376);
    expect(calculate("בְּרֵאשִׁית").values.standard).toBe(913);
  });
  it("gives English ordinal for Latin text", () => {
    expect(calculate("abc").english_ordinal).toBe(6);
    expect(calculate("שלום").english_ordinal).toBeNull();
  });
});

describe("toHebrewNumeral", () => {
  it.each([
    [1, "א׳"],
    [15, "ט״ו"],
    [16, "ט״ז"],
    [18, "י״ח"],
    [376, "שע״ו"],
    [913, "תתקי״ג"],
    [5786, "ה׳תשפ״ו"],
    [5000, "ה׳"],
  ])("%i → %s", (n, s) => expect(toHebrewNumeral(n)).toBe(s));
});

const call = (path: string, init?: RequestInit) => worker.fetch(new Request("https://x" + path, init));
const rpc = (body: unknown) =>
  call("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("HTTP API", () => {
  it("handles query, path and POST forms", async () => {
    for (const res of [
      await call("/gematria?text=" + encodeURIComponent("שלום")),
      await call("/gematria/" + encodeURIComponent("שלום")),
      await call("/gematria", { method: "POST", body: JSON.stringify({ text: "שלום" }) }),
    ]) {
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).values.standard).toBe(376);
    }
  });
  it("rejects missing text", async () => {
    expect((await call("/gematria")).status).toBe(400);
  });
});

describe("MCP", () => {
  it("initializes, lists and calls tools", async () => {
    const init: any = await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list: any = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    expect(list.result.tools.map((t: any) => t.name)).toContain("calculate_gematria");
    const res: any = await (
      await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calculate_gematria", arguments: { text: "שלום" } } })
    ).json();
    expect(res.result.structuredContent.values.standard).toBe(376);
    const cmp: any = await (
      await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "compare_gematria", arguments: { texts: ["יין", "סוד"] } } })
    ).json();
    expect(cmp.result.structuredContent.equal_in).toContain("standard");
  });
  it("returns method-not-found errors", async () => {
    const r: any = await (await rpc({ jsonrpc: "2.0", id: 9, method: "nope" })).json();
    expect(r.error.code).toBe(-32601);
  });
});

import { transliterate } from "../src/transliterate";

describe("transliterate", () => {
  it.each([
    ["Daniel", "דניאל"],
    ["James", "ג׳יימס"],
    ["Anthropic", "אנת׳רופיק"],
    ["Christopher", "כריסטופר"],
    ["Kevin", "קווין"],
    ["Steve", "סטיב"],
    ["Maltz", "מלץ"],
    ["Noah", "נואה"],
    ["Rich", "ריץ׳"],
    ["hello world", "הלו וורלד"],
    ["New York", "ניו יורק"],
  ])("%s → %s", (en, he) => expect(transliterate(en)).toBe(he));

  it("keeps Hebrew and punctuation as is", () => {
    expect(transliterate("שלום, Dan!")).toBe("שלום, דן!");
  });

  it("is available over HTTP and MCP", async () => {
    const r: any = await (await call("/transliterate?text=Dan")).json();
    expect(r).toMatchObject({ hebrew: "דן", gematria: { standard: 54 } });
    const g: any = await (await call("/gematria?text=Dan&transliterate=true")).json();
    expect(g).toMatchObject({ transliterated: "דן", values: { standard: 54 } });
    const m: any = await (
      await rpc({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "english_to_hebrew", arguments: { text: "Dan" } } })
    ).json();
    expect(m.result.structuredContent.hebrew).toBe("דן");
  });
});
