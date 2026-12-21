import { describe, expect, it, vi } from "vitest";
import { Gamepads, readPad } from "./gamepad.ts";

function pad(opts: { pressed?: number[]; axes?: number[]; mapping?: string; connected?: boolean } = {}): Gamepad {
  const pressed = new Set(opts.pressed ?? []);
  return {
    connected: opts.connected ?? true,
    mapping: opts.mapping ?? "standard",
    axes: opts.axes ?? [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.has(i), touched: false, value: pressed.has(i) ? 1 : 0 })),
  } as unknown as Gamepad;
}

describe("readPad", () => {
  it("reads the D-pad", () => {
    expect(readPad(pad({ pressed: [12] })).dir).toBe("up");
    expect(readPad(pad({ pressed: [13] })).dir).toBe("down");
    expect(readPad(pad({ pressed: [14] })).dir).toBe("left");
    expect(readPad(pad({ pressed: [15] })).dir).toBe("right");
  });

  it("reads the left stick along its stronger axis, past the dead zone", () => {
    expect(readPad(pad({ axes: [0.3, -0.2] })).dir).toBeNull();
    expect(readPad(pad({ axes: [0.9, -0.6] })).dir).toBe("right");
    expect(readPad(pad({ axes: [-0.2, -0.8] })).dir).toBe("up");
  });

  it("prefers the D-pad over the stick", () => {
    expect(readPad(pad({ pressed: [13], axes: [1, 0] })).dir).toBe("down");
  });

  it("reads A, B, Y and Start", () => {
    expect([...readPad(pad({ pressed: [0, 1, 3, 9] })).buttons].sort()).toEqual(["a", "b", "start", "y"]);
  });
});

describe("Gamepads", () => {
  it("reports direction changes and button presses once each, and first use once", () => {
    const h = { onDir: vi.fn(), onButton: vi.fn(), onFirstUse: vi.fn() };
    const g = new Gamepads(h);
    g.poll([null, pad()]);
    expect(h.onFirstUse).not.toHaveBeenCalled();
    g.poll([pad({ pressed: [15, 0] })]);
    g.poll([pad({ pressed: [15, 0] })]);
    g.poll([pad()]);
    g.poll([pad({ pressed: [0] })]);
    expect(h.onDir.mock.calls).toEqual([["right"], [null]]);
    expect(h.onButton.mock.calls).toEqual([["a"], ["a"]]);
    expect(h.onFirstUse.mock.calls).toEqual([["standard"]]);
  });

  it("ignores disconnected pads", () => {
    const h = { onDir: vi.fn(), onButton: vi.fn(), onFirstUse: vi.fn() };
    new Gamepads(h).poll([pad({ pressed: [12], connected: false })]);
    expect(h.onDir).not.toHaveBeenCalled();
  });
});
