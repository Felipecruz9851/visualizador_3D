import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import {
  Box,
  Crosshair,
  Eye,
  Grid3X3,
  Maximize2,
  MousePointer2,
  PenTool,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import * as THREE from "three";
import type { PecaResponse, UnidadeMedida } from "../../api/types";
import { formatDimension } from "../../three/boundsCalculator";
import {
  applyModeloPecasToClonedScene,
  prepareNormalizedClonedModel,
  type PreparedClonedModel,
} from "../../three/configurator/cloneModelScene";
import {
  computePolygonMetrics,
  ensureCanonicalWinding,
  extractAutoContourFromObject3D,
  roundCoord,
  validatePolygon2D,
  type Point2D,
} from "../../three/configurator/polygon2d";

export type PolygonEditorTool = "edit" | "draw" | "edges";

export interface TopViewPolygonEditorProps {
  glbUrl: string;
  pecas: PecaResponse[];
  vertices: Point2D[];
  disabledEdges: number[];
  displayUnit: UnidadeMedida;
  onChangePolygon: (nextVertices: Point2D[], nextDisabledEdges: number[]) => void;
  onModelLoaded?: (metrics: {
    widthM: number;
    heightM: number;
    depthM: number;
    autoContour: (toleranceM: number) => Point2D[];
  }) => void;
}

class EditorCanvasBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full items-center justify-center p-6 text-xs text-error-text bg-studio">
          Não foi possível renderizar o modelo .glb no editor de contorno.
        </div>
      );
    }
    return this.props.children;
  }
}

function OrthoCameraRig({
  pixelsPerMeter,
  panOffset,
}: {
  pixelsPerMeter: number;
  panOffset: Point2D;
}) {
  const { camera, size, invalidate } = useThree();

  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    if (!ortho.isOrthographicCamera) return;

    ortho.left = -size.width / 2;
    ortho.right = size.width / 2;
    ortho.top = size.height / 2;
    ortho.bottom = -size.height / 2;
    ortho.zoom = Math.max(10, pixelsPerMeter);
    ortho.position.set(panOffset.x, 30, panOffset.z);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(panOffset.x, 0, panOffset.z);
    ortho.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, pixelsPerMeter, panOffset.x, panOffset.z, invalidate]);

  return null;
}

function EditorGlbContent({
  glbUrl,
  pecas,
  onPrepared,
}: {
  glbUrl: string;
  pecas: PecaResponse[];
  onPrepared: (prepared: PreparedClonedModel) => void;
}) {
  const gltf = useGLTF(glbUrl, false);
  const prepared = useMemo(() => prepareNormalizedClonedModel(gltf), [gltf]);

  useEffect(() => {
    applyModeloPecasToClonedScene(prepared, pecas);
  }, [prepared, pecas]);

  useEffect(() => {
    onPrepared(prepared);
  }, [prepared, onPrepared]);

  return (
    <group
      position={[
        prepared.pivotOffset.x,
        prepared.pivotOffset.y,
        prepared.pivotOffset.z,
      ]}
    >
      <primitive object={prepared.sceneRoot} />
    </group>
  );
}

