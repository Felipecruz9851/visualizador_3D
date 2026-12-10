import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ModeloComPecasResponse,
  ModeloListResponse,
  ModeloResponse,
  PecaResponse,
} from "../api/types";
import { FloatingNavDock } from "../components/layout/FloatingNavDock";
import { ViewerPage } from "../pages/ViewerPage";
import { isPecaVisivelNaCena, useViewerStore } from "../store/useViewerStore";

const { setDecoderPathSpy } = vi.hoisted(() => ({
  setDecoderPathSpy: vi.fn(),
}));

vi.mock("@react-three/fiber", async () => {
  const three = await import("three");
  return {
    Canvas: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="r3f-canvas-mock">{children ? null : null}</div>
    ),
    useThree: () => ({
      camera: new three.PerspectiveCamera(),
      size: { width: 1000, height: 700 },
      invalidate: vi.fn(),
    }),
    useFrame: vi.fn(),
  };
});

vi.mock("@react-three/drei", async () => {
  const three = await import("three");
  const scene = new three.Group();
  const tampo = new three.Mesh(
    new three.BoxGeometry(1200, 30, 800),
    new three.MeshStandardMaterial(),
  );
  tampo.name = "Tampo";
  scene.add(tampo);

  const useGLTF = Object.assign(
    vi.fn(() => ({
      scene,
    })),
    {
      setDecoderPath: setDecoderPathSpy,
      preload: vi.fn(),
      clear: vi.fn(),
    },
  );
  return {
    useGLTF,
    OrbitControls: () => null,
    Environment: ({ children }: { children?: React.ReactNode }) => (
      <>{children ?? null}</>
    ),
    Lightformer: () => null,
  };
});

// Import after mocks so module-level useGLTF.setDecoderPath("/draco/") is captured
import "../three/ModelMeshNode";

