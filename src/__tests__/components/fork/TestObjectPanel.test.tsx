import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestObjectPanel } from "@/components/fork/TestObjectPanel";
import {
  DropPositionPreview,
  TestObjectOverlay,
  clampDropRadius,
} from "@/components/fork/TestObjectOverlay";
import { rotateWorldlineSamples, WORLDLINE_STRIDE } from "@/physics/worldline";
import type { UseTestObject } from "@/hooks/useTestObject";
import { findPreset, DEFAULT_MASS_PRESET } from "@/configs/mass-presets";
vi.mock("@/components/fork/SpeedControl", () => ({ SpeedControl: () => null }));
vi.mock("@/components/fork/ViewToggle", () => ({ ViewToggle: () => null }));
vi.mock("@/components/fork/PowerControl", () => ({ PowerControl: () => null }));
afterEach(cleanup);
beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
function props() {
  return {
    object: {
      status: "idle",
      worldline: null,
      view: "third",
      drop: vi.fn(),
      reset: vi.fn(),
      setView: vi.fn(),
      setPaused: vi.fn(),
      apsides: {
        periapsis: 8,
        apoapsis: 30,
        argument: 0,
        inclination: 0,
        ascendingNode: 0,
        apsidalRotation: 0,
      },
    } as unknown as UseTestObject,
    isVisible: true,
    editing: true,
    onEditingChange: vi.fn(),
    r0: 20,
    onRadiusChange: vi.fn(),
    massPresetId: DEFAULT_MASS_PRESET,
    massPreset: findPreset(DEFAULT_MASS_PRESET),
    onMassPresetChange: vi.fn(),
    realObject: null,
    realObjectLocked: false,
    onSelectRealObject: vi.fn(),
    onRestoreRealObject: vi.fn(),
    preset: "radialFall" as const,
    onPresetChange: vi.fn(),
  };
}
describe("simplified drop controls", () => {
  it("selects behaviours and shares distance with the preview state", () => {
    const p = props();
    render(<TestObjectPanel {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Orbit" }));
    expect(p.onPresetChange).toHaveBeenCalledWith("circular");
    fireEvent.click(screen.getByRole("button", { name: "Slingshot" }));
    expect(p.onPresetChange).toHaveBeenCalledWith("eccentric");
    fireEvent.click(screen.getByRole("button", { name: "Fall in" }));
    expect(p.onPresetChange).toHaveBeenCalledWith("radialFall");
    expect(p.onPresetChange).toHaveBeenCalledWith("circular");
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    expect(p.onPresetChange).toHaveBeenCalledWith("apsides");
    fireEvent.change(
      screen.getByLabelText("Distance from black hole in units of M"),
      { target: { value: "42" } },
    );
    expect(p.onRadiusChange).toHaveBeenCalledWith(42);
  });
  it("launches once and retries the saved setup after editing distance", () => {
    const p = props();
    const { rerender } = render(<TestObjectPanel {...p} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(p.object.drop).toHaveBeenCalledWith("radialFall", {
      r0: 20,
      tangentialFraction: 1,
      azimuth: 0,
    });
    expect(p.onEditingChange).toHaveBeenCalledWith(false);
    rerender(
      <TestObjectPanel
        {...p}
        r0={80}
        editing={false}
        object={{
          ...p.object,
          status: "ready",
          worldline: {} as UseTestObject["worldline"],
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry · R" }));
    expect(p.object.drop).toHaveBeenLastCalledWith("radialFall", {
      r0: 20,
      tangentialFraction: 1,
      azimuth: 0,
    });
  });
  it("ignores shortcut keys while adjusting inputs and while integrating", () => {
    const p = props();
    const { rerender } = render(<TestObjectPanel {...p} />);
    fireEvent.keyDown(
      screen.getByLabelText("Distance from black hole in units of M"),
      { key: "Enter" },
    );
    expect(p.object.drop).not.toHaveBeenCalled();
    rerender(
      <TestObjectPanel
        {...p}
        object={{ ...p.object, status: "integrating" }}
      />,
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(p.object.drop).not.toHaveBeenCalled();
  });
  it("cancels placement and keeps secondary sections collapsed", () => {
    const p = props();
    render(<TestObjectPanel {...p} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(p.onEditingChange).toHaveBeenCalledWith(false);
    expect(screen.getByText("Science").closest("details")?.open).toBe(false);
    expect(screen.queryByText("Advanced settings")).toBeNull();
  });
  it("moves the ghost with radius and gives guidance outside the viewport", () => {
    const { container, rerender } = render(
      <DropPositionPreview
        radius={7}
        mouse={{ x: 0.5, y: 0.5 }}
        zoom={30}
        width={1000}
        height={800}
      />,
    );
    const x = container.querySelector("circle")?.getAttribute("cx");
    rerender(
      <DropPositionPreview
        radius={12}
        mouse={{ x: 0.5, y: 0.5 }}
        zoom={30}
        width={1000}
        height={800}
      />,
    );
    expect(container.querySelector("circle")?.getAttribute("cx")).not.toBe(x);
    rerender(
      <DropPositionPreview
        radius={300}
        mouse={{ x: 0.5, y: 0.5 }}
        zoom={30}
        width={1000}
        height={800}
      />,
    );
    expect(screen.getByText(/Launch position off-screen/)).not.toBeNull();
  });
  it("drops once per scene click, from the clicked spot", () => {
    const p = props();
    const { rerender } = render(<TestObjectPanel {...p} />);
    expect(p.object.drop).not.toHaveBeenCalled();
    const click = { r0: 42.5, azimuth: 1.2, id: 1 };
    rerender(<TestObjectPanel {...p} clickDrop={click} />);
    expect(p.object.drop).toHaveBeenCalledTimes(1);
    expect(p.object.drop).toHaveBeenCalledWith("radialFall", {
      r0: 42.5,
      tangentialFraction: 1,
      azimuth: 1.2,
    });
    // The same request must not fire again on an unrelated re-render.
    rerender(<TestObjectPanel {...p} r0={42.5} clickDrop={click} />);
    expect(p.object.drop).toHaveBeenCalledTimes(1);
  });
  it("zooms out to fit an orbit on launch, but never zooms in", () => {
    const p = props();
    const onParamsChange = vi.fn();
    const params = { zoom: 14, diskTemp: 1e7 } as never;
    const { rerender } = render(
      <TestObjectPanel
        {...p}
        preset="circular"
        r0={20}
        params={params}
        onParamsChange={onParamsChange}
      />,
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onParamsChange).toHaveBeenCalledWith({ zoom: 40 });
    onParamsChange.mockClear();
    rerender(
      <TestObjectPanel
        {...p}
        preset="circular"
        r0={8}
        params={{ zoom: 30, diskTemp: 1e7 } as never}
        onParamsChange={onParamsChange}
      />,
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onParamsChange).not.toHaveBeenCalled();
  });
  it("maps Close on an orbit to the ISCO and back out with Mid", () => {
    const p = props();
    const { rerender } = render(<TestObjectPanel {...p} preset="circular" />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(p.onPresetChange).toHaveBeenCalledWith("isco");
    rerender(<TestObjectPanel {...p} preset="isco" />);
    expect(
      screen
        .getByRole("button", { name: "Orbit" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Mid" }));
    expect(p.onPresetChange).toHaveBeenLastCalledWith("circular");
    expect(p.onRadiusChange).toHaveBeenCalledWith(20);
  });
  it("starts a new drop from the mode buttons or N after a launch", () => {
    const p = props();
    render(
      <TestObjectPanel
        {...p}
        editing={false}
        object={{
          ...p.object,
          status: "ready",
          worldline: {} as UseTestObject["worldline"],
        }}
      />,
    );
    fireEvent.keyDown(window, { key: "n" });
    expect(p.onEditingChange).toHaveBeenCalledWith(true);
    expect(p.object.setPaused).toHaveBeenCalledWith(true);
  });
});

describe("click-to-drop helpers", () => {
  it("clamps picked radii to the slider's range and step", () => {
    expect(clampDropRadius(2.1, { min: 7, max: 300 })).toBe(7);
    expect(clampDropRadius(512, { min: 7, max: 300 })).toBe(300);
    expect(clampDropRadius(23.3, { min: 7, max: 300 })).toBe(23.5);
  });
  it("rotates only the phi column of every sample", () => {
    const samples = new Float32Array(WORLDLINE_STRIDE * 2).map((_, i) => i);
    const before = Float32Array.from(samples);
    rotateWorldlineSamples(samples, 0.5);
    for (let i = 0; i < samples.length; i++) {
      const original = before[i] ?? Number.NaN;
      const expected = i % WORLDLINE_STRIDE === 5 ? original + 0.5 : original;
      expect(samples[i]).toBeCloseTo(expected, 5);
    }
  });
  it("places the ghost at the clicked azimuth", () => {
    const at = (azimuth: number) => {
      const { container, unmount } = render(
        <DropPositionPreview
          radius={10}
          azimuth={azimuth}
          mouse={{ x: 0.5, y: 0.5 }}
          zoom={30}
          width={1000}
          height={800}
        />,
      );
      const cx = container.querySelector("circle")?.getAttribute("cx");
      unmount();
      return cx;
    };
    expect(at(0)).not.toBe(at(Math.PI));
  });
});

describe("click-to-drop on the scene", () => {
  beforeEach(() => {
    // jsdom has no PointerEvent; a MouseEvent with a pointerId is enough here.
    if (!("PointerEvent" in window)) {
      class PointerEventShim extends MouseEvent {
        pointerId: number;
        pointerType: string;
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init);
          this.pointerId = init.pointerId ?? 1;
          this.pointerType = init.pointerType ?? "mouse";
        }
      }
      Object.assign(window, { PointerEvent: PointerEventShim });
    }
  });
  function setup(onPick = vi.fn()) {
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1000, height: 800 }) as DOMRect;
    document.body.appendChild(canvas);
    const object = {
      view: "third",
      worldline: null,
    } as unknown as UseTestObject;
    render(
      <TestObjectOverlay
        object={object}
        mouse={{ x: 0.5, y: 0.35 }}
        zoom={30}
        mass={1}
        previewRadius={20}
        onPick={onPick}
      />,
    );
    const press = (x: number, y: number, x2 = x, y2 = y) => {
      fireEvent(
        canvas,
        new window.PointerEvent("pointerdown", {
          bubbles: true,
          clientX: x,
          clientY: y,
          pointerId: 1,
        }),
      );
      fireEvent(
        canvas,
        new window.PointerEvent("pointerup", {
          bubbles: true,
          clientX: x2,
          clientY: y2,
          pointerId: 1,
        }),
      );
    };
    return { canvas, onPick, press };
  }
  afterEach(() =>
    document.querySelectorAll("canvas").forEach((c) => c.remove()),
  );

  it("picks the disk-plane point under a click", () => {
    const { onPick, press } = setup();
    press(500, 600);
    expect(onPick).toHaveBeenCalledTimes(1);
    const [radius, azimuth] = onPick.mock.calls[0] as [number, number];
    expect(radius).toBeGreaterThanOrEqual(7);
    expect(radius).toBeLessThanOrEqual(300);
    expect(Number.isFinite(azimuth)).toBe(true);
  });
  it("treats a drag as a camera move, not a drop", () => {
    const { onPick, press } = setup();
    press(500, 600, 540, 600);
    expect(onPick).not.toHaveBeenCalled();
  });
});
