"use client";

import React, { useEffect, useRef, useState } from "react";

import {
  projectToScreen,
  screenToEquatorial,
  type CameraState,
} from "@/physics/camera-projection";
import type { UseTestObject } from "@/hooks/useTestObject";

/**
 * The dropped object's marker and trail, drawn as an SVG overlay (spec §1.6).
 *
 * v1 per the spec: "draws the object marker + trail at its true coordinates
 * (trail = polyline in the shader pass or a 2D overlay projection)". The
 * overlay route is taken so the ray-marching shader is untouched; the stretch
 * goal of rendering the object's own lensed primary/secondary images by
 * solving the point-source lens equation is NOT done, so the marker does not
 * bend around the hole.
 *
 * The marker is dimmed and reddened by the emitted → observed shift factor,
 * and because the position is looked up by the distant observer's clock it
 * asymptotically freezes at the horizon and fades to black — it is never seen
 * to cross. None of that is special-cased here; it falls out of sampling
 * `t_far` on a worldline whose `t_far` diverges.
 */
/** A press that moves further than this is a camera drag, not a click. */
const CLICK_SLOP_PX = 6;

/** Clamp a picked radius into the range the drop controls allow. */
export function clampDropRadius(
  radius: number,
  range: { min: number; max: number },
): number {
  // Half-M steps, matching the distance slider.
  const stepped = Math.round(radius * 2) / 2;
  return Math.min(range.max, Math.max(range.min, stepped));
}