function PreviewPrism3D({
  vertices,
  disabledEdges,
  heightM,
}: {
  vertices: Point2D[];
  disabledEdges: number[];
  heightM: number;
}) {
  const disabledSet = useMemo(() => new Set(disabledEdges), [disabledEdges]);

  const { enabledGeom, disabledGeom, verticalGeom } = useMemo(() => {
    const enabledPts: THREE.Vector3[] = [];
    const disabledPts: THREE.Vector3[] = [];
    const vertPts: THREE.Vector3[] = [];
    const h = Math.max(heightM, 0.05);
    const n = vertices.length;

    for (let i = 0; i < n; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % n];
      const bucket = disabledSet.has(i) ? disabledPts : enabledPts;

      bucket.push(new THREE.Vector3(a.x, 0.002, a.z), new THREE.Vector3(b.x, 0.002, b.z));
      bucket.push(new THREE.Vector3(a.x, h, a.z), new THREE.Vector3(b.x, h, b.z));
      vertPts.push(new THREE.Vector3(a.x, 0.002, a.z), new THREE.Vector3(a.x, h, a.z));
    }

    const gEnabled = new THREE.BufferGeometry().setFromPoints(enabledPts);
    const gDisabled = new THREE.BufferGeometry().setFromPoints(disabledPts);
    const gVert = new THREE.BufferGeometry().setFromPoints(vertPts);
    return { enabledGeom: gEnabled, disabledGeom: gDisabled, verticalGeom: gVert };
  }, [vertices, disabledSet, heightM]);

  useEffect(() => {
    return () => {
      enabledGeom.dispose();
      disabledGeom.dispose();
      verticalGeom.dispose();
    };
  }, [enabledGeom, disabledGeom, verticalGeom]);

  return (
    <group userData={{ isHelper: true }}>
      <lineSegments geometry={enabledGeom}>
        <lineBasicMaterial color="#13354F" />
      </lineSegments>
      <lineSegments geometry={disabledGeom}>
        <lineBasicMaterial color="#9CA3AF" transparent opacity={0.65} />
      </lineSegments>
      <lineSegments geometry={verticalGeom}>
        <lineBasicMaterial color="#44403B" transparent opacity={0.45} />
      </lineSegments>
    </group>
  );
}

