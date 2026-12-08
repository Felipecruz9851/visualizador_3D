import { beforeEach, describe, expect, it } from "vitest";
import type { ModeloResponse, PecaResponse } from "../api/types";
import { isPecaVisivelNaCena, useViewerStore } from "../store/useViewerStore";

function makeModelo(overrides: Partial<ModeloResponse> = {}): ModeloResponse {
  return {
    id: "modelo-1",
    cod_modelo: "MOD-001",
    nome: "Mesa Studio",
    descricao: null,
    codigo_produto_externo: null,
    unidade_medida: "mm",
    glb_nome_original: "mesa.glb",
    glb_tamanho_bytes: 1024,
    glb_sha256: "a".repeat(64),
    glb_versao: 1,
    glb_download_url: "/api/v1/modelos/modelo-1/glb",
    total_pecas: 3,
    pecas_pendentes_revisao: 0,
    pecas_ausentes_no_3d: 0,
    created_at: "2026-11-26T00:00:00Z",
    updated_at: "2026-11-26T00:00:00Z",
    ...overrides,
  };
}

function makePeca(
  id: string,
  overrides: Partial<PecaResponse> = {},
): PecaResponse {
  return {
    id,
    modelo_id: "modelo-1",
    node_name_3d: `Node_${id}`,
    node_path_3d: `Cena/Node_${id}`,
    rotulo_exibicao: `Peça ${id}`,
    codigo_peca_externo: null,
    dim_x: 800,
    dim_y: 30,
    dim_z: 600,
    tem_material_glb: true,
    usa_cor_padrao_cinza: false,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: null,
    created_at: "2026-11-26T00:00:00Z",
    updated_at: "2026-11-26T00:00:00Z",
    ...overrides,
  };
}

