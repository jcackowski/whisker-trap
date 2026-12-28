import { EVENTS_PATH } from "../src/usage-events.ts";
import { recordEvents } from "./events.js";

// Cloudflare runs this only for a request that matches no built file: the game's usage events, or a file or page that
// doesn't exist, page visits included. Everything but the events gets a plain 404.
export default {
  fetch(request, env) {
    // Branch previews have no EVENTS binding, so they record nothing.
    if (request.method === "POST" && new URL(request.url).pathname === EVENTS_PATH && env.EVENTS) {
      return recordEvents(request, env);
    }
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
};