export function TestObjectOverlay({
  object,
  mouse,
  zoom,
  mass,
  previewRadius = null,
  previewAzimuth = 0,
  pickRange = { min: 7, max: 300 },
  onPick,
}: {
  object: UseTestObject;
  mouse: { x: number; y: number };
  zoom: number;
  mass: number;
  /** Non-null while the player is aiming a drop: where it will launch from. */
  previewRadius?: number | null;
  previewAzimuth?: number;
  pickRange?: { min: number; max: number };
  /**
   * Click-to-drop. Called with the disk-plane point under a click on the
   * scene (not a drag), clamped into `pickRange`, while aiming.
   */
  onPick?: (radius: number, azimuth: number) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const measure = () => {
      const canvas = document.querySelector("canvas");
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const aiming = previewRadius !== null && object.view !== "first";
  const cam: CameraState = { mouseX: mouse.x, mouseY: mouse.y, zoom };
  const pick = (
    target: EventTarget | null,
    clientX: number,
    clientY: number,
  ) => {
    if (!(target instanceof HTMLCanvasElement)) return null;
    const rect = target.getBoundingClientRect();
    const hit = screenToEquatorial(
      { x: clientX - rect.left, y: clientY - rect.top },
      cam,
      rect.width,
      rect.height,
    );
    if (!hit) return null;
    return {
      radius: clampDropRadius(hit.radius, pickRange),
      azimuth: hit.azimuth,
    };
  };
  // The listeners read the latest render's values through a ref, so they are
  // attached once rather than on every camera move.
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const aimingRef = useRef(aiming);
  aimingRef.current = aiming;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const [hover, setHover] = useState<{
    radius: number;
    azimuth: number;
  } | null>(null);
  useEffect(() => {
    if (!aiming) {
      setHover(null);
      return;
    }
    // Pointers currently down, and where the gesture started. A second finger
    // turns the gesture into a pinch, which must never drop anything.
    const down = new Set<number>();
    let start: { x: number; y: number; target: EventTarget | null } | null =
      null;
    let multiTouch = false;

    const onDown = (e: PointerEvent) => {
      down.add(e.pointerId);
      if (down.size > 1) multiTouch = true;
      else {
        multiTouch = false;
        start = { x: e.clientX, y: e.clientY, target: e.target };
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      setHover(
        down.size === 0
          ? pickRef.current(e.target, e.clientX, e.clientY)
          : null,
      );
    };
    const onUp = (e: PointerEvent) => {
      down.delete(e.pointerId);
      const s = start;
      if (down.size > 0 || !s) return;
      start = null;
      if (multiTouch || e.button > 0) return;
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > CLICK_SLOP_PX) return;
      if (!aimingRef.current || !onPickRef.current) return;
      const hit = pickRef.current(s.target, e.clientX, e.clientY);
      if (hit) onPickRef.current(hit.radius, hit.azimuth);
    };
    const onCancel = (e: PointerEvent) => {
      down.delete(e.pointerId);
      start = null;
    };
    const onLeave = () => setHover(null);

    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [aiming]);

  const { worldline, farTime } = object;
  const preview =
    aiming && previewRadius !== null && size.width > 0 ? (
      hover && onPick ? (
        <DropPositionPreview
          radius={hover.radius}
          azimuth={hover.azimuth}
          label="Click to drop"
          mouse={mouse}
          zoom={zoom}
          width={size.width}
          height={size.height}
        />
      ) : (
        <DropPositionPreview
          radius={previewRadius}
          azimuth={previewAzimuth}
          mouse={mouse}
          zoom={zoom}
          width={size.width}
          height={size.height}
        />
      )
    ) : null;
  if (!worldline || worldline.count === 0 || size.width === 0) return preview;
  // In 1st person the camera *is* the object, so drawing its marker and trail
  // would be drawing the inside of the viewer's own head.
  if (object.view === "first") return null;

  const point = worldline.sampleByFarTime(farTime);
  const marker = projectToScreen(
    worldline.toCartesian(point),
    cam,
    size.width,
    size.height,
  );

  const rs = 2 * mass;
  const shift = worldline.redshiftFactor(point.r, rs);

  // Trail: every sample the distant observer could have seen so far.
  let trailIndex = 0;
  for (let i = 0; i < worldline.count; i++) {
    const s = worldline.at(i);
    if (!Number.isFinite(s.tFar) || s.tFar > farTime) break;
    trailIndex = i;
  }
  const trailPoints = worldline
    // 1024, not upstream's 192. §6.3's draggable apsides make long, strongly
    // eccentric orbits the easy thing to ask for, and at 192 points spread
    // over a dozen precessing loops the polyline reads as a wireframe
    // polygon rather than a rosette — the chords cut visibly across
    // periapsis, which is exactly where the interesting curvature is.
    //
    // Raising it from 512 was the *second* half of that fix. The first was in
    // the integrator: a bound orbit used to run until the step budget was
    // gone (1162 revolutions for a 20 M / 5.5 M drop), so `max_samples` was
    // thinned across all of them and the stored samples were 46 degrees of
    // phase apart. `trail` only ever strides — it cannot invent points a
    // coarse worldline never had. With `max_orbits` capping the run at 32 the
    // samples are ~1.7 degrees apart, and 1024 keeps the polyline under
    // 2 degrees per point for the first ~5.7 orbits, which is far longer than
    // anyone watches before the rosette becomes visual soup anyway.
    .trail(trailIndex, 1024)
    .map((p) => projectToScreen(p, cam, size.width, size.height))
    .filter((p) => p.visible)
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  // Redshift fade: the image reddens and dims toward black at the horizon.
  const red = 255;
  const green = Math.round(90 + 150 * shift);
  const blue = Math.round(40 + 190 * shift);
  const opacity = Math.max(0.05, shift);

  return (
    <>
      {preview}
      <svg
        className="pointer-events-none absolute inset-0 z-20"
        width={size.width}
        height={size.height}
        aria-hidden="true"
      >
        {trailPoints && (
          <polyline
            points={trailPoints}
            fill="none"
            stroke={`rgba(${red}, ${green}, ${blue}, 0.35)`}
            strokeWidth={1}
          />
        )}
        {marker.visible && (
          <>
            <circle
              cx={marker.x}
              cy={marker.y}
              r={4}
              fill={`rgba(${red}, ${green}, ${blue}, ${opacity})`}
            />
            <circle
              cx={marker.x}
              cy={marker.y}
              r={8}
              fill="none"
              stroke={`rgba(${red}, ${green}, ${blue}, ${opacity * 0.4})`}
              strokeWidth={1}
            />
          </>
        )}
      </svg>
    </>
  );
}

/**
 * The ghost marker for a drop being aimed. The integrator starts every preset
 * on +X at phi=0; `azimuth` is applied afterwards by rotating the worldline.
 */
export function DropPositionPreview({
  radius,
  azimuth = 0,
  label = "Launch position",
  mouse,
  zoom,
  width,
  height,
}: {
  radius: number;
  azimuth?: number;
  label?: string;
  mouse: { x: number; y: number };
  zoom: number;
  width: number;
  height: number;
}) {
  const point = projectToScreen(
    [radius * Math.cos(azimuth), 0, radius * Math.sin(azimuth)],
    { mouseX: mouse.x, mouseY: mouse.y, zoom },
    width,
    height,
  );
  const onScreen =
    point.visible &&
    point.x > 24 &&
    point.x < width - 24 &&
    point.y > 24 &&
    point.y < height - 48;
  return (
    <svg
      className="pointer-events-none absolute inset-0 z-20"
      width={width}
      height={height}
      role="img"
      aria-label={`Launch position at distance ${radius.toFixed(1)} M`}
    >
      {onScreen ? (
        <g>
          <circle
            cx={point.x}
            cy={point.y}
            r={12}
            fill="rgba(103,232,249,0.12)"
            stroke="rgb(103,232,249)"
            strokeDasharray="3 3"
          />
          <circle cx={point.x} cy={point.y} r={4} fill="rgb(165,243,252)" />
          <text
            x={Math.max(110, Math.min(width - 110, point.x))}
            y={point.y + 30}
            textAnchor="middle"
            fill="rgb(165,243,252)"
            fontSize={12}
          >
            {label} · {radius.toFixed(1)} M
          </text>
        </g>
      ) : (
        <text
          x={width / 2}
          y={height - 110}
          textAnchor="middle"
          fill="rgb(165,243,252)"
          fontSize={12}
        >
          Launch position off-screen · click the disk or zoom out
        </text>
      )}
    </svg>
  );
}
