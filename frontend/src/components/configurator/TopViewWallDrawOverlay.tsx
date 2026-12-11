import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Check, Compass, Crosshair, Magnet, RotateCcw, X } from "lucide-react";
import type { ModeloResponse } from "../../api/types";
import { useConfiguratorStore } from "../../store/useConfiguratorStore";
import { formatDimension } from "../../three/boundsCalculator";
import type { Point2D } from "../../three/configurator/polygon2d";
import {
  computeWallPolygonOutline,
  createWallSegmentBetweenPoints,
  formatMetersForInput,
  MAX_WALL_SEGMENTS,
  parseAngleDeg,
  parseMeasurementToMeters,
  resolveWallDrawPoint,
  type WallAngleStepDeg,
} from "../../three/configurator/wallDrawEngine";

export interface TopViewCameraProjection {
  project: (pt: Point2D) => { x: number; y: number };
  unproject: (clientX: number, clientY: number) => Point2D | null;
  pixelsPerMeter: number;
  width: number;
  height: number;
}

export interface TopViewWallDrawOverlayProps {
  projectionRef: React.MutableRefObject<TopViewCameraProjection | null>;
  projectionVersion: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  modelosById: ReadonlyMap<string, ModeloResponse>;
  onInvalidate3D: () => void;
}

const ANGLE_STEPS: WallAngleStepDeg[] = [90, 45, 15, 5];

function buildFallbackProjection(
  container: HTMLDivElement | null,
): TopViewCameraProjection {
  const rect = container?.getBoundingClientRect();
  const width = rect && rect.width > 0 ? rect.width : 800;
  const height = rect && rect.height > 0 ? rect.height : 600;
  const pixelsPerMeter = 60;
  return {
    width,
    height,
    pixelsPerMeter,
    project: (pt: Point2D) => ({
      x: width * 0.5 + pt.x * pixelsPerMeter,
      y: height * 0.5 + pt.z * pixelsPerMeter,
    }),
    unproject: (clientX: number, clientY: number) => {
      const r = container?.getBoundingClientRect();
      const lx = clientX - (r?.left ?? 0);
      const ly = clientY - (r?.top ?? 0);
      return {
        x: (lx - width * 0.5) / pixelsPerMeter,
        z: (ly - height * 0.5) / pixelsPerMeter,
      };
    },
  };
}

