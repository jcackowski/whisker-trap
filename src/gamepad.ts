import type { Dir } from "./game/types.ts";

/** Button numbers in the browser's "standard" gamepad layout. */
const BUTTONS = { a: 0, b: 1, y: 3, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;
/** How far the left stick must lean, from 0 to 1, before it counts as a direction. */
export const STICK_DEAD_ZONE = 0.5;

export type PadButton = "a" | "b" | "y" | "start";

export interface PadReading {
  dir: Dir | null;
  buttons: Set<PadButton>;
}

export interface GamepadHandlers {
  /** The held direction changed; null when nothing is held. */
  onDir(dir: Dir | null): void;
  onButton(button: PadButton): void;
  /** The first input from any gamepad since the page loaded. */
  onFirstUse(mapping: "standard" | "other"): void;
}

const pressed = (pad: Gamepad, i: number) => pad.buttons[i]?.pressed ?? false;

/** One gamepad's held direction (D-pad first, then the left stick along its stronger axis) and pressed buttons. */
export function readPad(pad: Gamepad): PadReading {
  const buttons = new Set<PadButton>();
  for (const b of ["a", "b", "y", "start"] as const) if (pressed(pad, BUTTONS[b])) buttons.add(b);
  let dir: Dir | null = null;
  if (pressed(pad, BUTTONS.up)) dir = "up";
  else if (pressed(pad, BUTTONS.down)) dir = "down";
  else if (pressed(pad, BUTTONS.left)) dir = "left";
  else if (pressed(pad, BUTTONS.right)) dir = "right";
  else {
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    if (Math.max(Math.abs(x), Math.abs(y)) >= STICK_DEAD_ZONE) {
      dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "down" : "up";
    }
  }
  return { dir, buttons };
}

/** Reads every connected gamepad when polled, once a frame, and reports changes. */
export class Gamepads {
  private dir: Dir | null = null;
  private down = new Set<PadButton>();
  private used = false;

  constructor(private handlers: GamepadHandlers) {}

  poll(pads: readonly (Gamepad | null)[] = navigator.getGamepads?.() ?? []): void {
    let dir: Dir | null = null;
    const buttons = new Set<PadButton>();
    let active: Gamepad | null = null;
    for (const pad of pads) {
      if (!pad?.connected) continue;
      const r = readPad(pad);
      if (r.dir || r.buttons.size > 0) active ??= pad;
      dir ??= r.dir;
      for (const b of r.buttons) buttons.add(b);
    }
    if (active && !this.used) {
      this.used = true;
      this.handlers.onFirstUse(active.mapping === "standard" ? "standard" : "other");
    }
    if (dir !== this.dir) {
      this.dir = dir;
      this.handlers.onDir(dir);
    }
    for (const b of buttons) if (!this.down.has(b)) this.handlers.onButton(b);
    this.down = buttons;
  }
}
