import { describe, expect, it, vi } from "vitest";
import { EVENTS_PATH, LIVE_HOST, MAX_BATCH, MAX_BODY } from "../src/usage-events.ts";
import worker from "./index.js";

const VISIT = "0b0e6f0e-1f0a-4a55-9d0c-2f7a4f1f6c11";
const click = { event: "ui_click", view: "playing", at: 12, target: "pause" };

function makeEnv(allowed = true) {
  return { EVENTS: { writeDataPoint: vi.fn() }, EVENTS_LIMIT: { limit: vi.fn(async () => ({ success: allowed })) } };
}

function post(body, { origin = `https://${LIVE_HOST}`, path = EVENTS_PATH, method = "POST" } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const request = new Request(`https://${LIVE_HOST}${path}`, {
    method,
    headers: { Origin: origin },
    body: method === "POST" ? text : undefined,
  });
  Object.defineProperty(request, "cf", { value: { country: "US" } });
  return request;
}

const batch = (events, more = {}) => ({ visit: VISIT, device: "tablet", events, ...more });

describe("usage events endpoint", () => {
  it("stores one data point per event, in the documented column order", async () => {
    const env = makeEnv();
    const start = { event: "start_level", view: "playing", at: 3, target: "1", source: "play" };
    const clear = { event: "clear_level", view: "level_clear", at: 40, target: "1", variant: "3", result: "all_cheese" };
    const res = await worker.fetch(post(batch([start, clear])), env);
    expect(res.status).toBe(204);
    expect(env.EVENTS.writeDataPoint.mock.calls.map(([p]) => p)).toEqual([
      { indexes: [expect.any(String)], blobs: ["start_level", "playing", "1", "", "", "play", "US", "tablet", VISIT], doubles: [3] },
      { indexes: [expect.any(String)], blobs: ["clear_level", "level_clear", "1", "3", "all_cheese", "", "US", "tablet", VISIT], doubles: [40] },
    ]);
  });

  it("gives every event its own index, so a batch is not sampled", async () => {
    const env = makeEnv();
    await worker.fetch(post(batch([click, click, click])), env);
    expect(new Set(env.EVENTS.writeDataPoint.mock.calls.map(([p]) => p.indexes[0])).size).toBe(3);
  });

  it("drops unknown events and views, and anything that could be typed text, and keeps the rest", async () => {
    const env = makeEnv();
    const bad = [
      { ...click, event: "made_up" },
      { ...click, view: "/playing" },
      { ...click, target: "a grey mouse" },
      { ...click, target: "x".repeat(41) },
      { ...click, target: 5 },
      null,
    ];
    const res = await worker.fetch(post(batch([...bad, click])), env);
    expect(res.status).toBe(204);
    expect(env.EVENTS.writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["another site", post(batch([click]), { origin: "https://example.com" }), 403],
    ["too long", post("x".repeat(MAX_BODY + 1)), 413],
    ["not JSON", post("nope"), 400],
    ["JSON null", post("null"), 400],
    ["no visit id", post(batch([click], { visit: "me" })), 400],
    ["an unknown device", post(batch([click], { device: "fridge" })), 400],
    ["too many events", post(batch(Array(MAX_BATCH + 1).fill(click))), 400],
  ])("refuses a request that is %s", async (_, request, status) => {
    const env = makeEnv();
    expect((await worker.fetch(request, env)).status).toBe(status);
    expect(env.EVENTS.writeDataPoint).not.toHaveBeenCalled();
  });

  it("stores nothing over the rate limit", async () => {
    const env = makeEnv(false);
    expect((await worker.fetch(post(batch([click])), env)).status).toBe(429);
    expect(env.EVENTS.writeDataPoint).not.toHaveBeenCalled();
  });

  it("answers 404 without the binding, for other paths and for other methods", async () => {
    const responses = [
      await worker.fetch(post(batch([click])), {}),
      await worker.fetch(post(batch([click]), { path: "/assets/gone.js" }), makeEnv()),
      await worker.fetch(post("", { method: "GET" }), makeEnv()),
    ];
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404]);
    expect(responses.map((r) => r.headers.get("Cache-Control"))).toEqual(["no-store", "no-store", "no-store"]);
  });
});
