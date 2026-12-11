import { create } from "zustand";
import type {
  AmbienteDetailResponse,
  ModeloResponse,
  ParedeSegmento,
  SalaConfig,
  SalaModo,
  SnapConfig,
  UnidadeMedida,
} from "../api/types";
import { rectFootprintFromSize, type Point2D } from "../three/configurator/polygon2d";
import {
  buildPresetWalls,
  DEFAULT_SALA_CONFIG,
  DEFAULT_SNAP_CONFIG,
} from "../three/configurator/roomPresets";
import {
  detectAllSceneCollisions,
  type SnapEntityInput,
  type SnapResult,
} from "../three/configurator/snapEngine";
import {
  clampWallCoord,
  DEFAULT_WALL_DRAW_SETTINGS,
  MAX_WALL_SEGMENTS,
  MIN_WALL_LENGTH_M,
  type WallDrawSettings,
} from "../three/configurator/wallDrawEngine";

export interface ConfiguratorInstance {
  id: string;
  modeloId: string;
  rotulo: string | null;
  posX: number;
  posY: number;
  posZ: number;
  rotYDeg: number;
  travado: boolean;
  ordemExibicao: number;
  materialOverrides: Record<string, string>;
}

export interface ModelFootprintMetrics {
  widthM: number;
  heightM: number;
  depthM: number;
}

interface ConfiguratorSnapshot {
  instances: ConfiguratorInstance[];
  salaConfig: SalaConfig;
  snapConfig: SnapConfig;
  selectedInstanceId: string | null;
}

export type ConfiguratorViewMode = "perspective" | "top";

const MAX_UNDO_HISTORY = 50;

function generateInstanceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneSalaConfig(sala: SalaConfig): SalaConfig {
  return {
    ...sala,
    paredes: sala.paredes.map((p) => ({ ...p })),
  };
}

function cloneSnapConfig(snap: SnapConfig): SnapConfig {
  return { ...snap };
}

function cloneInstances(instances: ConfiguratorInstance[]): ConfiguratorInstance[] {
  return instances.map((i) => ({
    ...i,
    materialOverrides: { ...i.materialOverrides },
  }));
}

export function resolveModelLocalFootprint(
  modelo: ModeloResponse | undefined,
  metrics: ModelFootprintMetrics | undefined,
): { vertices: Point2D[]; disabledEdges: number[]; heightM: number } {
  const heightM = Math.max(metrics?.heightM ?? 0.8, 0.05);
  if (modelo?.contorno_poligono && modelo.contorno_poligono.vertices.length >= 3) {
    return {
      vertices: modelo.contorno_poligono.vertices.map((v) => ({ x: v.x, z: v.z })),
      disabledEdges: [...(modelo.contorno_poligono.arestas_snap_desabilitadas ?? [])],
      heightM,
    };
  }
  return {
    vertices: rectFootprintFromSize(metrics?.widthM ?? 1.0, metrics?.depthM ?? 1.0),
    disabledEdges: [],
    heightM,
  };
}

export function buildSnapEntities(
  instances: ReadonlyArray<ConfiguratorInstance>,
  modelosById: ReadonlyMap<string, ModeloResponse>,
  modelMetricsById: Readonly<Record<string, ModelFootprintMetrics>>,
): SnapEntityInput[] {
  return instances.map((inst) => {
    const modelo = modelosById.get(inst.modeloId);
    const metrics = modelMetricsById[inst.modeloId];
    const fp = resolveModelLocalFootprint(modelo, metrics);
    return {
      id: inst.id,
      posX: inst.posX,
      posZ: inst.posZ,
      rotYRad: (inst.rotYDeg * Math.PI) / 180,
      localPolygon: fp.vertices,
      disabledEdges: fp.disabledEdges,
    };
  });
}

