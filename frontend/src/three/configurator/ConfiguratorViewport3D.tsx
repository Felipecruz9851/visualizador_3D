import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import {
  Environment,
  Lightformer,
  OrbitControls,
  OrthographicCamera,
  PerspectiveCamera,
} from "@react-three/drei";
import {
  AlertTriangle,
  Box,
  Compass,
  Eye,
  Gauge,
  Grid3X3,
  Layers,
  Magnet,
  Maximize2,
  PenTool,
  Redo2,
  SlidersHorizontal,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import * as THREE from "three";
import type { ModeloResponse } from "../../api/types";
import { formatDimension } from "../boundsCalculator";
import {
  buildSnapEntities,
  useConfiguratorStore,
  type ConfiguratorViewMode,
} from "../../store/useConfiguratorStore";
import { projectClientPointToFloor } from "./dragPlane";
import { transformPolygonToWorld } from "./polygon2d";
import { ProductInstanceNode } from "./ProductInstanceNode";
import { RoomEnvironmentMesh } from "./RoomEnvironmentMesh";
import { PerfProbe, isPerfProbeEnabled } from "../perfProbe";
import { setInstanceObjectTransform } from "./instanceRegistry";
import {
  canvasPerfProps,
  usePerformanceSettings,
} from "../../store/usePerformanceSettings";
import { computeSnapTransform, type SnapResult } from "./snapEngine";
import { SnapGuidesOverlay3D } from "./SnapGuidesOverlay3D";
import {
  TopViewWallDrawOverlay,
  type TopViewCameraProjection,
} from "../../components/configurator/TopViewWallDrawOverlay";

export interface ConfiguratorViewport3DProps {
  modelosById: ReadonlyMap<string, ModeloResponse>;
}

type OrbitControlsHandle = ComponentRef<typeof OrbitControls>;

class ViewportCanvasBoundary extends Component<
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
        <div className="flex-1 flex items-center justify-center p-6 bg-studio text-xs text-error-text">
          Falha ao renderizar o ambiente 3D. Tente recarregar ou resetar a câmera.
        </div>
      );
    }
    return this.props.children;
  }
}

