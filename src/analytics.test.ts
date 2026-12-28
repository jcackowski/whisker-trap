import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETIRED_CONTROLS, isControlName, levelNumber, startTracking, track, trackView } from "./analytics.ts";
import { EVENTS_PATH, LIVE_HOST, MAX_BATCH, VISIT_ID, type EventBatch } from "./usage-events.ts";

/** Every `data-track` name in the page and every `track:` name on a menu button. */
function controlNames(): string[] {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
  return [
    ...[...html.matchAll(/data-track="([^"]+)"/g)].map((m) => m[1]),
    ...[...main.matchAll(/\btrack: "([^"]+)"/g)].map((m) => m[1]),
  ];
}

describe("analytics", () => {
  it("numbers levels from 1", () => {
    expect(levelNumber(0)).toBe("1");
  });

  it("finds the tracked controls", () => {
    const names = controlNames();
    expect(names).toContain("pause");
    expect(names).toContain("play");
    expect(names).toContain("finish_level");
  });

  it("names every control by the naming rule", () => {
    expect(controlNames().filter((n) => !isControlName(n))).toEqual([]);
  });

  it("never reuses a retired control name", () => {
    expect(controlNames().filter((n) => RETIRED_CONTROLS.includes(n))).toEqual([]);
  });
});

describe("sending", () => {
  const sent = vi.fn();
  const storage = new Map<string, string>();
  const MOUSE = { coarse: false, width: 1920, height: 1080 };
  let stop = () => {};

  /** A page load at an address, with a page and window that only take listeners. */
  function open(href: string, { coarse, width, height } = MOUSE) {
    const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("location", new URL(href));
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("matchMedia", () => ({ matches: coarse }));
    vi.stubGlobal("screen", { width, height });
    vi.stubGlobal("navigator", { sendBeacon: sent });
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    stop = startTracking();
    return page;
  }
  const batches = (): EventBatch[] => sent.mock.calls.map(([, body]) => JSON.parse(body));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    stop();
    // The last screen shown is remembered between tests; the title is where each one starts.
    trackView("title");
    storage.clear();
    sent.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("sends events together a few seconds after the last one, each with its screen and only the slots it uses", () => {
    open(`https://${LIVE_HOST}/`);
    trackView("playing");
    track("start_level", { target: "1", source: "play" });
    expect(sent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toBe(EVENTS_PATH);
    const at = expect.any(Number);
    expect(batches()[0]).toEqual({
      visit: expect.stringMatching(VISIT_ID),
      device: "desktop",
      events: [
        { event: "page_view", view: "playing", at },
        { event: "start_level", view: "playing", at, target: "1", source: "play" },
      ],
    });
  });

  it("sends one page view for a screen shown twice", () => {
    open(`https://${LIVE_HOST}/`);
    trackView("paused");
    trackView("paused");
    vi.advanceTimersByTime(5000);
    expect(batches().flatMap((b) => b.events.map((e) => [e.event, e.view]))).toEqual([["page_view", "paused"]]);
  });

  it("sends a full batch at once, and what is left when the page is hidden", () => {
    const page = open(`https://${LIVE_HOST}/`);
    for (let i = 0; i <= MAX_BATCH; i++) track("ui_click", { target: "pause" });
    expect(batches().map((b) => b.events.length)).toEqual([MAX_BATCH]);
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    expect(batches().map((b) => b.events.length)).toEqual([MAX_BATCH, 1]);
  });

  it.each([
    ["phone", { coarse: true, width: 844, height: 390 }],
    ["tablet", { coarse: true, width: 820, height: 1180 }],
    ["desktop", { coarse: false, width: 1280, height: 580 }],
  ])("reports a %s", (device, display) => {
    open(`https://${LIVE_HOST}/`, display);
    track("app_install", {});
    vi.advanceTimersByTime(5000);
    expect(batches().map((b) => b.device)).toEqual([device]);
  });

  it("sends nothing off the live site, where randomUUID may not exist", () => {
    vi.stubGlobal("crypto", {});
    for (const href of ["http://192.168.1.20:5300/", "https://whisker-trap.jaycackowski.workers.dev/"]) {
      open(href);
      track("app_install", {});
      stop();
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it("stops counting a browser opened with ?stats=off until ?stats=on", () => {
    const visitTo = (path: string) => {
      open(`https://${LIVE_HOST}${path}`);
      track("app_install", {});
      stop();
      return sent.mock.calls.length;
    };
    expect(visitTo("/?stats=off")).toBe(0);
    expect(visitTo("/")).toBe(0);
    expect(visitTo("/?stats=on")).toBe(1);
    expect(visitTo("/")).toBe(2);
  });
});
