import { describe, it, expect, vi, afterEach } from "vitest";
import { setCache, wt_updateApplication } from "../data-cache";

afterEach(() => vi.unstubAllGlobals());
describe("changing a job the server added after the page loaded", () => {
  it("is still saved, and a failure is reported", async () => {
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })); vi.stubGlobal("fetch", f);
    setCache({ applications: [] });
    await wt_updateApplication("new-1", { status: "applied" });
    expect(f.mock.calls[0][0]).toContain("/api/data/applications/new-1"); expect(f.mock.calls[0][1]!.body).toContain("applied");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "no" }), { status: 500, headers: { "content-type": "application/json" } })));
    await expect(wt_updateApplication("new-1", { status: "applied" })).rejects.toThrow();
  });
});