function ConfiguratorCameraRig({
  viewMode,
  wallDrawMode,
  isInteracting,
  cameraResetNonce,
  compositionCenter,
  compositionSpan,
  controlsRef,
  zoomActionRef,
  onControlsChange,
}: {
  viewMode: ConfiguratorViewMode;
  wallDrawMode: boolean;
  isInteracting: boolean;
  cameraResetNonce: number;
  compositionCenter: { x: number; z: number };
  compositionSpan: number;
  controlsRef: React.MutableRefObject<OrbitControlsHandle | null>;
  zoomActionRef: React.MutableRefObject<((factor: number) => void) | null>;
  onControlsChange?: () => void;
}) {
  const { camera, size } = useThree();
  const lastStateKeyRef = useRef<string>("");

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    const isOrtho =
      (camera as THREE.OrthographicCamera).isOrthographicCamera === true;
    if (viewMode === "top" && !isOrtho) return;
    if (viewMode === "perspective" && isOrtho) return;

    const key = `${viewMode}:${cameraResetNonce}`;
    if (lastStateKeyRef.current === key) {
      return;
    }
    lastStateKeyRef.current = key;

    const span = Math.max(compositionSpan, 3.5);
    camera.up.set(0, 1, 0);

    if (viewMode === "top") {
      const ortho = camera as THREE.OrthographicCamera;
      const minViewport = Math.max(200, Math.min(size.width, size.height));
      const fitZoom = THREE.MathUtils.clamp(
        (minViewport * 0.72) / span,
        15,
        500,
      );
      ortho.near = 0.01;
      ortho.far = 200;
      ortho.zoom = fitZoom;
      ortho.position.set(compositionCenter.x, 40, compositionCenter.z + 0.001);
      ortho.updateProjectionMatrix();
      controls.target.set(compositionCenter.x, 0, compositionCenter.z);
      controls.update();
    } else {
      const persp = camera as THREE.PerspectiveCamera;
      persp.near = 0.02;
      persp.far = Math.max(150, span * 40);
      persp.position.set(
        compositionCenter.x + span * 0.95,
        span * 0.72,
        compositionCenter.z + span * 0.95,
      );
      persp.updateProjectionMatrix();
      controls.target.set(compositionCenter.x, 0.35, compositionCenter.z);
      controls.update();
    }
  }, [
    camera,
    size.width,
    size.height,
    viewMode,
    cameraResetNonce,
    compositionCenter.x,
    compositionCenter.z,
    compositionSpan,
  ]);

  useEffect(() => {
    zoomActionRef.current = (factor: number) => {
      const controls = controlsRef.current;
      if (!controls) return;
      if ((camera as THREE.OrthographicCamera).isOrthographicCamera === true) {
        const ortho = camera as THREE.OrthographicCamera;
        ortho.zoom = THREE.MathUtils.clamp(ortho.zoom / factor, 15, 500);
        ortho.updateProjectionMatrix();
        controls.update();
        return;
      }
      const offset = camera.position.clone().sub(controls.target);
      const nextLen = Math.min(80, Math.max(1.0, offset.length() * factor));
      offset.setLength(nextLen);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    return () => {
      zoomActionRef.current = null;
    };
  }, [camera, zoomActionRef]);

  return (
    <OrbitControls
      key={viewMode}
      ref={controlsRef}
      makeDefault
      enabled={!isInteracting}
      enableRotate={viewMode === "perspective"}
      screenSpacePanning={viewMode === "top"}
      enableDamping
      dampingFactor={0.08}
      minDistance={1.0}
      maxDistance={80}
      minZoom={15}
      maxZoom={500}
      minPolarAngle={viewMode === "top" ? 0 : 0.05}
      maxPolarAngle={viewMode === "top" ? Math.PI : Math.PI / 2 - 0.03}
      onChange={onControlsChange}
      mouseButtons={
        viewMode === "top"
          ? wallDrawMode
            ? {
                LEFT: -1 as unknown as THREE.MOUSE,
                MIDDLE: THREE.MOUSE.PAN,
                RIGHT: THREE.MOUSE.PAN,
              }
            : {
                LEFT: THREE.MOUSE.PAN,
                MIDDLE: THREE.MOUSE.DOLLY,
                RIGHT: THREE.MOUSE.PAN,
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

type ActiveConfiguratorInteraction =
  | {
      mode: "drag";
      instanceId: string;
      offsetX: number;
      offsetZ: number;
      baseRotYRad: number;
      hasMoved: boolean;
      hasPushedUndo: boolean;
    }
  | {
      mode: "rotate";
      instanceId: string;
      centerX: number;
      centerZ: number;
      startPointerAngle: number;
      startRotYDeg: number;
      hasMoved: boolean;
      hasPushedUndo: boolean;
    };

function InvalidateBridge({
  invalidateRef,
}: {
  invalidateRef: React.MutableRefObject<(() => void) | null>;
}) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidateRef.current = invalidate;
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef]);
  return null;
}

function CameraProjectionBridge({
  viewMode,
  cameraResetNonce,
  projectionRef,
  syncTriggerRef,
  onSync,
}: {
  viewMode: ConfiguratorViewMode;
  cameraResetNonce: number;
  projectionRef: React.MutableRefObject<TopViewCameraProjection | null>;
  syncTriggerRef: React.MutableRefObject<(() => void) | null>;
  onSync: () => void;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const raycasterRef = useRef(new THREE.Raycaster());

  const syncProjection = useCallback(() => {
    const w = size.width;
    const h = size.height;
    if (w <= 0 || h <= 0) {
      projectionRef.current = null;
      return;
    }

    const projectVec = (x: number, z: number) => {
      const v = new THREE.Vector3(x, 0, z).project(camera);
      return {
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
      };
    };

    const p0 = projectVec(0, 0);
    const px = projectVec(1, 0);
    const pixelsPerMeter = Math.max(10, Math.hypot(px.x - p0.x, px.y - p0.y));

    projectionRef.current = {
      width: w,
      height: h,
      pixelsPerMeter,
      project: (pt) => projectVec(pt.x, pt.z),
      unproject: (clientX, clientY) => {
        const dom = gl?.domElement;
        if (!dom) return null;
        const hit = projectClientPointToFloor(
          clientX,
          clientY,
          dom.getBoundingClientRect(),
          camera,
          raycasterRef.current,
        );
        return hit ? { x: hit.x, z: hit.z } : null;
      },
    };
    onSync();
  }, [camera, size.width, size.height, gl, projectionRef, onSync]);

  useEffect(() => {
    syncTriggerRef.current = syncProjection;
    syncProjection();
    return () => {
      syncTriggerRef.current = null;
    };
  }, [syncProjection, syncTriggerRef, viewMode, cameraResetNonce]);

  return null;
}

type LiveDragState =
  | {
      kind: "drag";
      instanceId: string;
      patch: { posX: number; posZ: number; rotYDeg: number };
      snapResult: SnapResult;
    }
  | { kind: "rotate"; instanceId: string; rotYDeg: number };

function ConfiguratorPointerDragController({
  activeInteractionRef,
  onProcessPointerOnFloor,
  cancelPendingFrameRef,
}: {
  activeInteractionRef: React.MutableRefObject<ActiveConfiguratorInteraction | null>;
  onProcessPointerOnFloor: (
    floorPoint: THREE.Vector3,
    altKey: boolean,
  ) => void;
  cancelPendingFrameRef: React.MutableRefObject<(() => void) | null>;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const raycasterRef = useRef(new THREE.Raycaster());
  const rafIdRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{
    clientX: number;
    clientY: number;
    altKey: boolean;
  } | null>(null);

  const cancelPending = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingPointerRef.current = null;
  }, []);

  useEffect(() => {
    cancelPendingFrameRef.current = cancelPending;
    return () => {
      cancelPending();
      cancelPendingFrameRef.current = null;
    };
  }, [cancelPending, cancelPendingFrameRef]);

  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      if (!activeInteractionRef.current) return;
      pendingPointerRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        altKey: e.altKey,
      };
      if (rafIdRef.current !== null) return;

      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = null;
        const pending = pendingPointerRef.current;
        pendingPointerRef.current = null;
        if (!pending || !activeInteractionRef.current) return;
        const domElement = gl?.domElement;
        if (!domElement) return;
        const floorPoint = projectClientPointToFloor(
          pending.clientX,
          pending.clientY,
          domElement.getBoundingClientRect(),
          camera,
          raycasterRef.current,
        );
        if (floorPoint) {
          onProcessPointerOnFloor(floorPoint, pending.altKey);
        }
      });
    };

    window.addEventListener("pointermove", onWindowPointerMove);
    return () => {
      window.removeEventListener("pointermove", onWindowPointerMove);
      cancelPending();
    };
  }, [activeInteractionRef, camera, gl, onProcessPointerOnFloor, cancelPending]);

  return null;
}

