"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToDot,
  ChevronLeft,
  ChevronRight,
  Orbit,
  SlidersHorizontal,
  Waypoints,
} from "lucide-react";

import type { DropPresetName } from "@/physics/worldline";
import { standardOrbitElements } from "@/physics/apsides";
import type { UseTestObject } from "@/hooks/useTestObject";
import { ViewToggle } from "./ViewToggle";
import { SpeedControl } from "./SpeedControl";
import { PowerControl } from "./PowerControl";
import type { SimulationParams } from "@/types/simulation";
import {
  MASS_PRESETS,
  type MassPreset,
  formatDuration,
  formatLength,
  iscoPeriodSeconds,
  peakDiskTemperatureK,
  schwarzschildRadiusKm,
} from "@/configs/mass-presets";
import {
  REAL_BLACK_HOLES,
  type RealBlackHole,
} from "@/configs/real-black-holes";
import { RealObjectCard } from "./RealObjectCard";

/**
 * Drop panel + test-object HUD (spec §1.5, §2.4).
 *
 * Styled in the base's control-panel idiom (liquid glass,
 * mono micro-type) rather than as a sidebar row.
 * never share a page.
 */

/**
 * The four modes a player picks between. `isco` is not a mode of its own: it is
 * the "Close" distance of an orbit, so it lights the Orbit button.
 */
const MODES: {
  key: DropPresetName;
  label: string;
  Icon: typeof Orbit;
}[] = [
  { key: "radialFall", label: "Fall in", Icon: ArrowDownToDot },
  { key: "circular", label: "Orbit", Icon: Orbit },
  { key: "eccentric", label: "Slingshot", Icon: Waypoints },
  { key: "apsides", label: "Custom", Icon: SlidersHorizontal },
];

const HINTS: Record<DropPresetName, string> = {
  radialFall: "Released from rest, it falls straight in.",
  circular: "A steady circular orbit.",
  isco: "The closest stable orbit. Any nearer and it spirals in.",
  eccentric: "Swings in close and whips back out, shifting each lap.",
  apsides:
    "Drag the handles on the disk to shape the orbit. Drag A or B to tilt it.",
  custom: "",
};

/** Distance shortcuts, in M. "Close" on an orbit means the ISCO itself. */
const DISTANCES = [
  { label: "Close", r0: 8 },
  { label: "Mid", r0: 20 },
  { label: "Far", r0: 60 },
] as const;

/** The camera's zoom ceiling (useCamera's MAX_ZOOM). */
const MAX_FIT_ZOOM = 50;

const isOrbitMode = (preset: DropPresetName) =>
  preset === "circular" || preset === "isco";

const SMALL_SCREEN_QUERY = "(max-width: 767px)";

