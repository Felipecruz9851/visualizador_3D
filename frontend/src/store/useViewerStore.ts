import { create } from "zustand";
import type { ModeloResponse, PecaResponse, UnidadeMedida } from "../api/types";

export type ExplodeMode = "radial" | "subconjunto" | "vertical" | "horizontal";

export const DEFAULT_EXPLODE_FACTOR = 0.6;

export interface VisibleBounds {
  width: number;
  height: number;
  depth: number;
  visibleCount: number;
}

export interface UvPreviewOverride {
  escala_textura_u: number;
  escala_textura_v: number;
  rotacao_textura_graus: number;
  usar_projecao_planar: boolean;
}

export interface ViewerState {
  activeModeloId: string | null;
  selectedPecaId: string | null;
  hoveredPecaId: string | null;
  hiddenPecaIds: string[];
  isolatedPecaId: string | null;
  showIgnored: boolean;
  displayUnit: UnidadeMedida;
  showGrid: boolean;
  showFloorShadow: boolean;
  showAxisIndicator: boolean;
  cameraResetNonce: number;
  visibleBounds: VisibleBounds | null;
  uvPreviewOverrides: Record<string, UvPreviewOverride>;
  explodeFactor: number;
  explodeMode: ExplodeMode;
  showExplodeGuides: boolean;
  lastNonZeroExplodeFactor: number;
}

export interface ViewerActions {
  initFromModelo: (
    modelo: Pick<ModeloResponse, "id" | "unidade_medida">,
    pecas: ReadonlyArray<Pick<PecaResponse, "id" | "visivel_padrao">>,
  ) => void;
  selectPeca: (pecaId: string | null) => void;
  hoverPeca: (pecaId: string | null) => void;
  toggleHidePeca: (pecaId: string) => void;
  hidePeca: (pecaId: string) => void;
  showPeca: (pecaId: string) => void;
  isolatePeca: (pecaId: string | null) => void;
  showAllPecas: () => void;
  setShowIgnored: (show: boolean) => void;
  setDisplayUnit: (unit: UnidadeMedida) => void;
  toggleGrid: () => void;
  toggleFloorShadow: () => void;
  toggleAxisIndicator: () => void;
  triggerCameraReset: () => void;
  setVisibleBounds: (bounds: VisibleBounds | null) => void;
  setUvPreviewOverride: (pecaId: string, override: UvPreviewOverride) => void;
  clearUvPreviewOverride: (pecaId: string) => void;
  setExplodeFactor: (factor: number) => void;
  toggleExplode: () => void;
  setExplodeMode: (mode: ExplodeMode) => void;
  toggleExplodeGuides: () => void;
  resetExplode: () => void;
  resetViewerState: () => void;
}

export type ViewerStore = ViewerState & ViewerActions;

export const INITIAL_VIEWER_STATE: ViewerState = {
  activeModeloId: null,
  selectedPecaId: null,
  hoveredPecaId: null,
  hiddenPecaIds: [],
  isolatedPecaId: null,
  showIgnored: false,
  displayUnit: "mm",
  showGrid: true,
  showFloorShadow: true,
  showAxisIndicator: false,
  cameraResetNonce: 0,
  visibleBounds: null,
  uvPreviewOverrides: {},
  explodeFactor: 0,
  explodeMode: "radial",
  showExplodeGuides: true,
  lastNonZeroExplodeFactor: DEFAULT_EXPLODE_FACTOR,
};

/**
 * Pure visibility selector evaluating whether a part is visible in the active 3D scene.
 */
export function isPecaVisivelNaCena(
  peca: Pick<PecaResponse, "id" | "status_conciliacao">,
  state: Pick<ViewerState, "showIgnored" | "isolatedPecaId" | "hiddenPecaIds">,
): boolean {
  if (peca.status_conciliacao === "ignorada" && !state.showIgnored) {
    return false;
  }
  if (state.isolatedPecaId !== null) {
    return peca.id === state.isolatedPecaId;
  }
  return !state.hiddenPecaIds.includes(peca.id);
}