export interface ConfiguratorState {
  activeAmbienteId: string | null;
  ambienteNome: string;
  ambienteDescricao: string | null;
  instances: ConfiguratorInstance[];
  selectedInstanceId: string | null;
  hoveredInstanceId: string | null;
  modelMetricsById: Record<string, ModelFootprintMetrics>;
  salaConfig: SalaConfig;
  snapConfig: SnapConfig;
  viewMode: ConfiguratorViewMode;
  wallDrawMode: boolean;
  wallDrawSettings: WallDrawSettings;
  showBoundingBoxes: boolean;
  showSnapGuides: boolean;
  showGrid: boolean;
  showFloorShadow: boolean;
  displayUnit: UnidadeMedida;
  activeSnapResult: SnapResult | null;
  collidingIds: string[];
  isDraggingInstance: boolean;
  isDirty: boolean;
  cameraResetNonce: number;
  past: ConfiguratorSnapshot[];
  future: ConfiguratorSnapshot[];

  pushUndoCheckpoint: () => void;
  undo: () => void;
  redo: () => void;
  resetNewScene: () => void;
  loadFromAmbienteDetail: (detail: AmbienteDetailResponse) => void;
  setAmbienteMeta: (nome: string, descricao?: string | null) => void;
  markCleanSaved: (ambienteId: string, nome: string, descricao: string | null) => void;
  setModelMetrics: (modeloId: string, metrics: ModelFootprintMetrics) => void;

  addInstance: (
    modelo: ModeloResponse,
    modelosById: ReadonlyMap<string, ModeloResponse>,
  ) => ConfiguratorInstance;
  duplicateInstance: (instanceId: string) => void;
  removeInstance: (instanceId: string) => void;
  selectInstance: (instanceId: string | null) => void;
  hoverInstance: (instanceId: string | null) => void;
  updateInstanceTransform: (
    instanceId: string,
    patch: Partial<Pick<ConfiguratorInstance, "posX" | "posY" | "posZ" | "rotYDeg">>,
    options?: { recordHistory?: boolean },
  ) => void;
  applyDragTransform: (
    instanceId: string,
    patch: Partial<Pick<ConfiguratorInstance, "posX" | "posY" | "posZ" | "rotYDeg">>,
    snapResult: SnapResult | null,
  ) => void;
  updateInstanceMeta: (
    instanceId: string,
    patch: Partial<Pick<ConfiguratorInstance, "rotulo" | "travado">>,
  ) => void;
  setInstanceGroupMaterial: (
    instanceId: string,
    groupKey: string,
    acabamentoId: string | null,
  ) => void;
  resetInstanceMaterials: (instanceId: string) => void;
  recomputeCollisions: (modelosById: ReadonlyMap<string, ModeloResponse>) => void;

  setSalaModo: (modo: SalaModo) => void;
  setSalaDimensions: (
    larguraM: number,
    profundidadeM: number,
    alturaParedeM: number,
  ) => void;
  setMostrarParedes: (mostrar: boolean) => void;
  addCustomWall: (wall: ParedeSegmento) => void;
  updateCustomWall: (
    wallId: string,
    patch: Partial<
      Pick<
        ParedeSegmento,
        "x1" | "z1" | "x2" | "z2" | "altura_m" | "espessura_m" | "snap_habilitado"
      >
    >,
  ) => void;
  clearAllWalls: () => void;
  toggleWallSnap: (wallId: string) => void;
  removeCustomWall: (wallId: string) => void;
  enterWallDrawMode: (options?: { clearExisting?: boolean }) => void;
  exitWallDrawMode: () => void;
  updateWallDrawSettings: (patch: Partial<WallDrawSettings>) => void;

  updateSnapConfig: (patch: Partial<SnapConfig>) => void;
  setViewMode: (mode: ConfiguratorViewMode) => void;
  toggleBoundingBoxes: () => void;
  toggleSnapGuides: () => void;
  toggleGrid: () => void;
  toggleFloorShadow: () => void;
  setDisplayUnit: (unit: UnidadeMedida) => void;
  setDraggingState: (dragging: boolean, snapResult?: SnapResult | null) => void;
  setActiveSnapResult: (snapResult: SnapResult | null) => void;
  /** Atualiza guias/colisões durante o drag apenas quando a assinatura visual muda (sem tocar `instances`). */
  setDragFeedback: (snapResult: SnapResult | null) => void;
  triggerCameraReset: () => void;
}

