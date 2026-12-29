/**
 * Usage analytics: which screens, levels, settings and menu buttons get used, so the game can be tuned where it
 * matters (levels that are too hard, comfort settings people change).
 *
 * Events go to the site's own Worker (`worker/events.js`), which keeps them in Cloudflare's Workers Analytics Engine.
 * Only the live site sends any. Nothing is sent per move or per step, and no parameter carries a score or anything
 * that could identify a player. A visit is a random id made on each page load and never stored, so visits can't be
 * linked.
 *
 * Every event shares the same four slots. What each slot means is per event, documented here and in the tracking plan
 * (`internal/docs/analytics.md`).
 */
import {
  EVENTS_PATH,
  LIVE_HOST,
  MAX_BATCH,
  type EVENT_NAMES,
  type EventBatch,
  type SentEvent,
  type SLOTS,
  type TRACKED_VIEWS,
} from "./usage-events.ts";

/** The screens reported as page views. */
export type TrackedView = (typeof TRACKED_VIEWS)[number];

type Slot = (typeof SLOTS)[number];

/** A level as reported: its number from 1. */
type LevelNumber = string;

interface Events {
  page_view: Record<never, never>;
  ui_click: {
    /** The button's `data-track` name. */
    target: string;
  };
  start_level: {
    /** Level number. */
    target: LevelNumber;
    /**
     * play: first Play; continue: Keep playing on the title; from_start: Start from level 1; next: after a cleared
     * level; replay: Play again after the last level; retry: Try again after running out of lives; restart: Start
     * this level again from the pause menu.
     */
    source: "play" | "continue" | "from_start" | "next" | "replay" | "retry" | "restart";
  };
  clear_level: {
    /** Level number. */
    target: LevelNumber;
    /** Lives left: 1 to 3. */
    variant: string;
    /** all_cheese: the mouse ate the last piece; finished: Finish level with cheese left. */
    result: "all_cheese" | "finished";
  };
  lose_level: {
    /** Level number: all lives lost on it. */
    target: LevelNumber;
  };
  leave_level: {
    /** Level number: left for the title from the pause menu. */
    target: LevelNumber;
  };
  change_setting: {
    /** The setting. Never `swipe` or `arrow_buttons`: they are retired (see the tracking plan). */
    target: "cat_speed" | "buttons_side" | "sound";
    /** Its new value. */
    variant: "slow" | "normal" | "fast" | "on" | "off" | "left" | "right";
  };
  app_install: Record<never, never>;
  use_gamepad: {
    /** standard: the browser knows the controller's layout; other: it doesn't. Sent once a page load, on first use. */
    variant: "standard" | "other";
  };
}

/**
 * Event names that were sent once and are no longer. Analytics keeps their data under the name, so a name is never
 * reused for something else: type-checking fails if one comes back. Add the date it stopped and what replaced it.
 */
const RETIRED_EVENTS = [] as const satisfies readonly string[];

/** `data-track` names that were sent once and are no longer; `analytics.test.ts` fails if one is used again. */
export const RETIRED_CONTROLS: readonly string[] = [];

export type EventName = keyof Events;

/**
 * Fails type-checking when an event has a parameter that isn't a slot or isn't text, a retired name comes back, or the
 * events differ from the list the Worker accepts (`usage-events.ts`).
 */
type TextSlots<T extends Record<EventName, Partial<Record<Slot, string>>>> = T;
type Nothing<T extends never> = T;
type ExtraParams = { [E in EventName]: Exclude<keyof Events[E], Slot> }[EventName];
export type EventsCheck = [
  TextSlots<Events>,
  Nothing<ExtraParams>,
  Nothing<Extract<EventName, (typeof RETIRED_EVENTS)[number]>>,
  Nothing<Exclude<EventName, (typeof EVENT_NAMES)[number]>>,
  Nothing<Exclude<(typeof EVENT_NAMES)[number], EventName>>,
];

/** A `data-track` name: lower-case words joined by underscores. */
const CONTROL = /^[a-z][a-z0-9_]{0,39}$/;

/** `?stats=off` in the address stops this browser being counted, for the people who work on the game; `?stats=on` undoes it. */
const STATS_KEY = "whisker-trap.stats";

/** How long to wait after an event for more to send with it. */
const SEND_AFTER_MS = 5000;

/** A touch screen whose shorter side is under this many CSS pixels is a phone; a larger one is a tablet. */
const TABLET_MIN_PX = 600;

let current: TrackedView = "title";
let reported: TrackedView | null = null;
/** This page load's visit; null while nothing is sent (before `startTracking`, off the live site, or turned off). */
let visit: Pick<EventBatch, "visit" | "device"> | null = null;
let queue: SentEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** A level index (from 0) as reported. */
export function levelNumber(index: number): LevelNumber {
  return String(index + 1);
}

export function isControlName(name: string): boolean {
  return CONTROL.test(name);
}

/** Sends what's waiting. A beacon still goes out while the page closes; one that fails is lost, which is fine. */
function send(): void {
  clearTimeout(timer);
  if (!visit || !queue.length) return;
  const batch: EventBatch = { ...visit, events: queue };
  queue = [];
  navigator.sendBeacon(EVENTS_PATH, JSON.stringify(batch));
}

/** Reports an event from the current screen. Does nothing unless this page load is counted. */
export function track<E extends EventName>(event: E, params: Events[E]): void {
  if (!visit) return;
  queue.push({ event, view: current, at: Math.round(performance.now() / 1000), ...params });
  clearTimeout(timer);
  if (queue.length >= MAX_BATCH) send();
  else timer = setTimeout(send, SEND_AFTER_MS);
}

/** Reports a page view when the screen changes; later events are reported from it. Showing the same screen again sends nothing. */
export function trackView(view: TrackedView): void {
  current = view;
  if (view === reported) return;
  reported = view;
  track("page_view", {});
}

/** Whether this page load is counted: on the live site, unless this browser was turned off. */
function counted(): boolean {
  const choice = new URL(location.href).searchParams.get("stats");
  let saved: string | null = null;
  try {
    if (choice === "off") localStorage.setItem(STATS_KEY, "off");
    else if (choice === "on") localStorage.removeItem(STATS_KEY);
    saved = localStorage.getItem(STATS_KEY);
  } catch {
    // Storage can be full or blocked (private browsing); the choice still applies for this visit.
  }
  return location.hostname === LIVE_HOST && choice !== "off" && (choice === "on" || saved !== "off");
}

function device(): EventBatch["device"] {
  if (!matchMedia("(pointer: coarse)").matches) return "desktop";
  return Math.min(screen.width, screen.height) < TABLET_MIN_PX ? "phone" : "tablet";
}

/**
 * Starts reporting: events from `track`, clicks on buttons marked `data-track="name"`, and app installs. Returns a
 * function that stops. One click listener for the page, in the capture phase, so a button that stops its click from
 * bubbling still counts.
 */
export function startTracking(): () => void {
  if (!counted()) return () => {};
  // After the check above: randomUUID doesn't exist on the plain http address the dev server has on the local network.
  visit = { visit: crypto.randomUUID(), device: device() };
  const onClick = (e: MouseEvent) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-track]") : null;
    const control = el?.dataset.track;
    if (control && isControlName(control)) track("ui_click", { target: control });
  };
  const onInstall = () => track("app_install", {});
  const onHidden = () => {
    if (document.visibilityState === "hidden") send();
  };
  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", send);
  window.addEventListener("appinstalled", onInstall);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", send);
    window.removeEventListener("appinstalled", onInstall);
    send();
    visit = null;
  };
}