export const useViewerStore = create<ViewerStore>((set) => ({
  ...INITIAL_VIEWER_STATE,

  initFromModelo: (modelo, pecas) =>
    set((state) => {
      const hiddenPecaIds = pecas
        .filter((peca) => !peca.visivel_padrao)
        .map((peca) => peca.id);
      const isSameModelo = state.activeModeloId === modelo.id;
      const selectedStillExists =
        isSameModelo &&
        state.selectedPecaId !== null &&
        pecas.some((peca) => peca.id === state.selectedPecaId);

      return {
        activeModeloId: modelo.id,
        selectedPecaId: selectedStillExists ? state.selectedPecaId : null,
        hoveredPecaId: null,
        hiddenPecaIds,
        isolatedPecaId: null,
        displayUnit: modelo.unidade_medida,
        visibleBounds: isSameModelo ? state.visibleBounds : null,
        uvPreviewOverrides: isSameModelo ? state.uvPreviewOverrides : {},
        explodeFactor: isSameModelo ? state.explodeFactor : 0,
        explodeMode: isSameModelo ? state.explodeMode : "radial",
        showExplodeGuides: state.showExplodeGuides,
        lastNonZeroExplodeFactor: isSameModelo
          ? state.lastNonZeroExplodeFactor
          : DEFAULT_EXPLODE_FACTOR,
      };
    }),

  selectPeca: (pecaId) => set({ selectedPecaId: pecaId }),

  hoverPeca: (pecaId) => set({ hoveredPecaId: pecaId }),

  toggleHidePeca: (pecaId) =>
    set((state) => {
      if (state.isolatedPecaId === pecaId) {
        const nextHidden = state.hiddenPecaIds.includes(pecaId)
          ? state.hiddenPecaIds
          : [...state.hiddenPecaIds, pecaId];
        return {
          isolatedPecaId: null,
          hiddenPecaIds: nextHidden,
        };
      }
      if (state.isolatedPecaId !== null) {
        return {
          isolatedPecaId: null,
          hiddenPecaIds: state.hiddenPecaIds.filter((id) => id !== pecaId),
        };
      }
      const isHidden = state.hiddenPecaIds.includes(pecaId);
      return {
        hiddenPecaIds: isHidden
          ? state.hiddenPecaIds.filter((id) => id !== pecaId)
          : [...state.hiddenPecaIds, pecaId],
      };
    }),

  hidePeca: (pecaId) =>
    set((state) => ({
      isolatedPecaId:
        state.isolatedPecaId === pecaId ? null : state.isolatedPecaId,
      hiddenPecaIds: state.hiddenPecaIds.includes(pecaId)
        ? state.hiddenPecaIds
        : [...state.hiddenPecaIds, pecaId],
    })),

  showPeca: (pecaId) =>
    set((state) => ({
      isolatedPecaId:
        state.isolatedPecaId !== null && state.isolatedPecaId !== pecaId
          ? null
          : state.isolatedPecaId,
      hiddenPecaIds: state.hiddenPecaIds.filter((id) => id !== pecaId),
    })),

  isolatePeca: (pecaId) =>
    set((state) => ({
      isolatedPecaId:
        pecaId === null
          ? null
          : state.isolatedPecaId === pecaId
            ? null
            : pecaId,
    })),

  showAllPecas: () =>
    set({
      hiddenPecaIds: [],
      isolatedPecaId: null,
    }),

  setShowIgnored: (show) => set({ showIgnored: show }),

  setDisplayUnit: (unit) => set({ displayUnit: unit }),

  toggleGrid: () => set((state) => ({ showGrid: !state.showGrid })),

  toggleFloorShadow: () =>
    set((state) => ({ showFloorShadow: !state.showFloorShadow })),

  toggleAxisIndicator: () =>
    set((state) => ({ showAxisIndicator: !state.showAxisIndicator })),

  triggerCameraReset: () =>
    set((state) => ({ cameraResetNonce: state.cameraResetNonce + 1 })),

  setVisibleBounds: (bounds) => set({ visibleBounds: bounds }),

  setUvPreviewOverride: (pecaId, override) =>
    set((state) => ({
      uvPreviewOverrides: {
        ...state.uvPreviewOverrides,
        [pecaId]: override,
      },
    })),

  clearUvPreviewOverride: (pecaId) =>
    set((state) => {
      if (!(pecaId in state.uvPreviewOverrides)) {
        return state;
      }
      const next = { ...state.uvPreviewOverrides };
      delete next[pecaId];
      return { uvPreviewOverrides: next };
    }),

  setExplodeFactor: (factor) =>
    set((state) => {
      if (!Number.isFinite(factor)) {
        return state;
      }
      const next = Math.min(1, Math.max(0, factor));
      return {
        explodeFactor: next,
        lastNonZeroExplodeFactor:
          next > 0.01 ? next : state.lastNonZeroExplodeFactor,
      };
    }),

  toggleExplode: () =>
    set((state) => {
      if (state.explodeFactor > 0.001) {
        return { explodeFactor: 0 };
      }
      const restored =
        state.lastNonZeroExplodeFactor > 0.01
          ? state.lastNonZeroExplodeFactor
          : DEFAULT_EXPLODE_FACTOR;
      return { explodeFactor: restored };
    }),

  setExplodeMode: (mode) => set({ explodeMode: mode }),

  toggleExplodeGuides: () =>
    set((state) => ({ showExplodeGuides: !state.showExplodeGuides })),

  resetExplode: () => set({ explodeFactor: 0 }),

  resetViewerState: () => set({ ...INITIAL_VIEWER_STATE }),
}));