/** Assinatura visual do snap (ignora posX/posZ/rotYRad, que mudam a cada movimento). */
export function dragFeedbackSignature(snap: SnapResult | null): string {
  if (!snap) return "none";
  const seg = snap.contactSegment
    ? snap.contactSegment
        .map((p) => `${p.x.toFixed(3)},${p.z.toFixed(3)}`)
        .join(";")
    : "-";
  return [
    snap.snapped,
    snap.rotationAdjusted,
    snap.targetType,
    snap.targetId,
    snap.movingEdgeIndex,
    snap.targetEdgeIndex,
    snap.lateralSnapType,
    snap.planeAngleDeg?.toFixed(1),
    seg,
  ].join("|");
}

function normalizeRotYDeg(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return mod === 360 ? 0 : mod;
}

function captureSnapshot(state: ConfiguratorState): ConfiguratorSnapshot {
  return {
    instances: cloneInstances(state.instances),
    salaConfig: cloneSalaConfig(state.salaConfig),
    snapConfig: cloneSnapConfig(state.snapConfig),
    selectedInstanceId: state.selectedInstanceId,
  };
}

export const useConfiguratorStore = create<ConfiguratorState>((set, get) => ({
  activeAmbienteId: null,
  ambienteNome: "Novo Ambiente 3D",
  ambienteDescricao: null,
  instances: [],
  selectedInstanceId: null,
  hoveredInstanceId: null,
  modelMetricsById: {},
  salaConfig: cloneSalaConfig(DEFAULT_SALA_CONFIG),
  snapConfig: cloneSnapConfig(DEFAULT_SNAP_CONFIG),
  viewMode: "perspective",
  wallDrawMode: false,
  wallDrawSettings: { ...DEFAULT_WALL_DRAW_SETTINGS },
  showBoundingBoxes: true,
  showSnapGuides: true,
  showGrid: true,
  showFloorShadow: true,
  displayUnit: "cm",
  activeSnapResult: null,
  collidingIds: [],
  isDraggingInstance: false,
  isDirty: false,
  cameraResetNonce: 0,
  past: [],
  future: [],

  pushUndoCheckpoint: () => {
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
      future: [],
    }));
  },

  undo: () => {
    set((state) => {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const current = captureSnapshot(state);
      return {
        instances: cloneInstances(previous.instances),
        salaConfig: cloneSalaConfig(previous.salaConfig),
        snapConfig: cloneSnapConfig(previous.snapConfig),
        selectedInstanceId: previous.selectedInstanceId,
        past: state.past.slice(0, -1),
        future: [current, ...state.future].slice(0, MAX_UNDO_HISTORY),
        activeSnapResult: null,
        isDirty: true,
      };
    });
  },

  redo: () => {
    set((state) => {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const current = captureSnapshot(state);
      return {
        instances: cloneInstances(next.instances),
        salaConfig: cloneSalaConfig(next.salaConfig),
        snapConfig: cloneSnapConfig(next.snapConfig),
        selectedInstanceId: next.selectedInstanceId,
        past: [...state.past, current].slice(-MAX_UNDO_HISTORY),
        future: state.future.slice(1),
        activeSnapResult: null,
        isDirty: true,
      };
    });
  },

  resetNewScene: () => {
    set((state) => ({
      activeAmbienteId: null,
      ambienteNome: "Novo Ambiente 3D",
      ambienteDescricao: null,
      instances: [],
      selectedInstanceId: null,
      hoveredInstanceId: null,
      salaConfig: cloneSalaConfig(DEFAULT_SALA_CONFIG),
      snapConfig: cloneSnapConfig(DEFAULT_SNAP_CONFIG),
      activeSnapResult: null,
      collidingIds: [],
      isDraggingInstance: false,
      wallDrawMode: false,
      isDirty: false,
      past: [],
      future: [],
      cameraResetNonce: state.cameraResetNonce + 1,
    }));
  },

  loadFromAmbienteDetail: (detail) => {
    const { ambiente, itens } = detail;
    const loadedInstances: ConfiguratorInstance[] = itens.map((item, idx) => ({
      id: item.id,
      modeloId: item.modelo_id,
      rotulo: item.rotulo,
      posX: item.pos_x,
      posY: item.pos_y,
      posZ: item.pos_z,
      rotYDeg: item.rot_y_graus,
      travado: item.travado,
      ordemExibicao: item.ordem_exibicao ?? idx,
      materialOverrides: {},
    }));
    set((state) => ({
      activeAmbienteId: ambiente.id,
      ambienteNome: ambiente.nome,
      ambienteDescricao: ambiente.descricao,
      displayUnit: ambiente.unidade_exibicao,
      salaConfig: cloneSalaConfig(ambiente.sala_config),
      snapConfig: cloneSnapConfig(ambiente.snap_config),
      instances: loadedInstances,
      selectedInstanceId: loadedInstances[0]?.id ?? null,
      hoveredInstanceId: null,
      activeSnapResult: null,
      collidingIds: [],
      isDraggingInstance: false,
      wallDrawMode: false,
      isDirty: false,
      past: [],
      future: [],
      cameraResetNonce: state.cameraResetNonce + 1,
    }));
  },

  setAmbienteMeta: (nome, descricao) => {
    set((state) => ({
      ambienteNome: nome,
      ambienteDescricao:
        descricao !== undefined ? descricao : state.ambienteDescricao,
      isDirty: true,
    }));
  },

  markCleanSaved: (ambienteId, nome, descricao) => {
    set({
      activeAmbienteId: ambienteId,
      ambienteNome: nome,
      ambienteDescricao: descricao,
      isDirty: false,
    });
  },

  setModelMetrics: (modeloId, metrics) => {
    set((state) => {
      const prev = state.modelMetricsById[modeloId];
      if (
        prev &&
        Math.abs(prev.widthM - metrics.widthM) < 1e-4 &&
        Math.abs(prev.heightM - metrics.heightM) < 1e-4 &&
        Math.abs(prev.depthM - metrics.depthM) < 1e-4
      ) {
        return state;
      }
      return {
        modelMetricsById: {
          ...state.modelMetricsById,
          [modeloId]: metrics,
        },
      };
    });
  },

  addInstance: (modelo, modelosById) => {
    const state = get();
    const existingEntities = buildSnapEntities(
      state.instances,
      modelosById,
      state.modelMetricsById,
    );
    const metrics = state.modelMetricsById[modelo.id];
    const fp = resolveModelLocalFootprint(modelo, metrics);
    const activeWalls = state.salaConfig.mostrar_paredes
      ? state.salaConfig.paredes
      : [];

    // Find a free floor position spiraling outward from origin
    let chosenX = 0;
    let chosenZ = 0;
    const step = 0.65;
    let found = false;

    for (let ring = 0; ring <= 8 && !found; ring += 1) {
      if (ring === 0) {
        const testCols = detectAllSceneCollisions(
          [
            ...existingEntities,
            {
              id: "__candidate__",
              posX: 0,
              posZ: 0,
              rotYRad: 0,
              localPolygon: fp.vertices,
              disabledEdges: fp.disabledEdges,
            },
          ],
          activeWalls,
          state.salaConfig.mostrar_paredes,
        );
        if (testCols.length === 0) {
          chosenX = 0;
          chosenZ = 0;
          found = true;
        }
        continue;
      }
      const radius = ring * step;
      for (let k = 0; k < 12; k += 1) {
        const angle = (k * Math.PI * 2) / 12;
        const tx = Math.round(Math.cos(angle) * radius * 100) / 100;
        const tz = Math.round(Math.sin(angle) * radius * 100) / 100;
        const cols = detectAllSceneCollisions(
          [
            ...existingEntities,
            {
              id: "__candidate__",
              posX: tx,
              posZ: tz,
              rotYRad: 0,
              localPolygon: fp.vertices,
              disabledEdges: fp.disabledEdges,
            },
          ],
          activeWalls,
          state.salaConfig.mostrar_paredes,
        );
        if (!cols.includes("__candidate__")) {
          chosenX = tx;
          chosenZ = tz;
          found = true;
          break;
        }
      }
    }

    const sameModelCount = state.instances.filter(
      (i) => i.modeloId === modelo.id,
    ).length;
    const baseName = modelo.nome || modelo.cod_modelo;
    const newInst: ConfiguratorInstance = {
      id: generateInstanceId(),
      modeloId: modelo.id,
      rotulo: sameModelCount > 0 ? `${baseName} #${sameModelCount + 1}` : baseName,
      posX: chosenX,
      posY: 0,
      posZ: chosenZ,
      rotYDeg: 0,
      travado: false,
      ordemExibicao: state.instances.length,
      materialOverrides: {},
    };

    set((curr) => ({
      past: [...curr.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(curr)],
      future: [],
      instances: [...curr.instances, newInst],
      selectedInstanceId: newInst.id,
      activeSnapResult: null,
      isDirty: true,
    }));

    return newInst;
  },

  duplicateInstance: (instanceId) => {
    set((state) => {
      const source = state.instances.find((i) => i.id === instanceId);
      if (!source) return state;
      const copy: ConfiguratorInstance = {
        ...source,
        id: generateInstanceId(),
        rotulo: source.rotulo ? `${source.rotulo} (Cópia)` : "Cópia",
        posX: Number((source.posX + 0.5).toFixed(4)),
        posZ: Number((source.posZ + 0.5).toFixed(4)),
        travado: false,
        ordemExibicao: state.instances.length,
        materialOverrides: { ...source.materialOverrides },
      };
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        instances: [...state.instances, copy],
        selectedInstanceId: copy.id,
        activeSnapResult: null,
        isDirty: true,
      };
    });
  },

  removeInstance: (instanceId) => {
    set((state) => {
      const nextInstances = state.instances
        .filter((i) => i.id !== instanceId)
        .map((item, idx) => ({ ...item, ordemExibicao: idx }));
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        instances: nextInstances,
        selectedInstanceId:
          state.selectedInstanceId === instanceId ? null : state.selectedInstanceId,
        hoveredInstanceId:
          state.hoveredInstanceId === instanceId ? null : state.hoveredInstanceId,
        activeSnapResult: null,
        collidingIds: state.collidingIds.filter((id) => id !== instanceId),
        isDirty: true,
      };
    });
  },

  selectInstance: (instanceId) => {
    set({ selectedInstanceId: instanceId });
  },

  hoverInstance: (instanceId) => {
    set({ hoveredInstanceId: instanceId });
  },

  updateInstanceTransform: (instanceId, patch, options) => {
    set((state) => {
      const target = state.instances.find((i) => i.id === instanceId);
      if (!target) return state;
      const recordHistory = options?.recordHistory ?? false;
      const nextInstances = state.instances.map((item) =>
        item.id === instanceId
          ? {
              ...item,
              ...patch,
              rotYDeg:
                patch.rotYDeg !== undefined
                  ? normalizeRotYDeg(patch.rotYDeg)
                  : item.rotYDeg,
            }
          : item,
      );
      return {
        past: recordHistory
          ? [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)]
          : state.past,
        future: recordHistory ? [] : state.future,
        instances: nextInstances,
        isDirty: true,
      };
    });
  },

  applyDragTransform: (instanceId, patch, snapResult) => {
    set((state) => {
      const target = state.instances.find((i) => i.id === instanceId);
      if (!target) return state;
      const nextInstances = state.instances.map((item) =>
        item.id === instanceId
          ? {
              ...item,
              ...patch,
              rotYDeg:
                patch.rotYDeg !== undefined
                  ? normalizeRotYDeg(patch.rotYDeg)
                  : item.rotYDeg,
            }
          : item,
      );
      return {
        instances: nextInstances,
        isDirty: true,
        activeSnapResult: snapResult,
        collidingIds: snapResult ? snapResult.collidingIds : state.collidingIds,
      };
    });
  },

  updateInstanceMeta: (instanceId, patch) => {
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
      future: [],
      instances: state.instances.map((item) =>
        item.id === instanceId ? { ...item, ...patch } : item,
      ),
      isDirty: true,
    }));
  },

  setInstanceGroupMaterial: (instanceId, groupKey, acabamentoId) => {
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
      future: [],
      instances: state.instances.map((item) => {
        if (item.id !== instanceId) return item;
        const nextOverrides = { ...item.materialOverrides };
        if (acabamentoId === null || acabamentoId === "") {
          delete nextOverrides[groupKey];
        } else {
          nextOverrides[groupKey] = acabamentoId;
        }
        return { ...item, materialOverrides: nextOverrides };
      }),
    }));
  },

  resetInstanceMaterials: (instanceId) => {
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
      future: [],
      instances: state.instances.map((item) =>
        item.id === instanceId ? { ...item, materialOverrides: {} } : item,
      ),
    }));
  },

  recomputeCollisions: (modelosById) => {
    const state = get();
    const entities = buildSnapEntities(
      state.instances,
      modelosById,
      state.modelMetricsById,
    );
    const activeWalls = state.salaConfig.mostrar_paredes
      ? state.salaConfig.paredes
      : [];
    const cols = detectAllSceneCollisions(
      entities,
      activeWalls,
      state.salaConfig.mostrar_paredes,
    );
    set({ collidingIds: cols });
  },

  setSalaModo: (modo) => {
    set((state) => {
      const nextParedes =
        modo === "personalizada"
          ? state.salaConfig.paredes
          : buildPresetWalls(
              modo,
              state.salaConfig.largura_m,
              state.salaConfig.profundidade_m,
              state.salaConfig.altura_parede_m,
            );
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        salaConfig: {
          ...state.salaConfig,
          modo,
          mostrar_paredes: modo !== "livre",
          paredes: nextParedes,
        },
        wallDrawMode: modo === "livre" ? false : state.wallDrawMode,
        isDirty: true,
      };
    });
  },

  setSalaDimensions: (larguraM, profundidadeM, alturaParedeM) => {
    set((state) => {
      const safeW = Math.min(50, Math.max(1.5, larguraM));
      const safeD = Math.min(50, Math.max(1.5, profundidadeM));
      const safeH = Math.min(12, Math.max(0.5, alturaParedeM));
      const nextParedes =
        state.salaConfig.modo === "personalizada"
          ? state.salaConfig.paredes.map((p) => ({ ...p, altura_m: safeH }))
          : buildPresetWalls(state.salaConfig.modo, safeW, safeD, safeH);
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        salaConfig: {
          ...state.salaConfig,
          largura_m: safeW,
          profundidade_m: safeD,
          altura_parede_m: safeH,
          paredes: nextParedes,
        },
        isDirty: true,
      };
    });
  },

  setMostrarParedes: (mostrar) => {
    set((state) => ({
      salaConfig: {
        ...state.salaConfig,
        mostrar_paredes: mostrar,
      },
      isDirty: true,
    }));
  },

  addCustomWall: (wall) => {
    set((state) => {
      if (state.salaConfig.paredes.length >= MAX_WALL_SEGMENTS) {
        return state;
      }
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        salaConfig: {
          ...state.salaConfig,
          modo: "personalizada",
          mostrar_paredes: true,
          paredes: [...state.salaConfig.paredes, wall],
        },
        isDirty: true,
      };
    });
  },

  updateCustomWall: (wallId, patch) => {
    set((state) => {
      const target = state.salaConfig.paredes.find((p) => p.id === wallId);
      if (!target) return state;

      const nextWall: ParedeSegmento = {
        ...target,
        ...patch,
        x1: clampWallCoord(patch.x1 ?? target.x1),
        z1: clampWallCoord(patch.z1 ?? target.z1),
        x2: clampWallCoord(patch.x2 ?? target.x2),
        z2: clampWallCoord(patch.z2 ?? target.z2),
        altura_m: Math.min(12, Math.max(0.5, patch.altura_m ?? target.altura_m)),
        espessura_m: Math.min(1, Math.max(0.05, patch.espessura_m ?? target.espessura_m)),
      };

      if (Math.hypot(nextWall.x2 - nextWall.x1, nextWall.z2 - nextWall.z1) < MIN_WALL_LENGTH_M) {
        return state;
      }

      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        salaConfig: {
          ...state.salaConfig,
          modo: "personalizada",
          mostrar_paredes: true,
          paredes: state.salaConfig.paredes.map((p) => (p.id === wallId ? nextWall : p)),
        },
        isDirty: true,
      };
    });
  },

  clearAllWalls: () => {
    set((state) => {
      if (state.salaConfig.paredes.length === 0) return state;
      return {
        past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
        future: [],
        salaConfig: {
          ...state.salaConfig,
          modo: "personalizada",
          mostrar_paredes: true,
          paredes: [],
        },
        isDirty: true,
      };
    });
  },

  enterWallDrawMode: (options) => {
    set((state) => {
      const clearExisting = options?.clearExisting ?? false;
      const shouldPushUndo = clearExisting && state.salaConfig.paredes.length > 0;
      return {
        past: shouldPushUndo
          ? [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)]
          : state.past,
        future: shouldPushUndo ? [] : state.future,
        wallDrawMode: true,
        viewMode: "top",
        selectedInstanceId: null,
        activeSnapResult: null,
        salaConfig: {
          ...state.salaConfig,
          modo:
            state.salaConfig.modo === "livre" || clearExisting
              ? "personalizada"
              : state.salaConfig.modo,
          mostrar_paredes: true,
          paredes: clearExisting ? [] : state.salaConfig.paredes,
        },
        isDirty: shouldPushUndo ? true : state.isDirty,
      };
    });
  },

  exitWallDrawMode: () => {
    set({ wallDrawMode: false });
  },

  updateWallDrawSettings: (patch) => {
    set((state) => ({
      wallDrawSettings: {
        ...state.wallDrawSettings,
        ...patch,
        wallThicknessM:
          patch.wallThicknessM !== undefined
            ? Math.min(1, Math.max(0.05, patch.wallThicknessM))
            : state.wallDrawSettings.wallThicknessM,
      },
    }));
  },

  toggleWallSnap: (wallId) => {
    set((state) => ({
      salaConfig: {
        ...state.salaConfig,
        paredes: state.salaConfig.paredes.map((p) =>
          p.id === wallId ? { ...p, snap_habilitado: !p.snap_habilitado } : p,
        ),
      },
      isDirty: true,
    }));
  },

  removeCustomWall: (wallId) => {
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), captureSnapshot(state)],
      future: [],
      salaConfig: {
        ...state.salaConfig,
        modo: "personalizada",
        paredes: state.salaConfig.paredes.filter((p) => p.id !== wallId),
      },
      isDirty: true,
    }));
  },

  updateSnapConfig: (patch) => {
    set((state) => ({
      snapConfig: { ...state.snapConfig, ...patch },
      isDirty: true,
    }));
  },

  setViewMode: (mode) => {
    set((state) => ({
      viewMode: mode,
      wallDrawMode: mode === "perspective" ? false : state.wallDrawMode,
    }));
  },

  toggleBoundingBoxes: () => {
    set((state) => ({ showBoundingBoxes: !state.showBoundingBoxes }));
  },

  toggleSnapGuides: () => {
    set((state) => ({ showSnapGuides: !state.showSnapGuides }));
  },

  toggleGrid: () => {
    set((state) => ({ showGrid: !state.showGrid }));
  },

  toggleFloorShadow: () => {
    set((state) => ({ showFloorShadow: !state.showFloorShadow }));
  },

  setDisplayUnit: (unit) => {
    set({ displayUnit: unit, isDirty: true });
  },

  setDraggingState: (dragging, snapResult) => {
    set((state) => ({
      isDraggingInstance: dragging,
      activeSnapResult:
        snapResult !== undefined ? snapResult : state.activeSnapResult,
      collidingIds: snapResult ? snapResult.collidingIds : state.collidingIds,
    }));
  },

  setActiveSnapResult: (snapResult) => {
    set((state) => ({
      activeSnapResult: snapResult,
      collidingIds: snapResult ? snapResult.collidingIds : state.collidingIds,
    }));
  },

  setDragFeedback: (snapResult) => {
    const prev = get();
    const nextColliding = snapResult ? snapResult.collidingIds : prev.collidingIds;
    const sameColliding =
      nextColliding.length === prev.collidingIds.length &&
      nextColliding.every((id, i) => id === prev.collidingIds[i]);
    if (
      sameColliding &&
      dragFeedbackSignature(snapResult) === dragFeedbackSignature(prev.activeSnapResult)
    ) {
      return;
    }
    set({ activeSnapResult: snapResult, collidingIds: nextColliding });
  },

  triggerCameraReset: () => {
    set((state) => ({ cameraResetNonce: state.cameraResetNonce + 1 }));
  },
}));
