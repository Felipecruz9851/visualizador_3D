import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import {
  Compass,
  Expand,
  Eye,
  EyeOff,
  Focus,
  Grid3X3,
  Layers,
  Maximize2,
  Move,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import { buildGlbUrl } from "../api/client";
import type { ModeloResponse, PecaResponse } from "../api/types";
import { ExplodeControlPanel } from "../components/viewer/ExplodeControlPanel";
import { formatDimension, type ModelSceneBounds } from "./boundsCalculator";
import { hasExplodableSubconjuntos } from "./explodeEngine";
import { ModelMeshNode } from "./ModelMeshNode";
import { PerfProbe, isPerfProbeEnabled } from "./perfProbe";
import { canvasPerfProps, usePerformanceSettings } from "../store/usePerformanceSettings";
import { useViewerStore } from "../store/useViewerStore";

export interface Viewport3DProps {
  modelo: ModeloResponse | null;
  pecas: PecaResponse[];
}

interface ViewportErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface ViewportErrorBoundaryState {
  errorMessage: string | null;
}

class ViewportErrorBoundary extends Component<
  ViewportErrorBoundaryProps,
  ViewportErrorBoundaryState
> {
  state: ViewportErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): ViewportErrorBoundaryState {
    return {
      errorMessage: error.message || "Falha ao renderizar o modelo 3D.",
    };
  }

  componentDidUpdate(prevProps: ViewportErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.errorMessage) {
      this.setState({ errorMessage: null });
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error captured for clean UI recovery without crashing the workspace
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-studio/95 z-20">
          <div className="max-w-md w-full rounded border border-error-border bg-error-container p-5 text-error-text">
            <h3 className="text-sm font-medium">
              Não foi possível carregar a geometria 3D
            </h3>
            <p className="mt-1 text-xs leading-relaxed">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ errorMessage: null })}
              className="mt-4 h-9 px-3 rounded-xs border border-error-text text-xs font-medium hover:bg-error-text hover:text-white transition-colors"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type OrbitControlsHandle = ComponentRef<typeof OrbitControls>;

interface CameraRigProps {
  modelBounds: ModelSceneBounds | null;
  activeSceneBoundsRef: React.MutableRefObject<(() => ModelSceneBounds | null) | null>;
  cameraResetNonce: number;
  interactionMode: "orbit" | "pan";
  zoomActionRef: React.MutableRefObject<((factor: number) => void) | null>;
}

function CameraRig({
  modelBounds,
  activeSceneBoundsRef,
  cameraResetNonce,
  interactionMode,
  zoomActionRef,
}: CameraRigProps) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  const lastFramedKeyRef = useRef<string | null>(null);
  const lastResetNonceRef = useRef<number>(cameraResetNonce);

  useEffect(() => {
    if (!modelBounds || !controlsRef.current) {
      return;
    }
    const nonceChanged = lastResetNonceRef.current !== cameraResetNonce;
    lastResetNonceRef.current = cameraResetNonce;

    const targetBounds = nonceChanged
      ? (activeSceneBoundsRef.current?.() ?? modelBounds)
      : modelBounds;

    const frameKey = `${targetBounds.center.x.toFixed(3)}:${targetBounds.center.y.toFixed(3)}:${targetBounds.center.z.toFixed(3)}:${targetBounds.maxDim.toFixed(3)}:${cameraResetNonce}`;
    if (lastFramedKeyRef.current === frameKey) {
      return;
    }
    lastFramedKeyRef.current = frameKey;

    const { center, size: boundsSize, near, far, minDistance, maxDistance } =
      targetBounds;
    const persp = camera as THREE.PerspectiveCamera;
    const aspect = size.height > 0 ? size.width / size.height : 1.5;
    const vFov = THREE.MathUtils.degToRad(persp.fov || 38);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const radius = Math.max(boundsSize.length() * 0.5, targetBounds.maxDim * 0.5);
    const halfMinFov = Math.max(Math.min(vFov, hFov) * 0.5, 0.1);
    const fitDistance = (radius / Math.sin(halfMinFov)) * 1.15;
    const dir = new THREE.Vector3(0.72, 0.42, 0.72).normalize();

    persp.near = near;
    persp.far = Math.max(far, modelBounds.far * 2);
    persp.position.copy(center).addScaledVector(dir, fitDistance);
    persp.updateProjectionMatrix();

    const controls = controlsRef.current;
    controls.target.copy(center);
    controls.minDistance = minDistance;
    controls.maxDistance = Math.max(maxDistance, modelBounds.maxDistance * 2);
    controls.update();
  }, [
    camera,
    size.width,
    size.height,
    modelBounds,
    activeSceneBoundsRef,
    cameraResetNonce,
  ]);

  useEffect(() => {
    zoomActionRef.current = (factor: number) => {
      const controls = controlsRef.current;
      if (!controls) {
        return;
      }
      const offset = camera.position.clone().sub(controls.target);
      const nextLength = offset.length() * factor;
      const minDist = controls.minDistance || 0.01;
      const maxDist = controls.maxDistance || 100000;
      const clamped = Math.min(maxDist, Math.max(minDist, nextLength));
      offset.setLength(clamped);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    return () => {
      zoomActionRef.current = null;
    };
  }, [camera, zoomActionRef]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      mouseButtons={
        interactionMode === "pan"
          ? {
              LEFT: THREE.MOUSE.PAN,
              MIDDLE: THREE.MOUSE.DOLLY,
              RIGHT: THREE.MOUSE.ROTATE,
            }
          : {
              LEFT: THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.DOLLY,
              RIGHT: THREE.MOUSE.PAN,
            }
      }
    />
  );
}