function makeModelo(overrides: Partial<ModeloResponse> = {}): ModeloResponse {
  return {
    id: "mod-1",
    cod_modelo: "MOD-204",
    nome: "Mesa Lider Studio",
    descricao: "Mesa de jantar retangular",
    codigo_produto_externo: "ERP-204",
    unidade_medida: "mm",
    glb_nome_original: "mesa.glb",
    glb_tamanho_bytes: 2048,
    glb_sha256: "8f3a9c12".repeat(8),
    glb_versao: 2,
    glb_download_url: "/api/v1/modelos/mod-1/glb",
    total_pecas: 4,
    pecas_pendentes_revisao: 1,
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
    modelo_id: "mod-1",
    node_name_3d: `Node_${id}`,
    node_path_3d: `Cena/Node_${id}`,
    rotulo_exibicao: `Peça ${id}`,
    codigo_peca_externo: null,
    dim_x: 1200,
    dim_y: 750,
    dim_z: 800,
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

const SAMPLE_PECAS: PecaResponse[] = [
  makePeca("peca-1", {
    node_name_3d: "Tampo_01",
    rotulo_exibicao: "Tampo Principal",
    codigo_peca_externo: "TMP-001",
    dim_x: 1200,
    dim_y: 30,
    dim_z: 800,
    status_conciliacao: "ativa",
    atributos: {
      id: "atr-1",
      peca_id: "peca-1",
      acabamento_id: "acab-1",
      acabamento: {
        id: "acab-1",
        codigo_acabamento: "MAD-FREIJO",
        categoria: "madeira",
        descricao: "Freijó Natural",
        cor_hex: "#9E7B56",
        codigo_lamina: "LAM-01",
        cor_codigo: null,
        brilho: null,
        textura: null,
        codigo_tecido: null,
        parametros_visuais: null,
      },
      sentido_veio: "comprimento",
      angulo_veio_graus: 0,
      sentido_trama: null,
      observacao_visual: "Veio contínuo",
      updated_at: "2026-11-26T00:00:00Z",
    },
  }),
  makePeca("peca-2", {
    node_name_3d: "Travessa_02",
    rotulo_exibicao: "Travessa Metálica",
    dim_x: 1000,
    dim_y: 50,
    dim_z: 50,
    tem_material_glb: false,
    usa_cor_padrao_cinza: true,
    status_conciliacao: "pendente_revisao",
    ordem_exibicao: 1,
  }),
  makePeca("peca-3", {
    node_name_3d: "Auxiliar_03",
    rotulo_exibicao: "Guia Auxiliar",
    status_conciliacao: "ignorada",
    ordem_exibicao: 2,
  }),
  makePeca("peca-4", {
    node_name_3d: null,
    node_path_3d: null,
    rotulo_exibicao: "Kit Parafusos",
    dim_x: 100,
    dim_y: 40,
    dim_z: 40,
    status_conciliacao: "ativa",
    ordem_exibicao: 3,
  }),
];

function renderViewerApp(initialEntry = "/?modeloId=mod-1") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <FloatingNavDock />
        <ViewerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Screen 1 — FloatingNavDock & ViewerPage", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    useViewerStore.getState().resetViewerState();

    const modelo = makeModelo();
    const listResponse: ModeloListResponse = {
      items: [modelo],
      total: 1,
      limit: 100,
      offset: 0,
    };
    const detailResponse: ModeloComPecasResponse = {
      modelo,
      pecas: SAMPLE_PECAS.map((peca) => ({ ...peca })),
    };

    fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/modelos/mod-1")) {
        return new Response(JSON.stringify(detailResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/modelos")) {
        return new Response(JSON.stringify(listResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
  });

  it("configures offline Draco decoder path at module level", () => {
    expect(setDecoderPathSpy).toHaveBeenCalledWith("/draco/");
  });

  it("renders FloatingNavDock with Lider routes, + Novo Modelo CTA, strict 3-column layout, and NO Exportar Cena", async () => {
    renderViewerApp();

    await waitFor(() => {
      expect(screen.getByText("Tampo Principal")).toBeInTheDocument();
    });

    // FloatingNavDock links and primary CTA
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByRole("link", { name: "Visualizador 3D" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(within(nav).getByRole("link", { name: "Visualizador 3D" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Modelos & Peças" })).toHaveAttribute(
      "href",
      "/modelos",
    );
    expect(
      within(nav).getByRole("link", { name: "Catálogo de Acabamentos" }),
    ).toHaveAttribute("href", "/acabamentos");

    const novoModeloLink = screen.getByRole("link", { name: /\+ Novo Modelo/i });
    expect(novoModeloLink).toHaveAttribute("href", "/modelos?novo=1");

    // §2.4 override: NO "Exportar Cena" anywhere
    expect(screen.queryByText(/Exportar Cena/i)).not.toBeInTheDocument();

    // Strict 3-column layout (no 4th sidebar) locked to viewport with independent sidebar scroll
    const grid = screen.getByTestId("viewer-3col-grid");
    expect(grid.children).toHaveLength(3);
    expect(grid).toHaveClass("lg:grid-rows-[minmax(0,1fr)]");
    expect(grid).toHaveClass("lg:overflow-hidden");

    const partsScroll = screen.getByTestId("parts-list-scroll");
    expect(partsScroll).toHaveClass("overflow-y-auto", "overscroll-contain");
  });

  it("hides ignorada parts by default (Q1) and reveals them immediately on toggle without refetch", async () => {
    const user = userEvent.setup();
    renderViewerApp();

    await waitFor(() => {
      expect(screen.getByText("Tampo Principal")).toBeInTheDocument();
    });

    // Requests incluir_ignoradas=true on initial fetch so toggle is instant in memory
    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).includes("/api/v1/modelos/mod-1?incluir_ignoradas=true"),
      ),
    ).toBe(true);

    const ignoredCheckbox = screen.getByLabelText(/Incluir ignoradas/i);
    expect(ignoredCheckbox).not.toBeChecked();
    expect(screen.queryByText("Guia Auxiliar")).not.toBeInTheDocument();
    expect(screen.getByText("Peça lógica")).toBeInTheDocument();

    const callCountBeforeToggle = fetchSpy.mock.calls.length;
    await user.click(ignoredCheckbox);

    expect(ignoredCheckbox).toBeChecked();
    expect(screen.getByText("Guia Auxiliar")).toBeInTheDocument();
    expect(fetchSpy.mock.calls.length).toBe(callCountBeforeToggle);
  });

  it("switches visual display units (mm -> cm -> m) without mutating persisted dimensions (Q3)", async () => {
    const user = userEvent.setup();
    renderViewerApp("/?modeloId=mod-1&pecaId=peca-1");

    await waitFor(() => {
      expect(screen.getByTestId("inspector-dim-x")).toHaveTextContent(
        "1200 mm",
      );
    });

    // Simulate live visibleBounds reported by 3D scene
    act(() => {
      useViewerStore.getState().setVisibleBounds({
        width: 1200,
        height: 750,
        depth: 800,
        visibleCount: 2,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("visible-bounds-value")).toHaveTextContent(
        "1200 × 750 × 800 mm",
      );
    });

    const unitGroup = screen.getByRole("group", {
      name: /Unidade de exibição visual/i,
    });
    const fetchCallsBeforeSwitch = fetchSpy.mock.calls.length;

    await user.click(within(unitGroup).getByRole("button", { name: "cm" }));
    expect(screen.getByTestId("inspector-dim-x")).toHaveTextContent("120 cm");
    expect(screen.getByTestId("inspector-dim-y")).toHaveTextContent("3 cm");
    expect(screen.getByTestId("inspector-dim-z")).toHaveTextContent("80 cm");
    expect(screen.getByTestId("visible-bounds-value")).toHaveTextContent(
      "120 × 75 × 80 cm",
    );

    await user.click(within(unitGroup).getByRole("button", { name: "m" }));
    expect(screen.getByTestId("inspector-dim-x")).toHaveTextContent("1.2 m");
    expect(screen.getByTestId("inspector-dim-y")).toHaveTextContent("0.03 m");
    expect(screen.getByTestId("inspector-dim-z")).toHaveTextContent("0.8 m");
    expect(screen.getByTestId("visible-bounds-value")).toHaveTextContent(
      "1.2 × 0.75 × 0.8 m",
    );

    // Visual-only conversion: zero mutations sent to backend and source values unchanged
    expect(fetchSpy.mock.calls.length).toBe(fetchCallsBeforeSwitch);
    expect(SAMPLE_PECAS[0].dim_x).toBe(1200);
    expect(SAMPLE_PECAS[0].dim_y).toBe(30);
    expect(SAMPLE_PECAS[0].dim_z).toBe(800);
  });

  it("applies temporary session visibility (Ocultar, Isolar, Mostrar Todas) and links Editar na Tabela", async () => {
    const user = userEvent.setup();
    renderViewerApp();

    await waitFor(() => {
      expect(screen.getByText("Tampo Principal")).toBeInTheDocument();
    });

    // Select Tampo Principal in left panel
    await user.click(
      screen.getByRole("button", { name: /^Tampo Principal/i }),
    );

    // Verify inspector details, independent scroll container & "Editar na Tabela" deep-link
    const inspectorScroll = screen.getByTestId("inspector-scroll");
    expect(inspectorScroll).toHaveClass("overflow-y-auto", "overscroll-contain");
    const editLink = screen.getByRole("link", { name: /Editar na Tabela/i });
    expect(editLink).toHaveAttribute(
      "href",
      "/modelos?modeloId=mod-1&pecaId=peca-1",
    );
    expect(screen.getByText("Veio contínuo")).toBeInTheDocument();

    const callsBeforeVisibility = fetchSpy.mock.calls.length;

    // Temporary hide (Q2)
    await user.click(
      screen.getByRole("button", { name: /Ocultar Tampo Principal/i }),
    );
    expect(useViewerStore.getState().hiddenPecaIds).toContain("peca-1");
    expect(
      isPecaVisivelNaCena(SAMPLE_PECAS[0], useViewerStore.getState()),
    ).toBe(false);
    expect(SAMPLE_PECAS[0].visivel_padrao).toBe(true);

    // Isolate part
    await user.click(
      screen.getByRole("button", { name: /Isolar Tampo Principal/i }),
    );
    expect(useViewerStore.getState().isolatedPecaId).toBe("peca-1");
    expect(
      isPecaVisivelNaCena(SAMPLE_PECAS[0], useViewerStore.getState()),
    ).toBe(true);
    expect(
      isPecaVisivelNaCena(SAMPLE_PECAS[1], useViewerStore.getState()),
    ).toBe(false);

    // All-hidden overlay renders cleanly when visibleBounds is null
    act(() => {
      useViewerStore.getState().setVisibleBounds(null);
    });
    await waitFor(() => {
      expect(screen.getByTestId("all-hidden-overlay")).toBeInTheDocument();
    });

    // Mostrar Todas restores all session visibility
    const showAllButtons = screen.getAllByRole("button", {
      name: /Mostrar Todas/i,
    });
    await user.click(showAllButtons[0]);

    expect(useViewerStore.getState().hiddenPecaIds).toEqual([]);
    expect(useViewerStore.getState().isolatedPecaId).toBeNull();
    expect(fetchSpy.mock.calls.length).toBe(callsBeforeVisibility);

    // Inspect material-less part (#9CA3AF fallback)
    await user.click(
      screen.getByRole("button", { name: /^Travessa Metálica/i }),
    );
    expect(
      screen.getByText(/Sem material — Cor cinza padrão \(#9CA3AF\)/i),
    ).toBeInTheDocument();
  });

  it("controls Exploded View in session without backend HTTP mutations and preserves assembled visible bounds", async () => {
    const user = userEvent.setup();
    renderViewerApp();

    await waitFor(() => {
      expect(screen.getByText("Tampo Principal")).toBeInTheDocument();
    });

    act(() => {
      useViewerStore.getState().setVisibleBounds({
        width: 1200,
        height: 750,
        depth: 800,
        visibleCount: 2,
      });
    });

    const callsBeforeExplode = fetchSpy.mock.calls.length;

    // First click on Explodir opens popover and activates 60%
    await user.click(screen.getByRole("button", { name: /^Explodir$/i }));
    const panel = screen.getByTestId("explode-control-panel");
    expect(within(panel).getByTestId("explode-percent-value")).toHaveTextContent(
      "60%",
    );
    expect(screen.getByTestId("explode-active-badge")).toHaveTextContent(
      "Explodida · 60%",
    );
    expect(screen.getByTestId("visible-bounds-value")).toHaveTextContent(
      "1200 × 750 × 800 mm",
    );

    // Subconjuntos mode disabled when model has no subconjunto groups
    const subconjuntoBtn = within(panel).getByRole("button", {
      name: "Subconjuntos",
    });
    expect(subconjuntoBtn).toBeDisabled();

    // Switch mode and adjust slider / preset
    await user.click(within(panel).getByRole("button", { name: "Vertical (Y)" }));
    expect(useViewerStore.getState().explodeMode).toBe("vertical");

    const slider = within(panel).getByLabelText(/Intensidade da explosão/i);
    fireEvent.change(slider, { target: { value: "85" } });
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.85);
    expect(screen.getByTestId("explode-active-badge")).toHaveTextContent(
      "Explodida · 85%",
    );

    await user.click(within(panel).getByRole("button", { name: "100%" }));
    expect(useViewerStore.getState().explodeFactor).toBe(1);

    // Toggle guide lines checkbox
    const guidesCheckbox = within(panel).getByLabelText(/Linhas-guia/i);
    expect(guidesCheckbox).toBeChecked();
    await user.click(guidesCheckbox);
    expect(guidesCheckbox).not.toBeChecked();
    expect(useViewerStore.getState().showExplodeGuides).toBe(false);

    // Quick Montar button returns to 0% and hides badge
    await user.click(within(panel).getByRole("button", { name: /^Montar$/i }));
    expect(useViewerStore.getState().explodeFactor).toBe(0);
    expect(screen.queryByTestId("explode-active-badge")).not.toBeInTheDocument();

    // Reset button restores factor to 0% as well
    await user.click(within(panel).getByRole("button", { name: "35%" }));
    expect(useViewerStore.getState().explodeFactor).toBeCloseTo(0.35);
    await user.click(screen.getByRole("button", { name: /^Reset$/i }));
    expect(useViewerStore.getState().explodeFactor).toBe(0);

    // Zero backend requests triggered during entire explode workflow
    expect(fetchSpy.mock.calls.length).toBe(callsBeforeExplode);
  });
});