export function TopViewWallDrawOverlay({
  projectionRef,
  projectionVersion,
  containerRef,
  modelosById,
  onInvalidate3D,
}: TopViewWallDrawOverlayProps) {
  const salaConfig = useConfiguratorStore((s) => s.salaConfig);
  const displayUnit = useConfiguratorStore((s) => s.displayUnit);
  const wallDrawSettings = useConfiguratorStore((s) => s.wallDrawSettings);
  const addCustomWall = useConfiguratorStore((s) => s.addCustomWall);
  const recomputeCollisions = useConfiguratorStore((s) => s.recomputeCollisions);
  const exitWallDrawMode = useConfiguratorStore((s) => s.exitWallDrawMode);
  const updateWallDrawSettings = useConfiguratorStore(
    (s) => s.updateWallDrawSettings,
  );
  const setSalaDimensions = useConfiguratorStore((s) => s.setSalaDimensions);

  const [chainPoints, setChainPoints] = useState<Point2D[]>([]);
  const [rawCursorWorld, setRawCursorWorld] = useState<Point2D | null>(null);
  const [modifiers, setModifiers] = useState({ alt: false, shift: false });
  const [lengthInput, setLengthInput] = useState("");
  const [lengthLocked, setLengthLocked] = useState(false);
  const [angleInput, setAngleInput] = useState("");
  const [angleLocked, setAngleLocked] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState(
    "Modo de desenho de paredes na vista superior ativo.",
  );

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const measurementFormRef = useRef<HTMLFormElement | null>(null);
  const lengthInputRef = useRef<HTMLInputElement | null>(null);
  const angleInputRef = useRef<HTMLInputElement | null>(null);
  const rightPointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const lengthInputId = useId();
  const angleInputId = useId();
  const heightInputId = useId();
  const thicknessInputId = useId();

  const projection = useMemo(() => {
    void projectionVersion;
    return projectionRef.current ?? buildFallbackProjection(containerRef.current);
  }, [projectionRef, projectionVersion, containerRef]);

  const anchor = chainPoints.length > 0 ? chainPoints[chainPoints.length - 1] : null;
  const chainStart = chainPoints.length > 0 ? chainPoints[0] : null;

  const prevSegmentAngleDeg = useMemo(() => {
    if (chainPoints.length < 2) return null;
    const prev = chainPoints[chainPoints.length - 2];
    const curr = chainPoints[chainPoints.length - 1];
    const dx = curr.x - prev.x;
    const dz = curr.z - prev.z;
    if (Math.hypot(dx, dz) < 1e-6) return null;
    return ((Math.atan2(dz, dx) * 180) / Math.PI + 360) % 360;
  }, [chainPoints]);

  const lockedLengthM = useMemo(
    () => (lengthLocked ? parseMeasurementToMeters(lengthInput, displayUnit) : null),
    [lengthLocked, lengthInput, displayUnit],
  );
  const lockedAngleDeg = useMemo(
    () => (angleLocked ? parseAngleDeg(angleInput) : null),
    [angleLocked, angleInput],
  );

  const effectiveRawCursor = useMemo(() => {
    if (rawCursorWorld) return rawCursorWorld;
    if (anchor && (lockedLengthM !== null || lockedAngleDeg !== null)) {
      return { x: anchor.x + 1, z: anchor.z };
    }
    return null;
  }, [rawCursorWorld, anchor, lockedLengthM, lockedAngleDeg]);

  const preview = useMemo(() => {
    if (!effectiveRawCursor) return null;
    return resolveWallDrawPoint({
      rawPoint: effectiveRawCursor,
      anchor,
      prevSegmentAngleDeg,
      walls: salaConfig.paredes,
      chainStart,
      chainPointCount: chainPoints.length,
      pixelsPerMeter: projection.pixelsPerMeter,
      settings: wallDrawSettings,
      bypassSnap: modifiers.alt,
      forceOrthoShift: modifiers.shift,
      lockedLengthM,
      lockedAngleDeg,
    });
  }, [
    effectiveRawCursor,
    anchor,
    prevSegmentAngleDeg,
    salaConfig.paredes,
    chainStart,
    chainPoints.length,
    projection.pixelsPerMeter,
    wallDrawSettings,
    modifiers.alt,
    modifiers.shift,
    lockedLengthM,
    lockedAngleDeg,
  ]);

  const resetSegmentLocks = useCallback(() => {
    setLengthLocked(false);
    setAngleLocked(false);
    setLengthInput("");
    setAngleInput("");
    setValidationError(null);
  }, []);

  const commitSegment = useCallback(
    (targetPoint: Point2D, isClosingLoop: boolean) => {
      if (!anchor) return false;
      if (salaConfig.paredes.length >= MAX_WALL_SEGMENTS) {
        setValidationError(`Limite máximo de ${MAX_WALL_SEGMENTS} segmentos atingido.`);
        return false;
      }

      const wall = createWallSegmentBetweenPoints(
        anchor,
        targetPoint,
        salaConfig.altura_parede_m,
        wallDrawSettings.wallThicknessM,
      );
      if (!wall) {
        const minFormatted = `${formatDimension(100, displayUnit)} ${displayUnit}`;
        setValidationError(`Comprimento mínimo da parede é ${minFormatted}.`);
        return false;
      }

      addCustomWall(wall);
      recomputeCollisions(modelosById);
      onInvalidate3D();
      resetSegmentLocks();

      if (isClosingLoop) {
        setChainPoints([]);
        setStatusAnnouncement("Contorno de paredes fechado.");
      } else {
        setChainPoints((prev) => [...prev, { x: wall.x2, z: wall.z2 }]);
        setStatusAnnouncement("Segmento de parede adicionado.");
      }
      return true;
    },
    [
      anchor,
      salaConfig.paredes.length,
      salaConfig.altura_parede_m,
      wallDrawSettings.wallThicknessM,
      displayUnit,
      addCustomWall,
      recomputeCollisions,
      modelosById,
      onInvalidate3D,
      resetSegmentLocks,
    ],
  );

  // Roving tabindex fallback for toolbar when native focusgroup is unsupported
  useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar || "focusGroup" in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));

    const items = getItems();
    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });

    const onFocusIn = (e: FocusEvent) => {
      const list = getItems();
      const target = e.target as HTMLButtonElement | null;
      if (!target || !list.includes(target)) return;
      list.forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const list = getItems();
      if (list.length === 0) return;
      const activeIdx = list.indexOf(document.activeElement as HTMLButtonElement);
      if (activeIdx === -1) return;

      const rtl = getComputedStyle(bar).direction === "rtl";
      const stepMap: Record<string, number> = {
        ArrowRight: rtl ? -1 : 1,
        ArrowLeft: rtl ? 1 : -1,
      };

      if (e.key === "Home") {
        e.preventDefault();
        list[0]?.focus();
        return;
      }
      if (e.key === "End") {
        e.preventDefault();
        list[list.length - 1]?.focus();
        return;
      }

      const step = stepMap[e.key];
      if (step !== undefined) {
        e.preventDefault();
        const nextIdx = (activeIdx + step + list.length) % list.length;
        list[nextIdx]?.focus();
      }
    };

    bar.addEventListener("focusin", onFocusIn);
    bar.addEventListener("keydown", onKeyDown);
    return () => {
      bar.removeEventListener("focusin", onFocusIn);
      bar.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Canvas pointer integration
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isHudTarget = (target: EventTarget | null): boolean =>
      target instanceof Element && Boolean(target.closest('[data-wall-draw-hud="true"]'));

    const onPointerMove = (e: PointerEvent) => {
      setModifiers({ alt: e.altKey, shift: e.shiftKey });
      if (isHudTarget(e.target)) return;
      const pt = projection.unproject(e.clientX, e.clientY);
      if (pt) {
        setRawCursorWorld(pt);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isHudTarget(e.target)) return;
      setModifiers({ alt: e.altKey, shift: e.shiftKey });

      if (e.button === 2) {
        rightPointerDownPosRef.current = { x: e.clientX, y: e.clientY };
        return;
      }

      if (e.button !== 0) return;
      const rawPt = projection.unproject(e.clientX, e.clientY);
      if (!rawPt) return;
      setRawCursorWorld(rawPt);

      const resolved = resolveWallDrawPoint({
        rawPoint: rawPt,
        anchor,
        prevSegmentAngleDeg,
        walls: salaConfig.paredes,
        chainStart,
        chainPointCount: chainPoints.length,
        pixelsPerMeter: projection.pixelsPerMeter,
        settings: wallDrawSettings,
        bypassSnap: e.altKey,
        forceOrthoShift: e.shiftKey,
        lockedLengthM,
        lockedAngleDeg,
      });

      if (!anchor) {
        setChainPoints([resolved.point]);
        resetSegmentLocks();
        setStatusAnnouncement("Ponto inicial da parede definido.");
      } else {
        commitSegment(resolved.point, resolved.isClosingLoop);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 2 || !rightPointerDownPosRef.current) return;
      const dist = Math.hypot(
        e.clientX - rightPointerDownPosRef.current.x,
        e.clientY - rightPointerDownPosRef.current.y,
      );
      rightPointerDownPosRef.current = null;
      if (dist < 5 && chainPoints.length > 0) {
        setChainPoints([]);
        resetSegmentLocks();
        setStatusAnnouncement("Trecho finalizado. Clique para iniciar nova sequência.");
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (isHudTarget(e.target)) return;
      if (chainPoints.length > 0) {
        setChainPoints([]);
        resetSegmentLocks();
        setStatusAnnouncement("Trecho finalizado.");
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (isHudTarget(e.target)) return;
      e.preventDefault();
    };

    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("dblclick", onDoubleClick);
    container.addEventListener("contextmenu", onContextMenu);
    return () => {
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("dblclick", onDoubleClick);
      container.removeEventListener("contextmenu", onContextMenu);
    };
  }, [
    containerRef,
    projection,
    anchor,
    prevSegmentAngleDeg,
    salaConfig.paredes,
    chainStart,
    chainPoints.length,
    wallDrawSettings,
    lockedLengthM,
    lockedAngleDeg,
    commitSegment,
    resetSegmentLocks,
  ]);

  // Global CAD keyboard integration (Esc, modifiers, direct numeric entry)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        setModifiers((m) => ({ ...m, alt: true }));
      } else if (e.key === "Shift") {
        setModifiers((m) => ({ ...m, shift: true }));
      }

      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (e.key === "Escape") {
        e.preventDefault();
        if (chainPoints.length > 0 || lengthLocked || angleLocked) {
          setChainPoints([]);
          resetSegmentLocks();
          setStatusAnnouncement("Trecho atual cancelado.");
        } else {
          exitWallDrawMode();
        }
        return;
      }

      if (!inInput && anchor && !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setLengthLocked(true);
        setLengthInput(e.key);
        setValidationError(null);
        lengthInputRef.current?.focus();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        setModifiers((m) => ({ ...m, alt: false }));
      } else if (e.key === "Shift") {
        setModifiers((m) => ({ ...m, shift: false }));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [anchor, chainPoints.length, lengthLocked, angleLocked, resetSegmentLocks, exitWallDrawMode]);

  const handleApplyMeasurements = (e: FormEvent) => {
    e.preventDefault();
    if (!anchor) {
      setValidationError("Clique na vista superior para definir o ponto inicial.");
      return;
    }

    const chosenLengthM = lengthLocked
      ? parseMeasurementToMeters(lengthInput, displayUnit)
      : preview && preview.lengthM > 0
        ? preview.lengthM
        : null;

    if (chosenLengthM === null || chosenLengthM <= 0) {
      setValidationError(`Informe um comprimento válido em ${displayUnit}.`);
      lengthInputRef.current?.focus();
      return;
    }

    const chosenAngleDeg = angleLocked
      ? parseAngleDeg(angleInput)
      : preview
        ? preview.angleDeg
        : 0;

    if (chosenAngleDeg === null) {
      setValidationError("Informe um ângulo válido em graus.");
      angleInputRef.current?.focus();
      return;
    }

    const resolved = resolveWallDrawPoint({
      rawPoint: rawCursorWorld ?? { x: anchor.x + 1, z: anchor.z },
      anchor,
      prevSegmentAngleDeg,
      walls: salaConfig.paredes,
      chainStart,
      chainPointCount: chainPoints.length,
      pixelsPerMeter: projection.pixelsPerMeter,
      settings: wallDrawSettings,
      bypassSnap: modifiers.alt,
      forceOrthoShift: modifiers.shift,
      lockedLengthM: chosenLengthM,
      lockedAngleDeg: chosenAngleDeg,
    });

    commitSegment(resolved.point, resolved.isClosingLoop);
  };

  const handleMeasurementInputKeyDown = (
    e: ReactKeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229 || e.nativeEvent.keyCode === 229) {
        return;
      }
      measurementFormRef.current?.requestSubmit();
    }
  };

  const handleCloseLoopAction = () => {
    if (chainPoints.length < 3 || !anchor || !chainStart) return;
    commitSegment(chainStart, true);
  };

  const handleResetChainAction = () => {
    if (chainPoints.length === 0) return;
    setChainPoints([]);
    resetSegmentLocks();
    setStatusAnnouncement("Trecho reiniciado. Clique para definir novo ponto inicial.");
  };

  const anchorScreen = anchor ? projection.project(anchor) : null;
  const previewScreen = preview ? projection.project(preview.point) : null;
  const chainStartScreen =
    chainPoints.length >= 3 && chainStart ? projection.project(chainStart) : null;

  const liveLengthText = lengthLocked
    ? lengthInput
    : preview && preview.lengthM > 0
      ? formatMetersForInput(preview.lengthM, displayUnit)
      : "";
  const liveAngleText = angleLocked
    ? angleInput
    : preview && anchor
      ? preview.angleDeg.toFixed(1).replace(/\.0$/, "")
      : "";

  const activeWallPolygonScreen = useMemo(() => {
    if (!anchor || !preview || preview.lengthM < 0.02) return null;
    const outline = computeWallPolygonOutline({
      x1: anchor.x,
      z1: anchor.z,
      x2: preview.point.x,
      z2: preview.point.z,
      espessura_m: wallDrawSettings.wallThicknessM,
    });
    if (!outline) return null;
    return outline.map((pt) => projection.project(pt));
  }, [anchor, preview, wallDrawSettings.wallThicknessM, projection]);

  return (
    <>
      {/* Screen-reader live region outside the toolbar */}
      <p role="status" className="sr-only">
        {statusAnnouncement}
      </p>

      {/* Top-View CAD SVG Overlay */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${projection.width} ${projection.height}`}
        className="pointer-events-none absolute inset-0 z-10 w-full h-full overflow-visible"
      >
        {/* Existing wall footprints, edges, vertices and dimensions */}
        {salaConfig.paredes.map((wall) => {
          const p1 = projection.project({ x: wall.x1, z: wall.z1 });
          const p2 = projection.project({ x: wall.x2, z: wall.z2 });
          const outline = computeWallPolygonOutline(wall);
          const outlineAttr = outline
            ? outline
                .map((pt) => {
                  const sp = projection.project(pt);
                  return `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
                })
                .join(" ")
            : null;
          const lenM = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const screenLen = Math.hypot(dx, dy) || 1;
          const nx = dy / screenLen;
          const ny = -dx / screenLen;
          const midX = (p1.x + p2.x) * 0.5 + nx * 16;
          const midY = (p1.y + p2.y) * 0.5 + ny * 16;
          const label = `${formatDimension(lenM * 1000, displayUnit)} ${displayUnit}`;

          return (
            <g key={wall.id}>
              {outlineAttr && (
                <polygon
                  points={outlineAttr}
                  fill="rgba(19, 53, 79, 0.14)"
                  stroke="rgba(19, 53, 79, 0.45)"
                  strokeWidth={1}
                />
              )}
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#13354F"
                strokeWidth={2}
              />
              <circle cx={p1.x} cy={p1.y} r={3.5} fill="#FFFFFF" stroke="#13354F" strokeWidth={1.75} />
              <circle cx={p2.x} cy={p2.y} r={3.5} fill="#FFFFFF" stroke="#13354F" strokeWidth={1.75} />
              {screenLen >= 34 && (
                <g transform={`translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`}>
                  <rect
                    x={-28}
                    y={-9}
                    width={56}
                    height={18}
                    rx={3}
                    fill="rgba(250, 249, 246, 0.92)"
                    stroke="#D6D3D1"
                    strokeWidth={1}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={10}
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fill="#1C1917"
                  >
                    {label}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Loop close halo on chain start */}
        {chainStartScreen && (
          <circle
            cx={chainStartScreen.x}
            cy={chainStartScreen.y}
            r={11}
            fill="none"
            stroke="#0F766E"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
        )}

        {/* Active rubber-band wall preview */}
        {anchor && preview && anchorScreen && previewScreen && (
          <g>
            {/* Axis-alignment tracking guide */}
            {preview.snapKind === "axis-align" && preview.alignGuideFrom && (() => {
              const fromScr = projection.project(preview.alignGuideFrom);
              return (
                <line
                  x1={fromScr.x}
                  y1={fromScr.y}
                  x2={previewScreen.x}
                  y2={previewScreen.y}
                  stroke="#0F766E"
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                />
              );
            })()}

            {/* Extended angle snap guide ray */}
            {preview.isAngleSnapped && preview.lengthM > 0.05 && (() => {
              const rad = (preview.angleDeg * Math.PI) / 180;
              const farScr = projection.project({
                x: anchor.x + Math.cos(rad) * (preview.lengthM + 4),
                z: anchor.z + Math.sin(rad) * (preview.lengthM + 4),
              });
              return (
                <line
                  x1={anchorScreen.x}
                  y1={anchorScreen.y}
                  x2={farScr.x}
                  y2={farScr.y}
                  stroke="rgba(19, 53, 79, 0.35)"
                  strokeWidth={1}
                  strokeDasharray="5 5"
                />
              );
            })()}

            {/* Wall thickness preview polygon */}
            {activeWallPolygonScreen && (
              <polygon
                points={activeWallPolygonScreen
                  .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
                  .join(" ")}
                fill={
                  preview.isValidLength
                    ? "rgba(19, 53, 79, 0.22)"
                    : "rgba(220, 38, 38, 0.16)"
                }
                stroke={preview.isValidLength ? "#13354F" : "#DC2626"}
                strokeWidth={1.2}
                strokeDasharray="4 2"
              />
            )}

            <line
              x1={anchorScreen.x}
              y1={anchorScreen.y}
              x2={previewScreen.x}
              y2={previewScreen.y}
              stroke={preview.isValidLength ? "#13354F" : "#DC2626"}
              strokeWidth={2.5}
            />

            <circle
              cx={anchorScreen.x}
              cy={anchorScreen.y}
              r={4.5}
              fill="#13354F"
              stroke="#FFFFFF"
              strokeWidth={1.5}
            />

            {/* Angle arc & degree readout near anchor */}
            {preview.lengthM > 0.08 && (
              <g transform={`translate(${(anchorScreen.x + 22).toFixed(1)}, ${(anchorScreen.y - 12).toFixed(1)})`}>
                <rect
                  x={-18}
                  y={-9}
                  width={36}
                  height={16}
                  rx={3}
                  fill="rgba(28, 25, 23, 0.85)"
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={9.5}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fill="#FAF9F6"
                >
                  {Math.round(preview.angleDeg)}°
                </text>
              </g>
            )}

            {/* Live dimension badge along preview line */}
            {preview.lengthM > 0.02 && (
              <g
                transform={`translate(${((anchorScreen.x + previewScreen.x) * 0.5).toFixed(1)}, ${((anchorScreen.y + previewScreen.y) * 0.5 - 18).toFixed(1)})`}
              >
                <rect
                  x={-52}
                  y={-11}
                  width={104}
                  height={20}
                  rx={4}
                  fill={preview.isValidLength ? "#13354F" : "#991B1B"}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={10.5}
                  fontWeight={600}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fill="#FFFFFF"
                >
                  {formatDimension(preview.lengthM * 1000, displayUnit)} {displayUnit} ·{" "}
                  {preview.angleDeg.toFixed(1).replace(/\.0$/, "")}°
                </text>
              </g>
            )}
          </g>
        )}

        {/* Active snap marker (endpoint / close-loop / midpoint / axis-align) */}
        {preview && previewScreen && (preview.snappedTargetPoint || preview.snapKind === "axis-align") && (
          <g>
            {preview.snapKind === "midpoint" ? (
              <rect
                x={previewScreen.x - 6}
                y={previewScreen.y - 6}
                width={12}
                height={12}
                transform={`rotate(45 ${previewScreen.x} ${previewScreen.y})`}
                fill="none"
                stroke="#0F766E"
                strokeWidth={2}
              />
            ) : (
              <g>
                <circle
                  cx={previewScreen.x}
                  cy={previewScreen.y}
                  r={8}
                  fill="none"
                  stroke={preview.isClosingLoop ? "#0F766E" : "#13354F"}
                  strokeWidth={2}
                />
                <circle
                  cx={previewScreen.x}
                  cy={previewScreen.y}
                  r={3}
                  fill={preview.isClosingLoop ? "#0F766E" : "#13354F"}
                />
              </g>
            )}
            {preview.snapLabel && (
              <g transform={`translate(${(previewScreen.x + 14).toFixed(1)}, ${(previewScreen.y + 16).toFixed(1)})`}>
                <rect
                  x={0}
                  y={-9}
                  width={Math.max(46, preview.snapLabel.length * 6.5 + 12)}
                  height={18}
                  rx={3}
                  fill="#0F766E"
                />
                <text
                  x={6}
                  y={0}
                  dominantBaseline="central"
                  fontSize={10}
                  fontWeight={600}
                  fill="#FFFFFF"
                >
                  {preview.snapLabel}
                </text>
              </g>
            )}
          </g>
        )}
      </svg>

      {/* Floating CAD HUD: Toolbar + Measurement Inputs */}
      <div
        data-wall-draw-hud="true"
        className="pointer-events-auto absolute top-16 left-1/2 -translate-x-1/2 z-20 w-[min(96%,760px)] rounded border border-outline-subtle bg-surface-card/95 backdrop-blur-sm shadow-[0_4px_16px_rgba(0,0,0,0.12)] p-2.5 space-y-2"
      >
        {/* Accessible CAD Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            ref={toolbarRef}
            role="toolbar"
            aria-label="Ferramentas de desenho de paredes"
            {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
            className="flex flex-wrap items-center gap-1.5"
          >
            <div role="group" aria-label="Snaps de desenho" className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                aria-pressed={wallDrawSettings.pointSnap}
                title="Snap ponto a ponto (vértices e meios)"
                onClick={() =>
                  updateWallDrawSettings({ pointSnap: !wallDrawSettings.pointSnap })
                }
                className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                  wallDrawSettings.pointSnap
                    ? "bg-brand-secondary-medium text-white border-brand-secondary-medium"
                    : "bg-surface text-ink-muted border-outline-base hover:text-ink-primary"
                }`}
              >
                <Crosshair className="w-3 h-3" aria-hidden="true" />
                <span>Snap Ponto</span>
              </button>

              <button
                type="button"
                aria-pressed={wallDrawSettings.angleSnap}
                title="Ativar ou desativar snap de ângulo das retas"
                onClick={() =>
                  updateWallDrawSettings({ angleSnap: !wallDrawSettings.angleSnap })
                }
                className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                  wallDrawSettings.angleSnap
                    ? "bg-brand-secondary-medium text-white border-brand-secondary-medium"
                    : "bg-surface text-ink-muted border-outline-base hover:text-ink-primary"
                }`}
              >
                <Compass className="w-3 h-3" aria-hidden="true" />
                <span>Snap Ângulo</span>
              </button>

              <div
                role="group"
                aria-label="Passo do ângulo"
                className="inline-flex items-center rounded-xs border border-outline-base bg-surface p-0.5"
              >
                {ANGLE_STEPS.map((deg) => {
                  const active = wallDrawSettings.angleStepDeg === deg;
                  return (
                    <button
                      key={deg}
                      type="button"
                      aria-pressed={active}
                      title={`Snap de ângulo em múltiplos de ${deg}°`}
                      onClick={() =>
                        updateWallDrawSettings({ angleStepDeg: deg, angleSnap: true })
                      }
                      className={`min-h-[24px] px-1.5 rounded-xs font-mono text-[10px] font-medium transition-colors ${
                        active
                          ? "bg-brand-off-black text-brand-off-white"
                          : "text-ink-muted hover:text-ink-primary"
                      }`}
                    >
                      {deg}°
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-pressed={wallDrawSettings.axisAlignSnap}
                title="Alinhar com coordenadas X/Z de pontos existentes"
                onClick={() =>
                  updateWallDrawSettings({
                    axisAlignSnap: !wallDrawSettings.axisAlignSnap,
                  })
                }
                className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                  wallDrawSettings.axisAlignSnap
                    ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                    : "bg-surface text-ink-muted border-outline-base hover:text-ink-primary"
                }`}
              >
                <Magnet className="w-3 h-3" aria-hidden="true" />
                <span>Alinhar</span>
              </button>
            </div>

            <span
              role="separator"
              aria-orientation="vertical"
              className="h-5 border-l border-outline-subtle mx-0.5"
            />

            <div role="group" aria-label="Ações do desenho" className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                aria-disabled={chainPoints.length < 3}
                title="Fechar polígono conectando ao ponto inicial"
                onClick={handleCloseLoopAction}
                className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                  chainPoints.length < 3
                    ? "opacity-40 cursor-not-allowed bg-surface text-ink-muted border-outline-base"
                    : "bg-success-container text-success-text border-success-border hover:opacity-90"
                }`}
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Fechar Contorno</span>
              </button>

              <button
                type="button"
                aria-disabled={chainPoints.length === 0}
                title="Finalizar sequência atual e iniciar novo trecho"
                onClick={handleResetChainAction}
                className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                  chainPoints.length === 0
                    ? "opacity-40 cursor-not-allowed bg-surface text-ink-muted border-outline-base"
                    : "bg-surface text-ink-primary border-outline-base hover:bg-surface-subtle"
                }`}
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Novo Trecho</span>
              </button>

              <button
                type="button"
                title="Sair do modo de desenho de paredes"
                onClick={exitWallDrawMode}
                className="inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-xs text-[11px] font-medium bg-brand-off-black text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black transition-colors"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                <span>Concluir Desenho</span>
              </button>
            </div>
          </div>
        </div>

        {/* Measurement Input Form */}
        <form
          ref={measurementFormRef}
          onSubmit={handleApplyMeasurements}
          className="flex flex-wrap items-end gap-2 pt-1.5 border-t border-outline-subtle text-xs"
        >
          <div className="flex flex-col gap-0.5 min-w-[105px] flex-1">
            <label htmlFor={lengthInputId} className="text-[10px] font-medium text-ink-muted">
              Comprimento ({displayUnit})
            </label>
            <input
              id={lengthInputId}
              ref={lengthInputRef}
              type="text"
              inputMode="decimal"
              value={liveLengthText}
              placeholder={anchor ? "Ex.: 250" : "Clique início"}
              onChange={(e) => {
                const v = e.target.value;
                if (v.trim() === "") {
                  setLengthLocked(false);
                  setLengthInput("");
                } else {
                  setLengthLocked(true);
                  setLengthInput(v);
                }
                setValidationError(null);
              }}
              onKeyDown={handleMeasurementInputKeyDown}
              className="h-7 px-2 rounded-xs border border-outline-base bg-surface font-mono text-xs text-ink-primary focus:border-brand-off-black focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-0.5 w-20">
            <label htmlFor={angleInputId} className="text-[10px] font-medium text-ink-muted">
              Ângulo (°)
            </label>
            <input
              id={angleInputId}
              ref={angleInputRef}
              type="text"
              inputMode="decimal"
              value={liveAngleText}
              placeholder="0"
              onChange={(e) => {
                const v = e.target.value;
                if (v.trim() === "") {
                  setAngleLocked(false);
                  setAngleInput("");
                } else {
                  setAngleLocked(true);
                  setAngleInput(v);
                }
                setValidationError(null);
              }}
              onKeyDown={handleMeasurementInputKeyDown}
              className="h-7 px-2 rounded-xs border border-outline-base bg-surface font-mono text-xs text-ink-primary focus:border-brand-off-black focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-0.5 w-20">
            <label htmlFor={heightInputId} className="text-[10px] font-medium text-ink-muted">
              Altura (m)
            </label>
            <input
              id={heightInputId}
              type="number"
              step={0.1}
              min={0.5}
              max={12}
              value={salaConfig.altura_parede_m}
              onChange={(e) => {
                const nextH = Number(e.target.value);
                if (Number.isFinite(nextH) && nextH >= 0.5) {
                  setSalaDimensions(
                    salaConfig.largura_m,
                    salaConfig.profundidade_m,
                    nextH,
                  );
                }
              }}
              className="h-7 px-2 rounded-xs border border-outline-base bg-surface font-mono text-xs text-ink-primary"
            />
          </div>

          <div className="flex flex-col gap-0.5 w-20">
            <label htmlFor={thicknessInputId} className="text-[10px] font-medium text-ink-muted">
              Espessura (cm)
            </label>
            <input
              id={thicknessInputId}
              type="number"
              step={1}
              min={5}
              max={100}
              value={Math.round(wallDrawSettings.wallThicknessM * 100)}
              onChange={(e) => {
                const cm = Number(e.target.value);
                if (Number.isFinite(cm) && cm >= 5) {
                  updateWallDrawSettings({ wallThicknessM: cm / 100 });
                }
              }}
              className="h-7 px-2 rounded-xs border border-outline-base bg-surface font-mono text-xs text-ink-primary"
            />
          </div>

          <button
            type="submit"
            className="h-7 px-3 rounded-xs bg-brand-secondary-medium text-white text-[11px] font-medium hover:opacity-90 transition-opacity"
          >
            Aplicar Medida
          </button>
        </form>

        {/* Contextual Hint / Validation Error */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {validationError ? (
            <span className="font-medium text-error-text">{validationError}</span>
          ) : !anchor ? (
            <span className="text-ink-muted">
              Clique na vista superior para definir o ponto inicial da linha (snap ativo em vértices existentes).
            </span>
          ) : (
            <span className="text-ink-muted">
              Clique no próximo ponto, digite uma medida + <strong className="font-mono text-ink-primary">Enter</strong>, ou clique direito / <strong className="font-mono text-ink-primary">Esc</strong> para encerrar o trecho.
            </span>
          )}
          <span className="font-mono text-[10px] text-ink-subtle tabular-nums">
            {salaConfig.paredes.length}/{MAX_WALL_SEGMENTS} seg.
            {modifiers.alt ? " · Alt: Snap livre" : modifiers.shift ? " · Shift: 45°" : ""}
          </span>
        </div>
      </div>
    </>
  );
}