export function Viewport3D({ modelo, pecas }: Viewport3DProps) {
  const [modelBounds, setModelBounds] = useState<ModelSceneBounds | null>(null);
  const [interactionMode, setInteractionMode] = useState<"orbit" | "pan">(
    "orbit",
  );
  const [explodePanelOpen, setExplodePanelOpen] = useState(false);
  const zoomActionRef = useRef<((factor: number) => void) | null>(null);
  const activeSceneBoundsRef = useRef<(() => ModelSceneBounds | null) | null>(
    null,
  );

  const selectedPecaId = useViewerStore((s) => s.selectedPecaId);
  const hiddenPecaIds = useViewerStore((s) => s.hiddenPecaIds);
  const isolatedPecaId = useViewerStore((s) => s.isolatedPecaId);
  const showIgnored = useViewerStore((s) => s.showIgnored);
  const displayUnit = useViewerStore((s) => s.displayUnit);
  const showGrid = useViewerStore((s) => s.showGrid);
  const showFloorShadow = useViewerStore((s) => s.showFloorShadow);
  const performanceMode = usePerformanceSettings((s) => s.performanceMode);
  const perf = canvasPerfProps(performanceMode);
  const shadowsOn = showFloorShadow && !performanceMode;
  const showAxisIndicator = useViewerStore((s) => s.showAxisIndicator);
  const cameraResetNonce = useViewerStore((s) => s.cameraResetNonce);
  const visibleBounds = useViewerStore((s) => s.visibleBounds);
  const explodeFactor = useViewerStore((s) => s.explodeFactor);

  const hidePeca = useViewerStore((s) => s.hidePeca);
  const isolatePeca = useViewerStore((s) => s.isolatePeca);
  const showAllPecas = useViewerStore((s) => s.showAllPecas);
  const toggleGrid = useViewerStore((s) => s.toggleGrid);
  const toggleFloorShadow = useViewerStore((s) => s.toggleFloorShadow);
  const toggleAxisIndicator = useViewerStore((s) => s.toggleAxisIndicator);
  const triggerCameraReset = useViewerStore((s) => s.triggerCameraReset);
  const toggleExplode = useViewerStore((s) => s.toggleExplode);
  const resetExplode = useViewerStore((s) => s.resetExplode);

  useEffect(() => {
    setExplodePanelOpen(false);
  }, [modelo?.id]);

  const canUseSubconjuntoMode = useMemo(
    () => hasExplodableSubconjuntos(pecas),
    [pecas],
  );

  const glbUrl = useMemo(() => {
    if (!modelo) {
      return null;
    }
    return buildGlbUrl(
      modelo.glb_download_url,
      modelo.glb_versao,
      modelo.glb_sha256,
    );
  }, [modelo]);

  const handleModelBoundsChange = useCallback(
    (bounds: ModelSceneBounds | null) => {
      setModelBounds(bounds);
    },
    [],
  );

  const geometricPecas = useMemo(
    () => pecas.filter((peca) => peca.node_name_3d !== null),
    [pecas],
  );

  const eligibleGeometricCount = useMemo(
    () =>
      geometricPecas.filter(
        (peca) => showIgnored || peca.status_conciliacao !== "ignorada",
      ).length,
    [geometricPecas, showIgnored],
  );

  const selectedPeca = useMemo(
    () => pecas.find((peca) => peca.id === selectedPecaId) ?? null,
    [pecas, selectedPecaId],
  );

  const selectedIsGeometric =
    selectedPeca !== null && selectedPeca.node_name_3d !== null;
  const selectedIsIsolated =
    selectedPeca !== null && isolatedPecaId === selectedPeca.id;
  const selectedIsHidden =
    selectedPeca !== null && hiddenPecaIds.includes(selectedPeca.id);

  const isAllHidden =
    modelo !== null &&
    geometricPecas.length > 0 &&
    (visibleBounds === null || visibleBounds.visibleCount === 0);

  const lightScale = modelBounds?.maxDim ?? 2;
  const lightCenterX = modelBounds?.center.x ?? 0;
  const lightCenterY = modelBounds?.center.y ?? 0;
  const lightCenterZ = modelBounds?.center.z ?? 0;
  const shadowExtent = lightScale * (1.35 + explodeFactor * 1.25);
  const explodePercent = Math.round(explodeFactor * 100);
  const isExploded = explodeFactor > 0.001;

  const handleExplodeTrigger = () => {
    if (!explodePanelOpen && !isExploded) {
      setExplodePanelOpen(true);
      toggleExplode();
      return;
    }
    setExplodePanelOpen((prev) => !prev);
  };

  return (
    <section
      aria-label="Palco 3D Interativo"
      className="relative flex flex-col min-h-[55dvh] lg:min-h-0 h-full bg-studio overflow-clip"
    >
      {/* Top Floating Pill — Visible Bounds + Visual Helper Toggles */}
      <div className="pointer-events-none absolute top-4 inset-x-4 z-10 flex flex-wrap items-start justify-between gap-2">
        <div
          data-testid="visible-bounds-pill"
          className="pointer-events-auto flex flex-wrap items-center gap-3 px-4 py-2 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]"
        >
          {modelo && visibleBounds && visibleBounds.visibleCount > 0 ? (
            <>
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted">
                Dimensões Visíveis (L × A × P):
              </span>
              <span
                data-testid="visible-bounds-value"
                className="font-mono text-[13px] text-ink-primary tabular-nums"
              >
                {formatDimension(visibleBounds.width, displayUnit)} ×{" "}
                {formatDimension(visibleBounds.height, displayUnit)} ×{" "}
                {formatDimension(visibleBounds.depth, displayUnit)} {displayUnit}
              </span>
              <span className="text-xs text-ink-subtle border-l border-outline-subtle pl-3 tabular-nums">
                {visibleBounds.visibleCount} de {eligibleGeometricCount} visíveis
              </span>
              {isExploded && (
                <span
                  data-testid="explode-active-badge"
                  title="Dimensões exibidas referem-se à montagem fechada real"
                  className="px-2 py-0.5 rounded-xs border border-outline-strong bg-brand-off-white font-mono text-[11px] font-medium text-brand-off-black tabular-nums"
                >
                  Explodida · {explodePercent}%
                </span>
              )}
            </>
          ) : (
            <span
              data-testid="visible-bounds-empty"
              className="text-xs font-medium text-ink-muted"
            >
              {modelo ? "Nenhuma peça visível" : "Nenhum modelo selecionado"}
            </span>
          )}
        </div>

        {/* Optional Visual Helper Toggles + Exploded View Popover */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 p-1 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
            <button
              type="button"
              onClick={toggleGrid}
              aria-pressed={showGrid}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                showGrid
                  ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Grade</span>
            </button>
            <button
              type="button"
              onClick={toggleFloorShadow}
              aria-pressed={showFloorShadow}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                showFloorShadow
                  ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sombra</span>
            </button>
            <button
              type="button"
              onClick={toggleAxisIndicator}
              aria-pressed={showAxisIndicator}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                showAxisIndicator
                  ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Veio/Eixo</span>
            </button>
            <button
              type="button"
              disabled={!modelo}
              aria-expanded={explodePanelOpen}
              onClick={handleExplodeTrigger}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isExploded
                  ? "bg-brand-off-black text-brand-off-white border border-brand-off-black"
                  : explodePanelOpen
                    ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                    : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Expand className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">
                {isExploded ? `Explodir · ${explodePercent}%` : "Explodir"}
              </span>
            </button>
          </div>

          {explodePanelOpen && modelo && (
            <ExplodeControlPanel
              canUseSubconjuntoMode={canUseSubconjuntoMode}
              disabled={!modelo}
              onClose={() => setExplodePanelOpen(false)}
              onFrameView={triggerCameraReset}
            />
          )}
        </div>
      </div>

      {/* 3D Canvas or Empty States */}
      {!modelo || !glbUrl ? (
        <div className="flex-1 flex items-center justify-center p-8 text-center">
          <div className="max-w-sm rounded border border-outline-subtle bg-surface-card p-6">
            <h2 className="font-serif text-2xl text-ink-primary">
              Selecione um modelo 3D
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              Escolha um modelo cadastrado no seletor acima ou cadastre um novo
              arquivo `.glb` para iniciar a inspeção das peças.
            </p>
            <Link
              to="/modelos?novo=1"
              className="mt-4 inline-flex items-center justify-center h-10 px-4 rounded bg-brand-off-black text-brand-off-white text-sm font-medium hover:bg-brand-eucalipto hover:text-brand-off-black transition-colors"
            >
              Cadastrar Modelo (.glb)
            </Link>
          </div>
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 w-full h-full">
          <ViewportErrorBoundary resetKey={glbUrl}>
            <Canvas
              key={performanceMode ? "canvas-perf" : "canvas-full"}
              frameloop={perf.frameloop}
              dpr={perf.dpr}
              gl={perf.gl}
              shadows={shadowsOn}
              camera={{ fov: 38, near: 0.01, far: 1000, position: [2.5, 1.8, 2.5] }}
            >
              {isPerfProbeEnabled() && <PerfProbe />}
              <color attach="background" args={["#F6F3EC"]} />
              <hemisphereLight args={["#FFFDF9", "#D6CFC2", 0.65]} />
              <directionalLight
                position={[
                  lightCenterX + lightScale * 1.4,
                  lightCenterY + lightScale * 2.2,
                  lightCenterZ + lightScale * 1.6,
                ]}
                intensity={1.1}
                castShadow={shadowsOn}
                shadow-mapSize={[perf.shadowMapSize, perf.shadowMapSize]}
                shadow-bias={-0.0004}
                shadow-camera-near={Math.max(0.01, lightScale * 0.1)}
                shadow-camera-far={lightScale * 8}
                shadow-camera-left={-shadowExtent}
                shadow-camera-right={shadowExtent}
                shadow-camera-top={shadowExtent}
                shadow-camera-bottom={-shadowExtent}
              />
              <directionalLight
                position={[
                  lightCenterX - lightScale * 1.2,
                  lightCenterY + lightScale * 0.9,
                  lightCenterZ - lightScale * 1.4,
                ]}
                intensity={0.45}
              />

              <Environment resolution={256} frames={1}>
                <Lightformer
                  form="rect"
                  intensity={1.6}
                  color="#FFFDF9"
                  scale={[10, 10, 1]}
                  position={[0, 6, 4]}
                  rotation={[Math.PI / 3, 0, 0]}
                />
                <Lightformer
                  form="rect"
                  intensity={0.9}
                  color="#F5EFE6"
                  scale={[8, 6, 1]}
                  position={[-6, 3, -4]}
                  rotation={[0, Math.PI / 3, 0]}
                />
                <Lightformer
                  form="rect"
                  intensity={0.7}
                  color="#ECEAE4"
                  scale={[12, 12, 1]}
                  position={[0, -5, 0]}
                  rotation={[-Math.PI / 2, 0, 0]}
                />
              </Environment>

              <Suspense fallback={null}>
                <ModelMeshNode
                  glbUrl={glbUrl}
                  pecas={pecas}
                  onModelBoundsChange={handleModelBoundsChange}
                  activeSceneBoundsRef={activeSceneBoundsRef}
                />
              </Suspense>

              {modelBounds && showGrid && (
                <gridHelper
                  args={[modelBounds.gridSize, 20, "#D6D3D1", "#E7E5E4"]}
                  position={[
                    modelBounds.center.x,
                    modelBounds.minY - modelBounds.maxDim * 0.001,
                    modelBounds.center.z,
                  ]}
                  userData={{ isHelper: true }}
                />
              )}

              {modelBounds && showFloorShadow && (
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[
                    modelBounds.center.x,
                    modelBounds.minY - modelBounds.maxDim * 0.002,
                    modelBounds.center.z,
                  ]}
                  receiveShadow
                  userData={{ isHelper: true }}
                >
                  <planeGeometry
                    args={[modelBounds.gridSize, modelBounds.gridSize]}
                  />
                  <shadowMaterial transparent opacity={0.09} />
                </mesh>
              )}

              <CameraRig
                modelBounds={modelBounds}
                activeSceneBoundsRef={activeSceneBoundsRef}
                cameraResetNonce={cameraResetNonce}
                interactionMode={interactionMode}
                zoomActionRef={zoomActionRef}
              />
            </Canvas>
          </ViewportErrorBoundary>

          {/* All-Hidden Recovery Overlay */}
          {isAllHidden && (
            <div
              data-testid="all-hidden-overlay"
              className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 z-10"
            >
              <div className="pointer-events-auto max-w-sm w-full rounded border border-outline-subtle bg-surface-card/95 p-6 text-center shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
                <EyeOff
                  className="w-6 h-6 mx-auto text-ink-muted"
                  aria-hidden="true"
                />
                <h3 className="mt-3 font-serif text-xl text-ink-primary">
                  Nenhuma peça visível
                </h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Todas as peças geométricas exibíveis estão ocultas nesta sessão
                  de inspeção.
                </p>
                <button
                  type="button"
                  onClick={showAllPecas}
                  className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded bg-brand-off-black text-brand-off-white text-sm font-medium hover:bg-brand-eucalipto hover:text-brand-off-black transition-colors"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Mostrar Todas</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Floating Camera & Session Visibility Bar */}
      <div className="pointer-events-none absolute bottom-4 inset-x-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 p-1 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
          <button
            type="button"
            onClick={() => setInteractionMode("orbit")}
            aria-pressed={interactionMode === "orbit"}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
              interactionMode === "orbit"
                ? "bg-brand-off-black text-brand-off-white"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Orbitar</span>
          </button>
          <button
            type="button"
            onClick={() => setInteractionMode("pan")}
            aria-pressed={interactionMode === "pan"}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
              interactionMode === "pan"
                ? "bg-brand-off-black text-brand-off-white"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <Move className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pan</span>
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(0.82)}
            disabled={!modelo}
            aria-label="Aproximar zoom"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-40"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Zoom +</span>
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(1.22)}
            disabled={!modelo}
            aria-label="Afastar zoom"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-40"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Zoom -</span>
          </button>
          <button
            type="button"
            onClick={triggerCameraReset}
            disabled={!modelo}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-40"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Enquadrar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetExplode();
              triggerCameraReset();
            }}
            disabled={!modelo}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        {/* Temporary Session Visibility Actions (Q2 — never mutates DB) */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 p-1 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
          <button
            type="button"
            disabled={!selectedIsGeometric || selectedIsHidden}
            onClick={() => {
              if (selectedPeca) {
                hidePeca(selectedPeca.id);
              }
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xs border border-outline-subtle text-xs font-medium text-brand-off-black hover:bg-brand-off-white disabled:bg-surface-muted disabled:text-ink-subtle disabled:cursor-not-allowed transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ocultar Peça</span>
          </button>
          <button
            type="button"
            disabled={!selectedIsGeometric}
            aria-pressed={selectedIsIsolated}
            onClick={() => {
              if (selectedPeca) {
                isolatePeca(selectedPeca.id);
              }
            }}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xs border text-xs font-medium transition-colors disabled:bg-surface-muted disabled:text-ink-subtle disabled:border-outline-subtle disabled:cursor-not-allowed ${
              selectedIsIsolated
                ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                : "border-brand-off-black text-brand-off-black hover:bg-brand-off-black hover:text-brand-off-white"
            }`}
          >
            <Focus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{selectedIsIsolated ? "Sair do Isolamento" : "Isolar Peça"}</span>
          </button>
          <button
            type="button"
            disabled={!modelo}
            onClick={showAllPecas}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xs bg-brand-off-white text-brand-off-black text-xs font-medium hover:bg-brand-linho disabled:opacity-40 transition-colors"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mostrar Todas</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export default Viewport3D;