export function TestObjectPanel({
  object,
  isVisible,
  massPresetId,
  massPreset,
  onMassPresetChange,
  realObject,
  realObjectLocked,
  onSelectRealObject,
  onRestoreRealObject,
  params,
  onParamsChange,
  preset,
  onPresetChange,
  r0,
  editing,
  onEditingChange,
  onRadiusChange: setR0,
  azimuth = 0,
  clickDrop = null,
}: {
  /** Launch azimuth on the disk plane, set by clicking the scene. */
  azimuth?: number;
  /**
   * A click-to-drop request from the scene. Each new `id` launches once, from
   * the clicked radius and azimuth.
   */
  clickDrop?: { r0: number; azimuth: number; id: number } | null;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  r0: number;
  onRadiusChange: (radius: number) => void;
  object: UseTestObject;
  isVisible: boolean;
  massPresetId: string;
  /**
   * Resolved preset, which is *not* always `findPreset(massPresetId)`: with a
   * real object selected it is synthesized from that object's mass, so the
   * r_s / ISCO / temperature rows below describe M87* rather than falling back
   * to the stellar default.
   */
  massPreset: MassPreset;
  onMassPresetChange: (id: string) => void;
  /** §6.4: the real object this session is locked to, if any. */
  realObject: RealBlackHole | null;
  realObjectLocked: boolean;
  onSelectRealObject: (id: string) => void;
  onRestoreRealObject: () => void;
  params?: SimulationParams;
  onParamsChange?: (patch: Partial<SimulationParams>) => void;
  /** Lifted so the overlay knows whether to draw the drag handles (§6.3). */
  preset: DropPresetName;
  onPresetChange: (preset: DropPresetName) => void;
}) {
  const [isCollapsed, setIsCollapsed] = useState<boolean | null>(null);

  useEffect(() => {
    const smallScreen = window.matchMedia(SMALL_SCREEN_QUERY);
    const applyResponsiveDefault = (
      event: MediaQueryListEvent | MediaQueryList,
    ) => setIsCollapsed(event.matches);

    applyResponsiveDefault(smallScreen);
    smallScreen.addEventListener("change", applyResponsiveDefault);
    return () =>
      smallScreen.removeEventListener("change", applyResponsiveDefault);
  }, []);

  const lastLaunch = useRef<Parameters<UseTestObject["drop"]> | null>(null);

  // Zoom out (never in) far enough to see the whole orbit. Replaces the old
  // "Fit orbit in view" button. A straight fall is left alone: it only moves
  // inward from a point the player could already see.
  const fitToOrbit = useCallback(
    (radius: number) => {
      if (!params || !onParamsChange) return;
      const zoom = Math.min(MAX_FIT_ZOOM, Math.max(12, radius * 2));
      if (params.zoom < zoom) onParamsChange({ zoom });
    },
    [params, onParamsChange],
  );

  const launch = useCallback(
    (aim?: { r0: number; azimuth: number }) => {
      if (object.status === "integrating") return;
      const radius = aim?.r0 ?? r0;
      const options =
        preset === "apsides"
          ? {
              r0: object.apsides.apoapsis,
              rPeri: object.apsides.periapsis,
              argument: object.apsides.argument,
              inclination: object.apsides.inclination,
              ascendingNode: object.apsides.ascendingNode,
              apsidalRotation: object.apsides.apsidalRotation,
            }
          : {
              r0: radius,
              tangentialFraction: preset === "eccentric" ? 0.9 : 1,
              azimuth: aim?.azimuth ?? azimuth,
            };
      lastLaunch.current = [preset, options];
      onEditingChange(false);
      object.drop(preset, options);
      if (preset === "apsides") fitToOrbit(object.apsides.apoapsis);
      else if (preset === "isco") fitToOrbit(6);
      else if (preset !== "radialFall") fitToOrbit(radius);
    },
    [object, preset, r0, azimuth, onEditingChange, fitToOrbit],
  );
  const retry = useCallback(() => {
    if (object.status === "integrating" || !lastLaunch.current) return;
    onEditingChange(false);
    object.drop(...lastLaunch.current);
  }, [object, onEditingChange]);
  const beginAim = useCallback(() => {
    if (object.status === "integrating") return;
    object.setView("third");
    object.setPaused(true);
    onEditingChange(true);
  }, [object, onEditingChange]);
  const chooseMode = (key: DropPresetName) => {
    onPresetChange(key);
    if (!editing) beginAim();
  };
  const chooseDistance = (label: string, radius: number) => {
    if (label === "Close" && isOrbitMode(preset)) onPresetChange("isco");
    else {
      if (preset === "isco") onPresetChange("circular");
      setR0(radius);
    }
    if (!editing) beginAim();
  };

  // Click-to-drop: each new request from the scene launches exactly once.
  const handledClick = useRef(clickDrop?.id ?? 0);
  useEffect(() => {
    if (!clickDrop || clickDrop.id === handledClick.current) return;
    handledClick.current = clickDrop.id;
    if (editing) launch({ r0: clickDrop.r0, azimuth: clickDrop.azimuth });
  }, [clickDrop, editing, launch]);

  useEffect(() => {
    if (!isVisible) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        target.closest?.(
          "input, select, textarea, button, summary, [contenteditable=true], [role=dialog]",
        )
      )
        return;
      const key = e.key.toLowerCase();
      if (e.key === "Enter" && editing) {
        e.preventDefault();
        launch();
      }
      if (key === "r" && object.worldline) {
        e.preventDefault();
        retry();
      }
      if (key === "n" && !editing) {
        e.preventDefault();
        beginAim();
      }
      if (e.key === "Escape" && editing) {
        e.preventDefault();
        onEditingChange(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    isVisible,
    editing,
    launch,
    retry,
    beginAim,
    object.worldline,
    onEditingChange,
  ]);

  if (!isVisible) return null;

  const { readout, status, error, worldline } = object;

  // §6.4: one control, two kinds of entry. The synthetic presets are shapes of
  // black hole ("a stellar one"); the real objects are named things with
  // citations. Prefixing the option values keeps them from colliding — a
  // future preset called "sgra" would otherwise silently shadow Sgr A*.
  const selection = realObject
    ? `real:${realObject.id}`
    : `preset:${massPresetId}`;

  const handleSelection = (value: string) => {
    if (value.startsWith("real:")) onSelectRealObject(value.slice(5));
    else onMassPresetChange(value.slice(7));
  };

  const toggleCollapsed = () => {
    setIsCollapsed((collapsed) =>
      collapsed === null
        ? !window.matchMedia(SMALL_SCREEN_QUERY).matches
        : !collapsed,
    );
  };

  // Within 1% of the physical peak counts as true colour; the slider's 1000 K
  // step cannot land exactly on 1.11e7.
  const physicalPeakK = peakDiskTemperatureK(massPreset.solarMasses);
  const trueColour =
    !!params &&
    Math.abs(params.diskTemp - physicalPeakK) / physicalPeakK < 0.01;

  return (
    // top-48 clears the identity HUD stack above it: back pill, logo, title,
    // and the "SIMULATION KERNEL / METRIC" status lines. At top-28 this panel
    // overprinted them — caught by the first golden capture, not by any test.
    // The panel grew past the viewport once the mass-preset and speed
    // sections landed, colliding with the bottom bar. Cap it and let it
    // scroll rather than letting sections disappear — and cap against the
    // viewport so short screens and phones behave too (§6 mobile pass).
    <div
      className={`pointer-events-auto absolute left-4 top-48 z-40 flex max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-sm border border-white/10 bg-black/40 backdrop-blur-md transition-[width,padding] duration-200 ${
        isCollapsed === true
          ? "w-10 p-2"
          : isCollapsed === false
            ? "max-h-[calc(100vh-19rem)] w-64 p-3"
            : "max-h-[calc(100vh-19rem)] w-64 p-3 max-md:max-h-none max-md:w-10 max-md:p-2"
      }`}
    >
      <div
        className={`flex shrink-0 items-center ${
          isCollapsed === true
            ? "justify-center"
            : isCollapsed === false
              ? "mb-2 justify-between"
              : "mb-2 justify-between max-md:mb-0 max-md:justify-center"
        }`}
      >
        <h3
          className={`font-mono text-[9px] uppercase tracking-[0.25em] text-white/70 ${
            isCollapsed === true
              ? "hidden"
              : isCollapsed === null
                ? "max-md:hidden"
                : ""
          }`}
        >
          Drop object
        </h3>
        <button
          type="button"
          onClick={toggleCollapsed}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-white/10 text-white/50 transition-colors hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300"
          aria-controls="test-object-panel-content"
          aria-expanded={isCollapsed === null ? undefined : !isCollapsed}
          aria-label={
            isCollapsed === null
              ? "Toggle side menu"
              : isCollapsed
                ? "Expand side menu"
                : "Collapse side menu"
          }
          title={
            isCollapsed === null
              ? "Toggle side menu"
              : isCollapsed
                ? "Expand side menu"
                : "Collapse side menu"
          }
        >
          {isCollapsed === null ? (
            <>
              <ChevronLeft className="h-3.5 w-3.5 max-md:hidden" />
              <ChevronRight className="hidden h-3.5 w-3.5 max-md:block" />
            </>
          ) : isCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      <div
        id="test-object-panel-content"
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
          isCollapsed === true
            ? "hidden"
            : isCollapsed === null
              ? "max-md:hidden"
              : ""
        }`}
      >
        <fieldset disabled={status === "integrating"}>
          <legend className="sr-only">Object setup</legend>
          <div
            className="mb-2 grid grid-cols-4 gap-1"
            role="group"
            aria-label="Object behaviour"
          >
            {MODES.map(({ key, label, Icon }) => (
              <button
                type="button"
                key={key}
                aria-pressed={
                  preset === key || (key === "circular" && preset === "isco")
                }
                onClick={() => chooseMode(key)}
                className="flex min-h-14 flex-col items-center justify-center gap-1 rounded border border-white/15 px-1 text-[11px] text-white/70 hover:bg-white/10 aria-pressed:border-cyan-300/70 aria-pressed:bg-cyan-300/15 aria-pressed:text-cyan-100 disabled:opacity-40"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <p className="mb-3 text-xs text-white/60">{HINTS[preset]}</p>

          {preset !== "apsides" && (
            <>
              <div
                className="mb-2 grid grid-cols-3 gap-1"
                role="group"
                aria-label="Distance"
              >
                {DISTANCES.map(({ label, r0: radius }) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={
                      label === "Close" && isOrbitMode(preset)
                        ? preset === "isco"
                        : preset !== "isco" && r0 === radius
                    }
                    onClick={() => chooseDistance(label, radius)}
                    className="min-h-9 rounded border border-white/15 text-xs text-white/70 hover:bg-white/10 aria-pressed:border-cyan-300/70 aria-pressed:bg-cyan-300/15 aria-pressed:text-cyan-100 disabled:opacity-40"
                  >
                    {label}
                  </button>
                ))}
              </div>
              {preset !== "isco" && (
                <>
                  <label className="mb-1 flex justify-between font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
                    <span>Distance</span>
                    <span className="text-white/70">{r0.toFixed(1)} M</span>
                  </label>
                  <input
                    type="range"
                    min={7}
                    max={300}
                    step={0.5}
                    value={r0}
                    onChange={(e) => {
                      setR0(Number(e.target.value));
                      if (!editing) beginAim();
                    }}
                    className="mb-3 w-full accent-cyan-300"
                    aria-label="Distance from black hole in units of M"
                  />
                </>
              )}
            </>
          )}
          {preset === "apsides" && (
            <details className="mb-3 rounded border border-white/10 p-2">
              <summary className="cursor-pointer text-xs text-white/70">
                Fine-tune orbit
              </summary>
              <div className="mt-3">
                <ApsidesSection object={object} />
              </div>
            </details>
          )}
        </fieldset>

        <div className="sticky bottom-0 z-10 mb-2 flex gap-2 border-t border-white/10 bg-black/95 py-3">
          {editing ? (
            <button
              type="button"
              onClick={() => launch()}
              disabled={status === "integrating"}
              className="min-h-11 flex-1 rounded bg-cyan-200 px-3 text-sm font-semibold text-black hover:bg-cyan-100 disabled:opacity-40"
            >
              {status === "integrating" ? "Preparing…" : "Drop ↵"}
            </button>
          ) : (
            <>
              {worldline && (
                <button
                  type="button"
                  onClick={retry}
                  disabled={!lastLaunch.current || status === "integrating"}
                  className="min-h-11 rounded bg-cyan-200 px-3 text-xs text-black disabled:opacity-40"
                >
                  Retry · R
                </button>
              )}
              <button
                type="button"
                disabled={status === "integrating"}
                onClick={beginAim}
                className="min-h-11 flex-1 rounded border border-white/20 px-2 text-xs text-white disabled:opacity-40"
              >
                {status === "integrating" ? "Preparing…" : "New drop"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              object.reset();
              onEditingChange(true);
            }}
            disabled={!worldline}
            className="rounded-sm border border-white/10 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.2em] text-white/50 transition-colors hover:text-white/90 disabled:opacity-30"
          >
            Clear
          </button>
        </div>

        <p className="mb-3 text-[10px] text-white/40">
          {editing
            ? preset === "apsides" || preset === "isco"
              ? "Enter to drop · Esc to cancel"
              : "Click the disk to drop there · Enter · Esc to cancel"
            : "R to retry · N for a new drop · Space to pause"}
        </p>
        {error && (
          <p className="mb-2 font-mono text-[8px] text-red-400/80">{error}</p>
        )}

        {readout && !editing && (
          <dl
            className="mb-3 grid grid-cols-3 gap-1 text-center"
            aria-label="Live readout"
          >
            <Stat
              label="Distance"
              value={`${readout.rOverRs.toFixed(2)} r_s`}
            />
            <Stat
              label="Speed"
              value={`${(readout.localVelocity * 100).toFixed(1)}% c`}
            />
            <Stat
              label="Tidal pull"
              value={`${readout.tidalG.toExponential(1)} g`}
            />
          </dl>
        )}

        {worldline && <SpeedControl object={object} />}

        {worldline && <ViewToggle object={object} />}

        <details className="mt-3 border-t border-white/10 pt-2">
          <summary className="mb-2 cursor-pointer text-xs text-white/70">
            Science
          </summary>
          {readout && (
            <>
              <h4 className="mb-1 font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
                Measurements
              </h4>
              <dl className="mb-3 space-y-1 border-b border-white/10 pb-2 font-mono text-[9px]">
                <Row
                  label="r"
                  value={`${readout.rOverRs.toFixed(3)} r_s · ${formatLength(readout.rKm)}`}
                />
                {/* Two clocks, always both: their disagreement is the physics (§1.6). */}
                <Row
                  label="τ object"
                  value={formatDuration(readout.tauSeconds)}
                />
                <Row
                  label="t observer"
                  value={
                    Number.isFinite(readout.tFarSeconds)
                      ? formatDuration(readout.tFarSeconds)
                      : "∞ (never seen)"
                  }
                />
                <Row
                  label="v local"
                  value={`${(readout.localVelocity * 100).toFixed(2)}% c`}
                />
                <Row
                  label="tidal / m"
                  value={`${readout.tidalG.toExponential(2)} g`}
                />
                <Row label="redshift" value={readout.redshift.toFixed(4)} />
                {worldline && (
                  <Row
                    label="E/L drift"
                    value={`${worldline.audit.energyDrift.toExponential(1)} / ${worldline.audit.angularMomentumDrift.toExponential(1)}`}
                  />
                )}
              </dl>
            </>
          )}
          <h4 className="mb-1 font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
            Black hole & appearance
          </h4>
          <select
            value={selection}
            onChange={(e) => handleSelection(e.target.value)}
            className="mb-1 w-full rounded-sm border border-white/10 bg-black/60 px-2 py-1 font-mono text-[10px] text-white/80"
            aria-label="Black hole"
          >
            <optgroup label="Generic">
              {MASS_PRESETS.map((p) => (
                <option key={p.id} value={`preset:${p.id}`}>
                  {p.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Real objects">
              {REAL_BLACK_HOLES.map((o) => (
                <option key={o.id} value={`real:${o.id}`}>
                  {o.name}
                </option>
              ))}
            </optgroup>
          </select>

          {realObject ? (
            <RealObjectCard
              object={realObject}
              locked={realObjectLocked}
              onRestore={onRestoreRealObject}
            />
          ) : (
            <p className="mb-1 font-mono text-[8px] text-white/35">
              {massPreset.hint}
            </p>
          )}

          <dl className="mb-3 space-y-0.5 font-mono text-[8px]">
            <Row
              label="r_s"
              value={formatLength(
                schwarzschildRadiusKm(massPreset.solarMasses),
              )}
            />
            <Row
              label="ISCO period"
              value={formatDuration(iscoPeriodSeconds(massPreset.solarMasses))}
            />
            <Row
              label="disk peak T"
              value={`${peakDiskTemperatureK(massPreset.solarMasses).toExponential(1)} K`}
            />
          </dl>

          {/*
        Honesty rule (§6, "honesty over prettiness"). The row above states the
        physical peak temperature; the shader now renders that same number by
        default, so the colour on screen is the real visible-band colour of a
        disk that hot — which is a nearly flat pale blue, because everything
        above ~20,000 K sits in the same Rayleigh-Jeans tail. If the user drags
        the temperature away from the physical value to get the familiar
        orange gradient back, that is false colour and the UI has to say so
        rather than letting the readout above imply otherwise.
      */}
          {params && (
            <p
              className={`mb-3 font-mono text-[8px] leading-relaxed ${
                trueColour ? "text-white/35" : "text-amber-300/70"
              }`}
            >
              {trueColour
                ? "Physical colour: this is how a blackbody at the temperature above actually looks — almost featureless blue-white, with the visible structure coming from beaming rather than temperature."
                : `False colour: rendering at ${params.diskTemp.toExponential(1)} K, not the ${peakDiskTemperatureK(
                    massPreset.solarMasses,
                  ).toExponential(
                    1,
                  )} K above. Hue is exaggerated to show the Doppler shift.`}
            </p>
          )}

          {params && onParamsChange && (
            <PowerControl params={params} onChange={onParamsChange} />
          )}
          <p className="mt-2 font-mono text-[7px] leading-relaxed text-white/30">
            Geometric units (G = c = M = 1). Physical scales — km, seconds,
            kelvin — arrive with the mass presets.
          </p>
        </details>
      </div>
    </div>
  );
}

/**
 * The apsides controls (spec §6.3).
 *
 * Sliders as well as drag handles, for two reasons: a handle that is edge-on to
 * the camera cannot be grabbed at all, and a drag is not keyboard-reachable.
 * Both write the same state the overlay does.
 *
 * The verdict line is the honest part. It comes from the Rust solver rather
 * than from a rule of thumb, and it says *why* — a periapsis inside the
 * separatrix is a capture, and the separatrix is not the ISCO.
 */
function ApsidesSection({ object }: { object: UseTestObject }) {
  const { apsides, setApsides, apsidesSolution, measuredApsides } = object;
  const captures = apsidesSolution?.plunges ?? false;
  const actualInclination = standardOrbitElements(apsides).inclination;

  return (
    <>
      <label className="mb-1 flex justify-between font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
        <span>Closest approach</span>
        <span className="text-white/70">{apsides.periapsis.toFixed(1)} M</span>
      </label>
      <input
        type="range"
        min={0.2}
        max={400}
        step={0.1}
        value={apsides.periapsis}
        onChange={(e) =>
          setApsides({ ...apsides, periapsis: Number(e.target.value) })
        }
        className={`mb-2 w-full ${captures ? "accent-red-400" : "accent-cyan-300"}`}
        aria-label="Periapsis in units of M"
      />
      <label className="mb-1 flex justify-between font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
        <span>Farthest point</span>
        <span className="text-white/70">{apsides.apoapsis.toFixed(1)} M</span>
      </label>
      <input
        type="range"
        min={0.2}
        max={400}
        step={0.1}
        value={apsides.apoapsis}
        onChange={(e) =>
          setApsides({ ...apsides, apoapsis: Number(e.target.value) })
        }
        className={`mb-2 w-full ${captures ? "accent-red-400" : "accent-cyan-300"}`}
        aria-label="Apoapsis in units of M"
      />

      <AngleSlider
        label="Orbit direction"
        value={apsides.argument}
        max={360}
        onChange={(argument) => setApsides({ ...apsides, argument })}
      />
      <AngleSlider
        label="Tilt"
        value={apsides.inclination}
        max={85}
        onChange={(inclination) => setApsides({ ...apsides, inclination })}
      />
      <AngleSlider
        label="Ascending node"
        value={apsides.ascendingNode}
        max={360}
        onChange={(ascendingNode) => setApsides({ ...apsides, ascendingNode })}
      />
      <AngleSlider
        label="Apsidal-axis tilt"
        value={apsides.apsidalRotation}
        min={-90}
        max={90}
        onChange={(apsidalRotation) =>
          setApsides({ ...apsides, apsidalRotation })
        }
      />

      <p
        className={`mb-3 font-mono text-[8px] leading-relaxed ${
          captures ? "text-red-300/80" : "text-white/35"
        }`}
      >
        {apsidesSolution === null ? (
          "…"
        ) : captures ? (
          <>
            Capture. No bound orbit reaches {apsides.periapsis.toFixed(1)} M
            from {apsides.apoapsis.toFixed(1)} M — the separatrix is at{" "}
            {apsidesSolution.separatrix.toFixed(2)} M. Dropping here plunges,
            which is the physics, not a limit of the control.
          </>
        ) : (
          <>
            {actualInclination > 1e-6 ? (
              <>
                Bound inclined orbit. The Kerr solver validated both radial
                turning points; the equatorial reference separatrix is{" "}
                {apsidesSolution.separatrix.toFixed(2)} M.
              </>
            ) : (
              <>
                Bound orbit. Separatrix for this apoapsis:{" "}
                {apsidesSolution.separatrix.toFixed(2)} M — a periapsis inside
                the ISCO can still be stable, so that is the real floor, not the
                ISCO.
              </>
            )}
          </>
        )}
      </p>

      {measuredApsides && (
        <dl className="mb-3 space-y-0.5 font-mono text-[8px]">
          {/* Measured, not requested: what the integration actually did. */}
          <Row
            label="reached"
            value={`${measuredApsides.min.toFixed(2)} – ${measuredApsides.max.toFixed(2)} M`}
          />
        </dl>
      )}
    </>
  );
}

function AngleSlider({
  label,
  value,
  min = 0,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (radians: number) => void;
}) {
  const degrees = (value * 180) / Math.PI;
  return (
    <>
      <label className="mb-1 flex justify-between font-mono text-[8px] uppercase tracking-[0.15em] text-white/40">
        <span>{label}</span>
        <span className="text-white/70">{degrees.toFixed(0)}°</span>
      </label>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={degrees}
        onChange={(e) => onChange((Number(e.target.value) * Math.PI) / 180)}
        className="mb-2 w-full accent-cyan-300"
        aria-label={`${label} in degrees`}
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-white/10 px-1 py-1.5">
      <dt className="font-mono text-[7px] uppercase tracking-[0.15em] text-white/40">
        {label}
      </dt>
      <dd className="font-mono text-[10px] text-white/85">{value}</dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-white/40">{label}</dt>
      <dd className="text-white/85">{value}</dd>
    </div>
  );
}