describe("useViewerStore", () => {
  beforeEach(() => {
    useViewerStore.getState().resetViewerState();
  });

  it("defaults showIgnored to false and displayUnit to mm", () => {
    const state = useViewerStore.getState();
    expect(state.showIgnored).toBe(false);
    expect(state.displayUnit).toBe("mm");
    expect(state.isolatedPecaId).toBeNull();
    expect(state.hiddenPecaIds).toEqual([]);
  });

  it("initializes session visibility from visivel_padrao and displayUnit without mutating source records", () => {
    const pecas = [
      makePeca("p1", { visivel_padrao: true }),
      makePeca("p2", { visivel_padrao: false }),
      makePeca("p3", { visivel_padrao: true, status_conciliacao: "ignorada" }),
    ];

    useViewerStore
      .getState()
      .initFromModelo(makeModelo({ id: "m-cm", unidade_medida: "cm" }), pecas);

    const state = useViewerStore.getState();
    expect(state.activeModeloId).toBe("m-cm");
    expect(state.displayUnit).toBe("cm");
    expect(state.hiddenPecaIds).toEqual(["p2"]);
    expect(state.isolatedPecaId).toBeNull();

    // Hide p1 temporarily in session; visivel_padrao on source record remains true
    state.hidePeca("p1");
    expect(useViewerStore.getState().hiddenPecaIds).toEqual(["p2", "p1"]);
    expect(pecas[0].visivel_padrao).toBe(true);
  });

  it("enforces showIgnored, isolation, and temporary hide precedence in isPecaVisivelNaCena", () => {
    const pActive = makePeca("p1", { status_conciliacao: "ativa" });
    const pHidden = makePeca("p2", { status_conciliacao: "ativa" });
    const pIgnored = makePeca("p3", { status_conciliacao: "ignorada" });

    useViewerStore.getState().initFromModelo(makeModelo(), [
      pActive,
      { ...pHidden, visivel_padrao: false },
      pIgnored,
    ]);

    let state = useViewerStore.getState();
    expect(isPecaVisivelNaCena(pActive, state)).toBe(true);
    expect(isPecaVisivelNaCena(pHidden, state)).toBe(false);
    expect(isPecaVisivelNaCena(pIgnored, state)).toBe(false);

    // Isolating p2 shows ONLY p2 (even if in hiddenPecaIds), and keeps p3 hidden
    state.isolatePeca("p2");
    state = useViewerStore.getState();
    expect(isPecaVisivelNaCena(pActive, state)).toBe(false);
    expect(isPecaVisivelNaCena(pHidden, state)).toBe(true);
    expect(isPecaVisivelNaCena(pIgnored, state)).toBe(false);

    // Calling isolatePeca with the same id toggles isolation off
    state.isolatePeca("p2");
    state = useViewerStore.getState();
    expect(state.isolatedPecaId).toBeNull();
    expect(isPecaVisivelNaCena(pActive, state)).toBe(true);
    expect(isPecaVisivelNaCena(pHidden, state)).toBe(false);

    // Enabling showIgnored reveals p3 without altering showAllPecas behavior
    state.setShowIgnored(true);
    state = useViewerStore.getState();
    expect(isPecaVisivelNaCena(pIgnored, state)).toBe(true);

    // showAllPecas restores all non-ignored hidden parts
    state.showAllPecas();
    state = useViewerStore.getState();
    expect(state.hiddenPecaIds).toEqual([]);
    expect(state.isolatedPecaId).toBeNull();
    expect(isPecaVisivelNaCena(pHidden, state)).toBe(true);
  });

  it("supports selection, hover, visual unit switching, helpers, and camera reset nonce", () => {
    const store = useViewerStore.getState();
    store.selectPeca("p1");
    store.hoverPeca("p2");
    store.setDisplayUnit("m");
    store.toggleGrid();
    store.toggleFloorShadow();
    store.toggleAxisIndicator();
    store.triggerCameraReset();
    store.setVisibleBounds({ width: 1.2, height: 0.75, depth: 0.8, visibleCount: 2 });

    const next = useViewerStore.getState();
    expect(next.selectedPecaId).toBe("p1");
    expect(next.hoveredPecaId).toBe("p2");
    expect(next.displayUnit).toBe("m");
    expect(next.showGrid).toBe(false);
    expect(next.showFloorShadow).toBe(false);
    expect(next.showAxisIndicator).toBe(true);
    expect(next.cameraResetNonce).toBe(1);
    expect(next.visibleBounds).toEqual({
      width: 1.2,
      height: 0.75,
      depth: 0.8,
      visibleCount: 2,
    });
  });

  it("manages exploded view session state, clamping, memory toggle, and model-switch reset", () => {
    const store = useViewerStore.getState();
    expect(store.explodeFactor).toBe(0);
    expect(store.explodeMode).toBe("radial");
    expect(store.showExplodeGuides).toBe(true);

    // Quick toggle jumps to default 0.6 and back to 0
    store.toggleExplode();
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.6);

    store.setExplodeFactor(1.4);
    expect(useViewerStore.getState().explodeFactor).toBe(1);
    store.setExplodeFactor(-0.3);
    expect(useViewerStore.getState().explodeFactor).toBe(0);
    store.setExplodeFactor(Number.NaN);
    expect(useViewerStore.getState().explodeFactor).toBe(0);

    // Remembers last non-zero factor across toggleExplode
    store.setExplodeFactor(0.45);
    store.toggleExplode();
    expect(useViewerStore.getState().explodeFactor).toBe(0);
    store.toggleExplode();
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.45);

    store.setExplodeMode("vertical");
    store.toggleExplodeGuides();
    expect(useViewerStore.getState().explodeMode).toBe("vertical");
    expect(useViewerStore.getState().showExplodeGuides).toBe(false);

    // showAllPecas affects visibility only and does NOT reset explodeFactor
    store.showAllPecas();
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.45);

    // Same model reload preserves explode state; switching model resets it
    useViewerStore.getState().initFromModelo(makeModelo({ id: "modelo-1" }), []);
    store.setExplodeFactor(0.45);
    useViewerStore.getState().initFromModelo(makeModelo({ id: "modelo-1" }), []);
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.45);

    useViewerStore.getState().initFromModelo(makeModelo({ id: "modelo-2" }), []);
    expect(useViewerStore.getState().explodeFactor).toBe(0);
    expect(useViewerStore.getState().explodeMode).toBe("radial");

    store.setExplodeFactor(0.8);
    store.resetExplode();
    expect(useViewerStore.getState().explodeFactor).toBe(0);
  });
});