export function ConfiguratorViewport3D({
  modelosById,
}: ConfiguratorViewport3DProps) {
  const [snapPopoverOpen, setSnapPopoverOpen] = useState(false);
  const [projectionVersion, setProjectionVersion] = useState(0);
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const projectionRef = useRef<TopViewCameraProjection | null>(null);
  const syncProjectionTriggerRef = useRef<(() => void) | null>(null);
  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  const zoomActionRef = useRef<((factor: number) => void) | null>(null);
  const cancelPendingFrameRef = useRef<(() => void) | null>(null);
  const suppressFloorClickRef = useRef(false);
  const invalidateRef = useRef<(() => void) | null>(null);
  const liveDragRef = useRef<LiveDragState | null>(null);
  const lastRotateCommitRef = useRef(0);
  const performanceMode = usePerformanceSettings((s) => s.performanceMode);
  const togglePerformanceMode = usePerformanceSettings(
    (s) => s.togglePerformanceMode,
  );
  const perf = canvasPerfProps(performanceMode);

  const instances = useConfiguratorStore((s) => s.instances);
  const selectedInstanceId = useConfiguratorStore((s) => s.selectedInstanceId);
  const hoveredInstanceId = useConfiguratorStore((s) => s.hoveredInstanceId);
  const modelMetricsById = useConfiguratorStore((s) => s.modelMetricsById);
  const salaConfig = useConfiguratorStore((s) => s.salaConfig);
  const snapConfig = useConfiguratorStore((s) => s.snapConfig);
  const viewMode = useConfiguratorStore((s) => s.viewMode);
  const wallDrawMode = useConfiguratorStore((s) => s.wallDrawMode);
  const showBoundingBoxes = useConfiguratorStore((s) => s.showBoundingBoxes);
  const showSnapGuides = useConfiguratorStore((s) => s.showSnapGuides);
  const showGrid = useConfiguratorStore((s) => s.showGrid);
  const showFloorShadow = useConfiguratorStore((s) => s.showFloorShadow);
  const shadowsOn = showFloorShadow && !performanceMode;
  const displayUnit = useConfiguratorStore((s) => s.displayUnit);
  const activeSnapResult = useConfiguratorStore((s) => s.activeSnapResult);
  const collidingIds = useConfiguratorStore((s) => s.collidingIds);
  const isDraggingInstance = useConfiguratorStore((s) => s.isDraggingInstance);
  const cameraResetNonce = useConfiguratorStore((s) => s.cameraResetNonce);
  const canUndo = useConfiguratorStore((s) => s.past.length > 0);
  const canRedo = useConfiguratorStore((s) => s.future.length > 0);

  const selectInstance = useConfiguratorStore((s) => s.selectInstance);
  const updateInstanceTransform = useConfiguratorStore(
    (s) => s.updateInstanceTransform,
  );
  const applyDragTransform = useConfiguratorStore((s) => s.applyDragTransform);
  const setDragFeedback = useConfiguratorStore((s) => s.setDragFeedback);
  const pushUndoCheckpoint = useConfiguratorStore((s) => s.pushUndoCheckpoint);
  const setDraggingState = useConfiguratorStore((s) => s.setDraggingState);
  const recomputeCollisions = useConfiguratorStore((s) => s.recomputeCollisions);
  const removeInstance = useConfiguratorStore((s) => s.removeInstance);
  const undo = useConfiguratorStore((s) => s.undo);
  const redo = useConfiguratorStore((s) => s.redo);
  const updateSnapConfig = useConfiguratorStore((s) => s.updateSnapConfig);
  const setViewMode = useConfiguratorStore((s) => s.setViewMode);
  const enterWallDrawMode = useConfiguratorStore((s) => s.enterWallDrawMode);
  const exitWallDrawMode = useConfiguratorStore((s) => s.exitWallDrawMode);
  const toggleBoundingBoxes = useConfiguratorStore((s) => s.toggleBoundingBoxes);
  const toggleSnapGuides = useConfiguratorStore((s) => s.toggleSnapGuides);
  const toggleGrid = useConfiguratorStore((s) => s.toggleGrid);
  const toggleFloorShadow = useConfiguratorStore((s) => s.toggleFloorShadow);
  const triggerCameraReset = useConfiguratorStore((s) => s.triggerCameraReset);

  const activeInteractionRef = useRef<ActiveConfiguratorInteraction | null>(null);

  const altPressedRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        altPressedRef.current = true;
      }
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }

      if (useConfiguratorStore.getState().wallDrawMode) return;
      if (!selectedInstanceId) return;
      const selected = instances.find((i) => i.id === selectedInstanceId);
      if (!selected) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeInstance(selectedInstanceId);
        return;
      }

      if (!selected.travado) {
        const step = snapConfig.passo_rotacao_graus || 15;
        if (e.key.toLowerCase() === "r" || e.key.toLowerCase() === "e") {
          e.preventDefault();
          const delta = e.shiftKey ? -step : step;
          updateInstanceTransform(
            selected.id,
            { rotYDeg: selected.rotYDeg + delta },
            { recordHistory: true },
          );
          recomputeCollisions(modelosById);
        } else if (e.key.toLowerCase() === "q") {
          e.preventDefault();
          updateInstanceTransform(
            selected.id,
            { rotYDeg: selected.rotYDeg - step },
            { recordHistory: true },
          );
          recomputeCollisions(modelosById);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        altPressedRef.current = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    selectedInstanceId,
    instances,
    snapConfig.passo_rotacao_graus,
    modelosById,
    removeInstance,
    updateInstanceTransform,
    recomputeCollisions,
    undo,
    redo,
  ]);

  const handleStartDrag = useCallback(
    (instanceId: string, hitWorldPoint: THREE.Vector3) => {
      if (useConfiguratorStore.getState().wallDrawMode) return;
      selectInstance(instanceId);
      const inst = useConfiguratorStore
        .getState()
        .instances.find((i) => i.id === instanceId);
      if (!inst || inst.travado) return;

      if (controlsRef.current) {
        controlsRef.current.enabled = false;
      }
      if (typeof document !== "undefined") {
        document.body.style.cursor = "grabbing";
      }
      activeInteractionRef.current = {
        mode: "drag",
        instanceId,
        offsetX: inst.posX - hitWorldPoint.x,
        offsetZ: inst.posZ - hitWorldPoint.z,
        baseRotYRad: (inst.rotYDeg * Math.PI) / 180,
        hasMoved: false,
        hasPushedUndo: false,
      };
      setDraggingState(true, null);
    },
    [selectInstance, setDraggingState],
  );

  const handleStartRotateGizmo = useCallback(
    (instanceId: string, hitWorldPoint: THREE.Vector3) => {
      if (useConfiguratorStore.getState().wallDrawMode) return;
      const inst = useConfiguratorStore
        .getState()
        .instances.find((i) => i.id === instanceId);
      if (!inst || inst.travado) return;

      if (controlsRef.current) {
        controlsRef.current.enabled = false;
      }
      if (typeof document !== "undefined") {
        document.body.style.cursor = "ew-resize";
      }
      const pointerAngle = Math.atan2(
        hitWorldPoint.z - inst.posZ,
        hitWorldPoint.x - inst.posX,
      );
      activeInteractionRef.current = {
        mode: "rotate",
        instanceId,
        centerX: inst.posX,
        centerZ: inst.posZ,
        startPointerAngle: pointerAngle,
        startRotYDeg: inst.rotYDeg,
        hasMoved: false,
        hasPushedUndo: false,
      };
      setDraggingState(true, null);
    },
    [setDraggingState],
  );

  const processPointerOnFloor = useCallback(
    (floorPoint: THREE.Vector3, altKey: boolean) => {
      const active = activeInteractionRef.current;
      if (!active) return;

      if (!active.hasPushedUndo) {
        pushUndoCheckpoint();
        active.hasPushedUndo = true;
        active.hasMoved = true;
      }

      const state = useConfiguratorStore.getState();

      if (active.mode === "rotate") {
        const currAngle = Math.atan2(
          floorPoint.z - active.centerZ,
          floorPoint.x - active.centerX,
        );
        // Three.js +Y rotation rotates (+X -> -Z), so clockwise screen angle maps with negative delta
        const deltaDeg = -((currAngle - active.startPointerAngle) * 180) / Math.PI;
        let nextDeg = active.startRotYDeg + deltaDeg;
        if (!altPressedRef.current && !altKey) {
          const step = state.snapConfig.passo_rotacao_graus || 15;
          nextDeg = Math.round(nextDeg / step) * step;
        }
        // Rotacao ao vivo via ref; o store so recebe commit throttled (colisao) e o valor final.
        liveDragRef.current = {
          kind: "rotate",
          instanceId: active.instanceId,
          rotYDeg: nextDeg,
        };
        setInstanceObjectTransform(active.instanceId, {
          rotYRad: (nextDeg * Math.PI) / 180,
        });
        invalidateRef.current?.();
        const now = performance.now();
        if (now - lastRotateCommitRef.current >= 120) {
          lastRotateCommitRef.current = now;
          updateInstanceTransform(active.instanceId, { rotYDeg: nextDeg });
          recomputeCollisions(modelosById);
        }
        return;
      }

      const candidatePosX = floorPoint.x + active.offsetX;
      const candidatePosZ = floorPoint.z + active.offsetZ;
      const entities = buildSnapEntities(
        state.instances,
        modelosById,
        state.modelMetricsById,
      );
      const moving = entities.find((e) => e.id === active.instanceId);
      if (!moving) return;

      const others = entities.filter((e) => e.id !== active.instanceId);
      const snapRes = computeSnapTransform({
        moving,
        candidatePosX,
        candidatePosZ,
        candidateRotYRad: active.baseRotYRad,
        others,
        walls: state.salaConfig.paredes,
        salaModo: state.salaConfig.modo,
        mostrarParedes: state.salaConfig.mostrar_paredes,
        snapConfig: state.snapConfig,
        bypassSnap: altPressedRef.current || altKey,
      });

      const snappedDeg = (snapRes.rotYRad * 180) / Math.PI;
      const patch = {
        posX: Number(snapRes.posX.toFixed(4)),
        posZ: Number(snapRes.posZ.toFixed(4)),
        rotYDeg: Number(snappedDeg.toFixed(2)),
      };
      // Drag por ref: nada de `set` em `instances` ate o pointerup.
      liveDragRef.current = {
        kind: "drag",
        instanceId: active.instanceId,
        patch,
        snapResult: snapRes,
      };
      setInstanceObjectTransform(active.instanceId, {
        posX: patch.posX,
        posZ: patch.posZ,
        rotYRad: snapRes.rotYRad,
      });
      setDragFeedback(snapRes);
      invalidateRef.current?.();
    },
    [
      modelosById,
      pushUndoCheckpoint,
      updateInstanceTransform,
      setDragFeedback,
      recomputeCollisions,
    ],
  );

  const finishInteraction = useCallback(() => {
    const active = activeInteractionRef.current;
    if (!active) return;
    activeInteractionRef.current = null;
    cancelPendingFrameRef.current?.();
    // Persiste no Zustand apenas ao finalizar a acao (pointerup).
    const live = liveDragRef.current;
    liveDragRef.current = null;
    if (live) {
      if (live.kind === "drag") {
        applyDragTransform(live.instanceId, live.patch, live.snapResult);
      } else {
        updateInstanceTransform(live.instanceId, { rotYDeg: live.rotYDeg });
      }
    }
    if (controlsRef.current) {
      controlsRef.current.enabled = true;
    }
    if (typeof document !== "undefined") {
      document.body.style.cursor = "auto";
    }
    if (active.hasMoved) {
      suppressFloorClickRef.current = true;
      window.setTimeout(() => {
        suppressFloorClickRef.current = false;
      }, 0);
    }
    setDraggingState(false, null);
    recomputeCollisions(modelosById);
  }, [
    setDraggingState,
    recomputeCollisions,
    modelosById,
    applyDragTransform,
    updateInstanceTransform,
  ]);

  useEffect(() => {
    const onWindowEnd = () => finishInteraction();
    window.addEventListener("pointerup", onWindowEnd);
    window.addEventListener("pointercancel", onWindowEnd);
    window.addEventListener("blur", onWindowEnd);
    return () => {
      window.removeEventListener("pointerup", onWindowEnd);
      window.removeEventListener("pointercancel", onWindowEnd);
      window.removeEventListener("blur", onWindowEnd);
    };
  }, [finishInteraction]);

  // Overall composition bounds (in meters -> formatted in displayUnit)
  const compositionMetrics = useMemo(() => {
    let wallMinX = Infinity;
    let wallMaxX = -Infinity;
    let wallMinZ = Infinity;
    let wallMaxZ = -Infinity;
    const hasWalls = salaConfig.mostrar_paredes && salaConfig.paredes.length > 0;
    if (hasWalls) {
      for (const w of salaConfig.paredes) {
        wallMinX = Math.min(wallMinX, w.x1, w.x2);
        wallMaxX = Math.max(wallMaxX, w.x1, w.x2);
        wallMinZ = Math.min(wallMinZ, w.z1, w.z2);
        wallMaxZ = Math.max(wallMaxZ, w.z1, w.z2);
      }
    }

    if (instances.length === 0) {
      const wallSpan = hasWalls
        ? Math.max(wallMaxX - wallMinX, wallMaxZ - wallMinZ)
        : 0;
      const wallCx = hasWalls ? (wallMinX + wallMaxX) * 0.5 : 0;
      const wallCz = hasWalls ? (wallMinZ + wallMaxZ) * 0.5 : 0;
      return {
        widthM: 0,
        heightM: 0,
        depthM: 0,
        centerX: wallCx,
        centerZ: wallCz,
        span: Math.max(salaConfig.largura_m, salaConfig.profundidade_m, wallSpan, 5),
      };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let maxY = 0;

    const entities = buildSnapEntities(instances, modelosById, modelMetricsById);
    for (const ent of entities) {
      const worldPts = transformPolygonToWorld(
        ent.localPolygon,
        ent.posX,
        ent.posZ,
        ent.rotYRad,
      );
      for (const p of worldPts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      const inst = instances.find((i) => i.id === ent.id);
      const h = inst ? modelMetricsById[inst.modeloId]?.heightM ?? 0.8 : 0.8;
      if (h > maxY) maxY = h;
    }

    const widthM = Math.max(0, maxX - minX);
    const depthM = Math.max(0, maxZ - minZ);
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const wallSpan = hasWalls
      ? Math.max(wallMaxX - wallMinX, wallMaxZ - wallMinZ)
      : 0;
    return {
      widthM,
      heightM: maxY,
      depthM,
      centerX,
      centerZ,
      span: Math.max(
        widthM,
        depthM,
        wallSpan,
        salaConfig.mostrar_paredes ? salaConfig.largura_m : 0,
        salaConfig.mostrar_paredes ? salaConfig.profundidade_m : 0,
        4.5,
      ),
    };
  }, [
    instances,
    modelosById,
    modelMetricsById,
    salaConfig.largura_m,
    salaConfig.profundidade_m,
    salaConfig.mostrar_paredes,
    salaConfig.paredes,
  ]);

  const snappedPlaneHeight = useMemo(() => {
    if (!selectedInstanceId) return 0.9;
    const selected = instances.find((i) => i.id === selectedInstanceId);
    if (!selected) return 0.9;
    return modelMetricsById[selected.modeloId]?.heightM ?? 0.9;
  }, [selectedInstanceId, instances, modelMetricsById]);

  const collidingSet = useMemo(() => new Set(collidingIds), [collidingIds]);

  return (
    <section
      aria-label="Palco 3D do Configurador"
      className="relative flex flex-col min-h-[55dvh] lg:min-h-0 h-full bg-studio overflow-clip"
    >
      {/* Top Floating Pill + Helper Toggles */}
      <div className="pointer-events-none absolute top-4 inset-x-4 z-10 flex flex-wrap items-start justify-between gap-2">
        <div
          data-testid="configurator-bounds-pill"
          className="pointer-events-auto flex flex-wrap items-center gap-3 px-4 py-2 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]"
        >
          {instances.length > 0 ? (
            <>
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted">
                Composição (L × A × P):
              </span>
              <span className="font-mono text-[13px] text-ink-primary tabular-nums">
                {formatDimension(compositionMetrics.widthM * 1000, displayUnit)} ×{" "}
                {formatDimension(compositionMetrics.heightM * 1000, displayUnit)} ×{" "}
                {formatDimension(compositionMetrics.depthM * 1000, displayUnit)}{" "}
                {displayUnit}
              </span>
              <span className="text-xs text-ink-subtle border-l border-outline-subtle pl-3 tabular-nums">
                {instances.length} {instances.length === 1 ? "item" : "itens"}
              </span>
            </>
          ) : (
            <span className="text-xs font-medium text-ink-muted">
              Adicione produtos do catálogo à esquerda para iniciar a montagem
            </span>
          )}

          {activeSnapResult?.snapped && (
            <span
              data-testid="snap-active-badge"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs bg-brand-secondary-medium text-white font-mono text-[11px] font-medium"
            >
              <Magnet className="w-3 h-3" aria-hidden="true" />
              <span>
                Snap · Plano {(activeSnapResult.planeAngleDeg ?? 0).toFixed(1)}°
                {activeSnapResult.rotationAdjusted ? " · Rotação ajustada" : ""}
              </span>
            </span>
          )}

          {collidingIds.length > 0 && (
            <span
              data-testid="collision-warning-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-error-container border border-error-border text-error-text font-mono text-[11px] font-medium"
            >
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              <span>Sobreposição detectada</span>
            </span>
          )}
        </div>

        {/* Right Top Controls + Snap Settings Popover */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 p-1 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
            <div className="inline-flex rounded-xs border border-outline-base bg-surface-subtle p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setViewMode("perspective")}
                aria-pressed={viewMode === "perspective"}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-xs text-xs font-medium transition-colors ${
                  viewMode === "perspective"
                    ? "bg-brand-off-black text-brand-off-white"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>3D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("top")}
                aria-pressed={viewMode === "top"}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-xs text-xs font-medium transition-colors ${
                  viewMode === "top"
                    ? "bg-brand-off-black text-brand-off-white"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Topo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => (wallDrawMode ? exitWallDrawMode() : enterWallDrawMode())}
              aria-pressed={wallDrawMode}
              title="Desenhar paredes em linhas na vista superior"
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                wallDrawMode
                  ? "bg-brand-secondary-medium text-white border border-brand-secondary-medium"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Desenhar Paredes</span>
            </button>

            <button
              type="button"
              onClick={toggleBoundingBoxes}
              aria-pressed={showBoundingBoxes}
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                showBoundingBoxes
                  ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Box className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Caixas</span>
            </button>
            <button
              type="button"
              onClick={toggleGrid}
              aria-pressed={showGrid}
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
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
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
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
              onClick={togglePerformanceMode}
              aria-pressed={performanceMode}
              title="Modo desempenho: DPR 1, sem sombras/MSAA e meshes mescladas por subconjunto"
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                performanceMode
                  ? "bg-brand-off-white text-brand-off-black border border-brand-off-black"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Desempenho</span>
            </button>
            <button
              type="button"
              onClick={() => updateSnapConfig({ habilitado: !snapConfig.habilitado })}
              aria-pressed={snapConfig.habilitado}
              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                snapConfig.habilitado
                  ? "bg-brand-secondary-medium text-white border border-brand-secondary-medium"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Magnet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Snap</span>
            </button>
            <button
              type="button"
              aria-expanded={snapPopoverOpen}
              aria-label="Configurações de Snap"
              onClick={() => setSnapPopoverOpen((p) => !p)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-xs text-ink-muted hover:text-ink-primary"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {snapPopoverOpen && (
            <div
              data-testid="snap-settings-popover"
              className="pointer-events-auto w-72 rounded border border-outline-subtle bg-surface-card p-3.5 shadow-[0_4px_16px_rgba(0,0,0,0.12)] space-y-3 text-xs"
            >
              <div className="flex items-center justify-between border-b border-outline-subtle pb-2">
                <span className="font-semibold text-ink-primary">
                  Preferências de Snap
                </span>
                <button
                  type="button"
                  onClick={() => setSnapPopoverOpen(false)}
                  className="text-ink-subtle hover:text-ink-primary"
                >
                  Fechar
                </button>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Raio de atração</span>
                  <span className="font-mono text-ink-primary">
                    {Math.round(snapConfig.distancia_m * 100)} cm
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={80}
                  step={5}
                  value={Math.round(snapConfig.distancia_m * 100)}
                  onChange={(e) =>
                    updateSnapConfig({ distancia_m: Number(e.target.value) / 100 })
                  }
                  className="w-full accent-brand-secondary-medium"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-ink-primary">
                  Ajustar rotação em planos inclinados
                </span>
                <input
                  type="checkbox"
                  checked={snapConfig.auto_alinhar_rotacao}
                  onChange={(e) =>
                    updateSnapConfig({ auto_alinhar_rotacao: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-ink-primary">
                  Evitar sobreposição (colisão)
                </span>
                <input
                  type="checkbox"
                  checked={snapConfig.evitar_colisao}
                  onChange={(e) =>
                    updateSnapConfig({ evitar_colisao: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-ink-primary">Exibir guias visuais 3D</span>
                <input
                  type="checkbox"
                  checked={showSnapGuides}
                  onChange={toggleSnapGuides}
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Passo de rotação (°)</span>
                <select
                  value={snapConfig.passo_rotacao_graus}
                  onChange={(e) =>
                    updateSnapConfig({ passo_rotacao_graus: Number(e.target.value) })
                  }
                  className="h-7 px-2 rounded-xs border border-outline-base bg-surface-card font-mono"
                >
                  <option value={5}>5°</option>
                  <option value={15}>15°</option>
                  <option value={30}>30°</option>
                  <option value={45}>45°</option>
                </select>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* 3D Canvas */}
      <div ref={canvasWrapperRef} className="relative flex-1 min-h-0 w-full h-full">
        <ViewportCanvasBoundary resetKey="configurator-canvas">
          <Canvas
            key={performanceMode ? "canvas-perf" : "canvas-full"}
            frameloop={perf.frameloop}
            dpr={perf.dpr}
            gl={perf.gl}
            shadows={shadowsOn}
          >
            <InvalidateBridge invalidateRef={invalidateRef} />
            <CameraProjectionBridge
              viewMode={viewMode}
              cameraResetNonce={cameraResetNonce}
              projectionRef={projectionRef}
              syncTriggerRef={syncProjectionTriggerRef}
              onSync={() => setProjectionVersion((v) => v + 1)}
            />
            {viewMode === "top" ? (
              <OrthographicCamera
                makeDefault
                near={0.01}
                far={200}
                position={[0, 40, 0.001]}
              />
            ) : (
              <PerspectiveCamera
                makeDefault
                fov={38}
                near={0.02}
                far={200}
                position={[4.2, 3.2, 4.2]}
              />
            )}
            {isPerfProbeEnabled() && <PerfProbe />}
            <color attach="background" args={["#F6F3EC"]} />
            <hemisphereLight args={["#FFFDF9", "#D6CFC2", 0.65]} />
            <directionalLight
              position={[6, 10, 7]}
              intensity={1.1}
              castShadow={shadowsOn}
              shadow-mapSize={[perf.shadowMapSize, perf.shadowMapSize]}
              shadow-bias={-0.0004}
              shadow-camera-near={0.2}
              shadow-camera-far={40}
              shadow-camera-left={-10}
              shadow-camera-right={10}
              shadow-camera-top={10}
              shadow-camera-bottom={-10}
            />
            <directionalLight position={[-5, 5, -6]} intensity={0.45} />

            <Environment resolution={256} frames={1}>
              <Lightformer
                form="rect"
                intensity={1.6}
                color="#FFFDF9"
                scale={[12, 12, 1]}
                position={[0, 7, 4]}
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
            </Environment>

            {/* Invisible floor plane catching click to deselect */}
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, 0, 0]}
              onClick={(e) => {
                if (useConfiguratorStore.getState().wallDrawMode) return;
                if (suppressFloorClickRef.current) {
                  suppressFloorClickRef.current = false;
                  return;
                }
                if (!isDraggingInstance) {
                  e.stopPropagation();
                  selectInstance(null);
                }
              }}
              userData={{ isHelper: true }}
            >
              <planeGeometry args={[160, 160]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>

            {showGrid && (
              <gridHelper
                args={[24, 48, "#D6D3D1", "#E7E5E4"]}
                position={[0, -0.002, 0]}
                raycast={() => null}
                userData={{ isHelper: true }}
              />
            )}

            {shadowsOn && (
              <mesh
                rotation={[-Math.PI / 2, 0, 0]}
                position={[0, -0.004, 0]}
                receiveShadow
                raycast={() => null}
                userData={{ isHelper: true }}
              >
                <planeGeometry args={[28, 28]} />
                <shadowMaterial transparent opacity={0.09} />
              </mesh>
            )}

            <RoomEnvironmentMesh
              paredes={salaConfig.paredes}
              mostrarParedes={salaConfig.mostrar_paredes}
              snappedWallId={
                activeSnapResult?.snapped &&
                activeSnapResult.targetType === "wall"
                  ? activeSnapResult.targetId
                  : null
              }
            />

            <Suspense fallback={null}>
              {instances.map((inst) => {
                const modelo = modelosById.get(inst.modeloId);
                if (!modelo) return null;
                return (
                  <ProductInstanceNode
                    key={inst.id}
                    instance={inst}
                    modelo={modelo}
                    isSelected={selectedInstanceId === inst.id}
                    isHovered={hoveredInstanceId === inst.id}
                    isColliding={collidingSet.has(inst.id)}
                    isSnappedTarget={
                      Boolean(
                        activeSnapResult?.snapped &&
                          activeSnapResult.targetType === "instance" &&
                          activeSnapResult.targetId === inst.id,
                      ) ||
                      Boolean(
                        activeSnapResult?.snapped && selectedInstanceId === inst.id,
                      )
                    }
                    showBoundingBox={showBoundingBoxes}
                    onStartDrag={handleStartDrag}
                    onStartRotateGizmo={handleStartRotateGizmo}
                  />
                );
              })}
            </Suspense>

            <SnapGuidesOverlay3D
              snapResult={activeSnapResult}
              showSnapGuides={showSnapGuides}
              planeHeightM={snappedPlaneHeight}
            />

            <ConfiguratorPointerDragController
              activeInteractionRef={activeInteractionRef}
              onProcessPointerOnFloor={processPointerOnFloor}
              cancelPendingFrameRef={cancelPendingFrameRef}
            />

            <ConfiguratorCameraRig
              viewMode={viewMode}
              wallDrawMode={wallDrawMode}
              isInteracting={isDraggingInstance}
              cameraResetNonce={cameraResetNonce}
              compositionCenter={{
                x: compositionMetrics.centerX,
                z: compositionMetrics.centerZ,
              }}
              compositionSpan={compositionMetrics.span}
              controlsRef={controlsRef}
              zoomActionRef={zoomActionRef}
              onControlsChange={() => {
                syncProjectionTriggerRef.current?.();
              }}
            />
          </Canvas>
        </ViewportCanvasBoundary>

        {wallDrawMode && viewMode === "top" && (
          <TopViewWallDrawOverlay
            projectionRef={projectionRef}
            projectionVersion={projectionVersion}
            containerRef={canvasWrapperRef}
            modelosById={modelosById}
            onInvalidate3D={() => invalidateRef.current?.()}
          />
        )}
      </div>

      {/* Bottom Floating Camera + Undo/Redo + Shortcuts Hint */}
      <div className="pointer-events-none absolute bottom-4 inset-x-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 p-1 rounded bg-surface-card border border-outline-subtle shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]">
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(0.82)}
            aria-label="Aproximar zoom"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Zoom +</span>
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(1.22)}
            aria-label="Afastar zoom"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Zoom -</span>
          </button>
          <button
            type="button"
            onClick={triggerCameraReset}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Enquadrar</span>
          </button>

          <span className="h-5 w-px bg-outline-subtle mx-0.5" aria-hidden="true" />

          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            aria-label="Desfazer"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-35"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Desfazer</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            aria-label="Refazer"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-ink-primary disabled:opacity-35"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refazer</span>
          </button>
        </div>

        <div className="pointer-events-auto hidden md:flex items-center gap-2 px-3 py-1.5 rounded bg-surface-card/95 border border-outline-subtle text-[11px] text-ink-muted">
          {wallDrawMode ? (
            <>
              <span>Clique: ponto ·</span>
              <span className="font-mono text-ink-primary">0-9 + Enter</span>
              <span>medida ·</span>
              <span className="font-mono text-ink-primary">Dir./Esc</span>
              <span>encerrar trecho ·</span>
              <span className="font-mono text-ink-primary">Alt</span>
              <span>soltar snap</span>
            </>
          ) : (
            <>
              <span>Arraste no piso ·</span>
              <span className="font-mono text-ink-primary">R / Q / E</span>
              <span>girar ·</span>
              <span className="font-mono text-ink-primary">Alt</span>
              <span>soltar snap</span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
