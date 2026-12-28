/**
 * What the game's usage events may hold, shared by the game that sends them (`analytics.ts`) and the Worker that
 * stores them (`worker/events.js`). Wrangler bundles this file into the Worker, so it imports nothing.
 */

/** The live site: the only address that sends events, and the only one the Worker accepts them from. */
export const LIVE_HOST = "whiskertrap.jaycackowski.com";

/** Where events are sent, on the site itself. */
export const EVENTS_PATH = "/api/events";

/** Every event. `analytics.ts` says what each one's slots mean, and fails type-checking if the two differ. */
export const EVENT_NAMES = [
  "page_view",
  "ui_click",
  "start_level",
  "clear_level",
  "lose_level",
  "leave_level",
  "change_setting",
  "app_install",
  "use_gamepad",
] as const;

/** The four slots: what was acted on, which way, how it ended, where it started. */
export const SLOTS = ["target", "variant", "result", "source"] as const;

/** The screens an event is reported from. */
export const TRACKED_VIEWS = ["title", "playing", "paused", "settings", "level_clear", "game_over"] as const;

/** phone and tablet: played by touch, told apart by the screen's shorter side. */
export const DEVICES = ["phone", "tablet", "desktop"] as const;

/** A slot's value: a short name or number. No spaces, so typed text can't pass. */
export const SLOT_VALUE = /^[a-z0-9][a-z0-9_]{0,39}$/;

/** A visit's random id. */
export const VISIT_ID = /^[0-9a-f-]{36}$/;

/** The most events in one request, and the longest its text may be. */
export const MAX_BATCH = 50;
export const MAX_BODY = 16_384;

/** One event as sent. A slot the event doesn't use is left out. */
export type SentEvent = {
  event: (typeof EVENT_NAMES)[number];
  view: (typeof TRACKED_VIEWS)[number];
  /** Whole seconds since the page loaded: a batch is stored under the time it arrives. */
  at: number;
} & Partial<Record<(typeof SLOTS)[number], string>>;

/** One request's body. */
export interface EventBatch {
  visit: string;
  device: (typeof DEVICES)[number];
  events: SentEvent[];
}