export function TopViewPolygonEditor({
  glbUrl,
  pecas,
  vertices,
  disabledEdges,
  displayUnit,
  onChangePolygon,
  onModelLoaded,
}: TopViewPolygonEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });
  const [viewKind, setViewKind] = useState<"top" | "preview3d">("top");
  const [tool, setTool] = useState<PolygonEditorTool>("edit");
  const [gridSnapMm, setGridSnapMm] = useState<number>(10);
  const [zoomMultiplier, setZoomMultiplier] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<Point2D>({ x: 0, z: 0 });
  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);
  const [draftVertices, setDraftVertices] = useState<Point2D[]>([]);
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [modelDims, setModelDims] = useState({ widthM: 1.4, heightM: 0.8, depthM: 1.0 });

  const preparedRef = useRef<PreparedClonedModel | null>(null);
  const dragVertexRef = useRef<{ index: number; shiftKey: boolean } | null>(null);
  const panDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPan: Point2D;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handlePrepared = useCallback(
    (prepared: PreparedClonedModel) => {
      preparedRef.current = prepared;
      setModelDims({
        widthM: prepared.widthM,
        heightM: prepared.heightM,
        depthM: prepared.depthM,
      });
      onModelLoaded?.({
        widthM: prepared.widthM,
        heightM: prepared.heightM,
        depthM: prepared.depthM,
        autoContour: (toleranceM: number) =>
          extractAutoContourFromObject3D(
            prepared.sceneRoot,
            prepared.pivotOffset,
            toleranceM,
            { widthM: prepared.widthM, depthM: prepared.depthM },
          ),
      });
    },
    [onModelLoaded],
  );

  const basePixelsPerMeter = useMemo(() => {
    const minViewport = Math.min(viewportSize.width, viewportSize.height);
    const maxFootprint = Math.max(modelDims.widthM, modelDims.depthM, 0.5);
    return (minViewport * 0.58) / maxFootprint;
  }, [viewportSize.width, viewportSize.height, modelDims.widthM, modelDims.depthM]);

  const pixelsPerMeter = basePixelsPerMeter * zoomMultiplier;

  const worldToScreen = useCallback(
    (p: Point2D) => ({
      x: viewportSize.width * 0.5 + (p.x - panOffset.x) * pixelsPerMeter,
      y: viewportSize.height * 0.5 + (p.z - panOffset.z) * pixelsPerMeter,
    }),
    [viewportSize.width, viewportSize.height, panOffset.x, panOffset.z, pixelsPerMeter],
  );

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = containerRef.current?.getBoundingClientRect();
      const localX = clientX - (rect?.left ?? 0);
      const localY = clientY - (rect?.top ?? 0);
      return {
        x: panOffset.x + (localX - viewportSize.width * 0.5) / pixelsPerMeter,
        z: panOffset.z + (localY - viewportSize.height * 0.5) / pixelsPerMeter,
      };
    },
    [viewportSize.width, viewportSize.height, panOffset.x, panOffset.z, pixelsPerMeter],
  );

  const snapWorldPoint = useCallback(
    (pt: Point2D, anchor?: Point2D, snapAngle = false): Point2D => {
      let x = pt.x;
      let z = pt.z;

      if (snapAngle && anchor) {
        const dx = x - anchor.x;
        const dz = z - anchor.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          const step = Math.PI / 12; // 15 deg
          const ang = Math.round(Math.atan2(dz, dx) / step) * step;
          x = anchor.x + Math.cos(ang) * len;
          z = anchor.z + Math.sin(ang) * len;
        }
      }

      if (gridSnapMm > 0) {
        const stepM = gridSnapMm / 1000;
        x = Math.round(x / stepM) * stepM;
        z = Math.round(z / stepM) * stepM;
      }

      return { x: roundCoord(x, 4), z: roundCoord(z, 4) };
    },
    [gridSnapMm],
  );

  const validation = useMemo(
    () => validatePolygon2D(vertices, disabledEdges),
    [vertices, disabledEdges],
  );
  const metrics = useMemo(
    () => computePolygonMetrics(vertices, disabledEdges),
    [vertices, disabledEdges],
  );

  const handleDeleteVertex = useCallback(
    (idx: number) => {
      if (vertices.length <= 3) return;
      const nextVerts = vertices.filter((_, i) => i !== idx);
      // Adjust disabled edge indices conservatively
      const nextDisabled = disabledEdges
        .filter((e) => e !== idx && e !== (idx - 1 + vertices.length) % vertices.length)
        .map((e) => (e > idx ? e - 1 : e))
        .filter((e) => e < nextVerts.length);
      onChangePolygon(nextVerts, nextDisabled);
      setSelectedVertexIdx(null);
    },
    [vertices, disabledEdges, onChangePolygon],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (viewKind !== "top") return;
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedVertexIdx !== null &&
        tool === "edit" &&
        document.activeElement?.tagName !== "INPUT"
      ) {
        e.preventDefault();
        handleDeleteVertex(selectedVertexIdx);
      } else if (e.key === "Escape" && tool === "draw") {
        setDraftVertices([]);
        setTool("edit");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewKind, selectedVertexIdx, tool, handleDeleteVertex]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startClientX;
      const dy = e.clientY - panDragRef.current.startClientY;
      setPanOffset({
        x: panDragRef.current.startPan.x - dx / pixelsPerMeter,
        z: panDragRef.current.startPan.z - dy / pixelsPerMeter,
      });
      return;
    }

    const worldPt = screenToWorld(e.clientX, e.clientY);
    if (dragVertexRef.current !== null) {
      const idx = dragVertexRef.current.index;
      const prevIdx = (idx - 1 + vertices.length) % vertices.length;
      const snapped = snapWorldPoint(
        worldPt,
        vertices[prevIdx],
        e.shiftKey || dragVertexRef.current.shiftKey,
      );
      const next = vertices.map((v, i) => (i === idx ? snapped : v));
      onChangePolygon(next, disabledEdges);
      return;
    }

    if (tool === "draw") {
      const anchor = draftVertices[draftVertices.length - 1];
      setCursorWorld(snapWorldPoint(worldPt, anchor, e.shiftKey));
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (panDragRef.current) {
      panDragRef.current = null;
    }
    if (dragVertexRef.current !== null) {
      dragVertexRef.current = null;
    }
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      panDragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...panOffset },
      };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (tool === "draw" && e.button === 0) {
      const worldPt = screenToWorld(e.clientX, e.clientY);
      const anchor = draftVertices[draftVertices.length - 1];
      const snapped = snapWorldPoint(worldPt, anchor, e.shiftKey);

      if (draftVertices.length >= 3) {
        const firstScreen = worldToScreen(draftVertices[0]);
        const rect = containerRef.current?.getBoundingClientRect();
        const lx = e.clientX - (rect?.left ?? 0);
        const ly = e.clientY - (rect?.top ?? 0);
        if (Math.hypot(lx - firstScreen.x, ly - firstScreen.y) <= 14) {
          const normalized = ensureCanonicalWinding(draftVertices).vertices;
          onChangePolygon(normalized, []);
          setDraftVertices([]);
          setTool("edit");
          return;
        }
      }

      setDraftVertices((prev) => [...prev, snapped]);
    } else if (e.button === 0) {
      setSelectedVertexIdx(null);
    }
  };

  const handleInsertMidpoint = (edgeIndex: number, e: React.PointerEvent) => {
    e.stopPropagation();
    if (vertices.length >= 64) return;
    const a = vertices[edgeIndex];
    const b = vertices[(edgeIndex + 1) % vertices.length];
    const mid: Point2D = {
      x: roundCoord((a.x + b.x) * 0.5, 4),
      z: roundCoord((a.z + b.z) * 0.5, 4),
    };
    const nextVerts = [
      ...vertices.slice(0, edgeIndex + 1),
      mid,
      ...vertices.slice(edgeIndex + 1),
    ];
    const nextDisabled = disabledEdges.map((idx) =>
      idx > edgeIndex ? idx + 1 : idx,
    );
    onChangePolygon(nextVerts, nextDisabled);
    setSelectedVertexIdx(edgeIndex + 1);
  };

  const handleToggleEdgeSnap = (edgeIndex: number, e: React.PointerEvent) => {
    e.stopPropagation();
    const isDisabled = disabledEdges.includes(edgeIndex);
    const next = isDisabled
      ? disabledEdges.filter((i) => i !== edgeIndex)
      : [...disabledEdges, edgeIndex];
    onChangePolygon(vertices, next);
  };

  const screenPoints = useMemo(
    () => vertices.map(worldToScreen),
    [vertices, worldToScreen],
  );
  const polygonPointsAttr = useMemo(
    () => screenPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
    [screenPoints],
  );
  const conflictSet = useMemo(
    () => new Set(validation.conflictingEdges),
    [validation.conflictingEdges],
  );
  const disabledSet = useMemo(() => new Set(disabledEdges), [disabledEdges]);

  return (
    <section
      aria-label="Editor de Polígono na Vista de Topo"
      className="relative flex flex-col h-full min-h-[480px] bg-studio overflow-hidden border-r border-outline-subtle"
    >
      {/* Top Toolbar */}
      <div className="shrink-0 bg-surface-card border-b border-outline-subtle px-4 py-2 flex flex-wrap items-center justify-between gap-2 z-10">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded border border-outline-base bg-surface-subtle p-0.5">
            <button
              type="button"
              onClick={() => setViewKind("top")}
              aria-pressed={viewKind === "top"}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                viewKind === "top"
                  ? "bg-brand-off-black text-brand-off-white"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Vista de Topo (2D)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewKind("preview3d")}
              aria-pressed={viewKind === "preview3d"}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                viewKind === "preview3d"
                  ? "bg-brand-off-black text-brand-off-white"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Box className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Prévia 3D do Prisma</span>
            </button>
          </div>

          {viewKind === "top" && (
            <div className="inline-flex rounded border border-outline-base bg-surface-subtle p-0.5 ml-1">
              <button
                type="button"
                onClick={() => {
                  setDraftVertices([]);
                  setTool("edit");
                }}
                aria-pressed={tool === "edit"}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                  tool === "edit"
                    ? "bg-brand-secondary-medium text-white"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Editar Vértices</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftVertices([]);
                  setTool("draw");
                }}
                aria-pressed={tool === "draw"}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                  tool === "draw"
                    ? "bg-brand-secondary-medium text-white"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Desenhar Polígono</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftVertices([]);
                  setTool("edges");
                }}
                aria-pressed={tool === "edges"}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                  tool === "edges"
                    ? "bg-brand-secondary-medium text-white"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Faces de Snap</span>
              </button>
            </div>
          )}
        </div>

        {viewKind === "top" && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <Grid3X3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Grade:</span>
              <select
                aria-label="Passo de grade no editor"
                value={gridSnapMm}
                onChange={(e) => setGridSnapMm(Number(e.target.value))}
                className="h-7 px-2 rounded-xs border border-outline-base bg-surface-card font-mono text-xs text-ink-primary"
              >
                <option value={10}>10 mm</option>
                <option value={50}>50 mm</option>
                <option value={100}>100 mm</option>
                <option value={0}>Livre</option>
              </select>
            </label>

            <div className="inline-flex items-center gap-1 border-l border-outline-subtle pl-2">
              <button
                type="button"
                aria-label="Aproximar vista de topo"
                onClick={() => setZoomMultiplier((z) => Math.min(8, z * 1.25))}
                className="inline-flex items-center justify-center w-7 h-7 rounded-xs border border-outline-subtle text-ink-muted hover:text-ink-primary"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Afastar vista de topo"
                onClick={() => setZoomMultiplier((z) => Math.max(0.25, z * 0.8))}
                className="inline-flex items-center justify-center w-7 h-7 rounded-xs border border-outline-subtle text-ink-muted hover:text-ink-primary"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoomMultiplier(1);
                  setPanOffset({ x: 0, z: 0 });
                }}
                className="inline-flex items-center gap-1 h-7 px-2 rounded-xs border border-outline-subtle text-xs font-medium text-ink-muted hover:text-ink-primary"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>Centralizar</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Canvas + Synchronized SVG Overlay */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-0 w-full h-full select-none"
        onWheel={(e) => {
          if (viewKind !== "top") return;
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          setZoomMultiplier((z) => Math.min(8, Math.max(0.25, z * factor)));
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <EditorCanvasBoundary resetKey={`${glbUrl}-${viewKind}`}>
          {viewKind === "top" ? (
            <Canvas
              orthographic
              frameloop="demand"
              dpr={[1, 1.5]}
              camera={{ position: [0, 30, 0], up: [0, 0, -1], near: 0.01, far: 200 }}
            >
              <color attach="background" args={["#F6F3EC"]} />
              <hemisphereLight args={["#FFFDF9", "#D6CFC2", 0.8]} />
              <directionalLight position={[4, 14, 4]} intensity={1.0} />
              <Environment resolution={128} frames={1}>
                <Lightformer
                  form="rect"
                  intensity={1.3}
                  color="#FFFDF9"
                  scale={[10, 10, 1]}
                  position={[0, 8, 2]}
                  rotation={[Math.PI / 2, 0, 0]}
                />
              </Environment>
              <Suspense fallback={null}>
                <EditorGlbContent
                  glbUrl={glbUrl}
                  pecas={pecas}
                  onPrepared={handlePrepared}
                />
              </Suspense>
              <gridHelper
                args={[20, 40, "#D6D3D1", "#E7E5E4"]}
                position={[0, -0.005, 0]}
                userData={{ isHelper: true }}
              />
              <OrthoCameraRig
                pixelsPerMeter={pixelsPerMeter}
                panOffset={panOffset}
              />
            </Canvas>
          ) : (
            <Canvas
              shadows
              frameloop="demand"
              dpr={[1, 1.5]}
              camera={{ fov: 38, near: 0.01, far: 200, position: [2.2, 1.7, 2.2] }}
            >
              <color attach="background" args={["#F6F3EC"]} />
              <hemisphereLight args={["#FFFDF9", "#D6CFC2", 0.7]} />
              <directionalLight position={[3, 6, 4]} intensity={1.1} castShadow />
              <Environment resolution={128} frames={1}>
                <Lightformer
                  form="rect"
                  intensity={1.5}
                  color="#FFFDF9"
                  scale={[10, 10, 1]}
                  position={[0, 6, 4]}
                  rotation={[Math.PI / 3, 0, 0]}
                />
              </Environment>
              <Suspense fallback={null}>
                <EditorGlbContent
                  glbUrl={glbUrl}
                  pecas={pecas}
                  onPrepared={handlePrepared}
                />
              </Suspense>
              <PreviewPrism3D
                vertices={vertices}
                disabledEdges={disabledEdges}
                heightM={modelDims.heightM}
              />
              <gridHelper
                args={[8, 20, "#D6D3D1", "#E7E5E4"]}
                position={[0, -0.002, 0]}
                userData={{ isHelper: true }}
              />
              <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
            </Canvas>
          )}
        </EditorCanvasBoundary>

        {/* 1:1 SVG Interactive Polygon Overlay in Top View */}
        {viewKind === "top" && (
          <svg
            data-testid="top-view-polygon-svg"
            width={viewportSize.width}
            height={viewportSize.height}
            className={`absolute inset-0 w-full h-full ${
              tool === "draw" ? "cursor-crosshair" : "cursor-default"
            }`}
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
          >
            {/* Origin axis cross */}
            {(() => {
              const o = worldToScreen({ x: 0, z: 0 });
              return (
                <g opacity={0.45} pointerEvents="none">
                  <line
                    x1={o.x - 10}
                    y1={o.y}
                    x2={o.x + 10}
                    y2={o.y}
                    stroke="#78716C"
                    strokeWidth={1}
                  />
                  <line
                    x1={o.x}
                    y1={o.y - 10}
                    x2={o.x}
                    y2={o.y + 10}
                    stroke="#78716C"
                    strokeWidth={1}
                  />
                </g>
              );
            })()}

            {/* Polygon Fill */}
            {tool !== "draw" && screenPoints.length >= 3 && (
              <polygon
                points={polygonPointsAttr}
                fill={
                  validation.valid
                    ? "rgba(19, 53, 79, 0.10)"
                    : "rgba(185, 28, 28, 0.14)"
                }
                stroke="none"
                pointerEvents="none"
              />
            )}

            {/* Edges + Normals + Dimensions + Midpoint Insert Handles */}
            {tool !== "draw" &&
              metrics.edges.map((edge, idx) => {
                const pA = worldToScreen(edge.start);
                const pB = worldToScreen(edge.end);
                const mid = { x: (pA.x + pB.x) * 0.5, y: (pA.y + pB.y) * 0.5 };
                const isConflict = conflictSet.has(idx);
                const isDisabled = disabledSet.has(idx);
                const isHovered = hoveredEdgeIdx === idx;
                const strokeColor = isConflict
                  ? "#B91C1C"
                  : isDisabled
                    ? "#9CA3AF"
                    : isHovered
                      ? "#44403B"
                      : "#13354F";

                const normalTip = {
                  x: mid.x + edge.normal.x * 16,
                  y: mid.y + edge.normal.z * 16,
                };

                return (
                  <g key={`edge-${idx}`}>
                    {/* Hit area for clicking edge */}
                    <line
                      x1={pA.x}
                      y1={pA.y}
                      x2={pB.x}
                      y2={pB.y}
                      stroke="transparent"
                      strokeWidth={14}
                      style={{ cursor: tool === "edges" ? "pointer" : "default" }}
                      onPointerEnter={() => setHoveredEdgeIdx(idx)}
                      onPointerLeave={() => setHoveredEdgeIdx(null)}
                      onPointerDown={(ev) => {
                        if (tool === "edges") {
                          handleToggleEdgeSnap(idx, ev);
                        }
                      }}
                    />

                    {/* Visible Edge */}
                    <line
                      x1={pA.x}
                      y1={pA.y}
                      x2={pB.x}
                      y2={pB.y}
                      stroke={strokeColor}
                      strokeWidth={isHovered ? 3 : 2.25}
                      strokeDasharray={isDisabled ? "6 4" : undefined}
                      pointerEvents="none"
                    />

                    {/* Outward Normal Indicator */}
                    {!isDisabled && !isConflict && (
                      <line
                        x1={mid.x}
                        y1={mid.y}
                        x2={normalTip.x}
                        y2={normalTip.y}
                        stroke="#13354F"
                        strokeWidth={1.5}
                        opacity={0.7}
                        pointerEvents="none"
                      />
                    )}

                    {/* Edge length & face angle badge */}
                    <g
                      transform={`translate(${mid.x + edge.normal.x * 22}, ${mid.y + edge.normal.z * 22})`}
                      pointerEvents="none"
                    >
                      <rect
                        x={-38}
                        y={-10}
                        width={76}
                        height={18}
                        rx={3}
                        fill="rgba(255,255,255,0.9)"
                        stroke="#E7E5E4"
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={10}
                        fontFamily="JetBrains Mono, monospace"
                        fill="#2E2A26"
                      >
                        {formatDimension(edge.lengthM * 1000, displayUnit)}
                        {displayUnit} · {Math.round(edge.edgeAngleDeg)}°
                      </text>
                    </g>

                    {/* Midpoint + handle to add vertex (edit mode) */}
                    {tool === "edit" && vertices.length < 64 && (
                      <g
                        transform={`translate(${mid.x}, ${mid.y})`}
                        style={{ cursor: "copy" }}
                        onPointerDown={(ev) => handleInsertMidpoint(idx, ev)}
                      >
                        <circle
                          r={6.5}
                          fill="#FFFFFF"
                          stroke="#13354F"
                          strokeWidth={1.5}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={10}
                          fontWeight="bold"
                          fill="#13354F"
                        >
                          +
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

            {/* Vertex Handles (edit mode) */}
            {tool !== "draw" &&
              screenPoints.map((sp, idx) => {
                const isSelected = selectedVertexIdx === idx;
                return (
                  <g
                    key={`vert-${idx}`}
                    transform={`translate(${sp.x}, ${sp.y})`}
                    style={{ cursor: tool === "edit" ? "grab" : "default" }}
                    onPointerDown={(ev) => {
                      if (tool !== "edit") return;
                      ev.stopPropagation();
                      if (ev.button === 2) {
                        handleDeleteVertex(idx);
                        return;
                      }
                      setSelectedVertexIdx(idx);
                      dragVertexRef.current = { index: idx, shiftKey: ev.shiftKey };
                      (ev.currentTarget.ownerSVGElement as SVGSVGElement)?.setPointerCapture?.(
                        ev.pointerId,
                      );
                    }}
                  >
                    <circle
                      r={isSelected ? 8 : 6}
                      fill={isSelected ? "#13354F" : "#FFFFFF"}
                      stroke={isSelected ? "#FFFFFF" : "#44403B"}
                      strokeWidth={2}
                    />
                    <text
                      y={-12}
                      textAnchor="middle"
                      fontSize={10}
                      fontFamily="JetBrains Mono, monospace"
                      fill="#44403B"
                      pointerEvents="none"
                    >
                      V{idx + 1}
                    </text>
                  </g>
                );
              })}

            {/* Draw-from-scratch preview */}
            {tool === "draw" && draftVertices.length > 0 && (
              <g pointerEvents="none">
                <polyline
                  points={[
                    ...draftVertices,
                    ...(cursorWorld ? [cursorWorld] : []),
                  ]
                    .map((p) => {
                      const sp = worldToScreen(p);
                      return `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
                    })
                    .join(" ")}
                  fill="none"
                  stroke="#13354F"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                />
                {draftVertices.map((p, idx) => {
                  const sp = worldToScreen(p);
                  return (
                    <circle
                      key={`draft-${idx}`}
                      cx={sp.x}
                      cy={sp.y}
                      r={idx === 0 && draftVertices.length >= 3 ? 8 : 5}
                      fill={idx === 0 ? "#13354F" : "#FFFFFF"}
                      stroke="#13354F"
                      strokeWidth={2}
                    />
                  );
                })}
              </g>
            )}
          </svg>
        )}

        {/* Contextual Hint Pill at bottom-left */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded bg-surface-card/95 border border-outline-subtle text-[11px] text-ink-muted shadow-sm">
            <Eye className="w-3.5 h-3.5 text-brand-secondary-medium" aria-hidden="true" />
            {viewKind === "preview3d" ? (
              <span>Prévia 3D: arraste para orbitar e validar a extrusão do polígono.</span>
            ) : tool === "draw" ? (
              <span>
                Clique para adicionar vértices ({draftVertices.length} pontos). Clique no ponto inicial para fechar ou Esc para cancelar.
              </span>
            ) : tool === "edges" ? (
              <span>
                Clique em qualquer aresta para habilitar/desabilitar o snap nessa face.
              </span>
            ) : (
              <span>
                Arraste vértices (Shift trava 15°), clique no + para chanfrar ou botão direito / Delete para remover vértice.
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
