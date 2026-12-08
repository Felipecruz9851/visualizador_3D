import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AcabamentoResponse,
  ModeloResponse,
  PecaResponse,
  SubconjuntoResponse,
} from "../api/types";
import { FinishesPage } from "../pages/FinishesPage";
import { ModelsPartsPage } from "../pages/ModelsPartsPage";
import { ViewerPage } from "../pages/ViewerPage";
import { useViewerStore } from "../store/useViewerStore";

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
  const useGLTF = Object.assign(vi.fn(() => ({ scene })), {
    setDecoderPath: vi.fn(),
    preload: vi.fn(),
    clear: vi.fn(),
  });
  return {
    useGLTF,
    OrbitControls: () => null,
    Environment: ({ children }: { children?: React.ReactNode }) => (
      <>{children ?? null}</>
    ),
    Lightformer: () => null,
  };
});

function makeModelo(overrides: Partial<ModeloResponse> = {}): ModeloResponse {
  return {
    id: "mod-1",
    cod_modelo: "MOD-204",
    nome: "Mesa Studio",
    descricao: null,
    codigo_produto_externo: null,
    unidade_medida: "mm",
    glb_nome_original: "mesa.glb",
    glb_tamanho_bytes: 2048,
    glb_sha256: "a".repeat(64),
    glb_versao: 1,
    glb_download_url: "/api/v1/modelos/mod-1/glb",
    total_pecas: 4,
    pecas_pendentes_revisao: 4,
    pecas_ausentes_no_3d: 0,
    created_at: "2026-11-27T08:00:00Z",
    updated_at: "2026-11-27T08:00:00Z",
    ...overrides,
  };
}

function makePeca(id: string, overrides: Partial<PecaResponse> = {}): PecaResponse {
  return {
    id,
    modelo_id: "mod-1",
    subconjunto_id: null,
    subconjunto_nome: null,
    node_name_3d: `Mesh_${id}`,
    node_path_3d: `Cena/Mesh_${id}`,
    rotulo_exibicao: `Peça ${id}`,
    codigo_peca_externo: null,
    dim_x: 1200,
    dim_y: 40,
    dim_z: 700,
    tem_material_glb: false,
    usa_cor_padrao_cinza: true,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "pendente_revisao",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: null,
    created_at: "2026-11-27T08:00:00Z",
    updated_at: "2026-11-27T08:00:00Z",
    ...overrides,
  };
}

function makeAcabamento(
  id: string,
  overrides: Partial<AcabamentoResponse> = {},
): AcabamentoResponse {
  return {
    id,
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
    pecas_vinculadas_count: 0,
    created_at: "2026-11-27T08:00:00Z",
    updated_at: "2026-11-27T08:00:00Z",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderWithProviders(ui: React.ReactElement, initialEntries: string[]) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Batch Finish Application & Subconjuntos Flows", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useViewerStore.getState().resetViewerState();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates subconjunto 'Tampo' with 3 selected parts and applies finish in batch on ModelsPartsPage", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    const finish = makeAcabamento("acab-1");
    let pecas: PecaResponse[] = [
      makePeca("p-1", { rotulo_exibicao: "Tampo Centro", ordem_exibicao: 0 }),
      makePeca("p-2", { rotulo_exibicao: "Tampo Aba Esq", ordem_exibicao: 1 }),
      makePeca("p-3", { rotulo_exibicao: "Tampo Aba Dir", ordem_exibicao: 2 }),
      makePeca("p-4", { rotulo_exibicao: "Base Metálica", ordem_exibicao: 3 }),
    ];
    let subconjuntos: SubconjuntoResponse[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/v1/modelos/mod-1/subconjuntos")) {
        if (method === "GET") {
          return jsonResponse({ items: subconjuntos, total: subconjuntos.length });
        }
        if (method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            nome: string;
            descricao?: string | null;
            peca_ids: string[];
          };
          const created: SubconjuntoResponse = {
            id: "sub-tampo",
            modelo_id: "mod-1",
            nome: body.nome,
            descricao: body.descricao ?? null,
            ordem_exibicao: 0,
            total_pecas: body.peca_ids.length,
            peca_ids: body.peca_ids,
            created_at: "2026-11-27T08:05:00Z",
            updated_at: "2026-11-27T08:05:00Z",
          };
          subconjuntos = [created];
          pecas = pecas.map((p) =>
            body.peca_ids.includes(p.id)
              ? { ...p, subconjunto_id: created.id, subconjunto_nome: created.nome }
              : p,
          );
          return jsonResponse(created, 201);
        }
      }

      if (url === "/api/v1/modelos/mod-1/pecas/atributos/lote" && method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          peca_ids: string[];
          acabamento_id: string;
          sentido_veio?: "comprimento" | "largura" | "nao_aplica" | null;
        };
        const updatedPecas: PecaResponse[] = [];
        pecas = pecas.map((p) => {
          if (!body.peca_ids.includes(p.id)) return p;
          const next: PecaResponse = {
            ...p,
            status_conciliacao: "ativa",
            usa_cor_padrao_cinza: false,
            atributos: {
              id: `attr-${p.id}`,
              peca_id: p.id,
              acabamento_id: finish.id,
              acabamento: finish,
              sentido_veio: body.sentido_veio ?? "comprimento",
              angulo_veio_graus: null,
              sentido_trama: null,
              observacao_visual: null,
              updated_at: "2026-11-27T08:06:00Z",
            },
          };
          updatedPecas.push(next);
          return next;
        });
        return jsonResponse({
          total_atualizadas: updatedPecas.length,
          pecas: updatedPecas,
        });
      }

      if (url.startsWith("/api/v1/modelos/mod-1/pecas")) {
        return jsonResponse({ items: pecas, total: pecas.length });
      }
      if (url.startsWith("/api/v1/modelos/mod-1")) {
        return jsonResponse({ modelo, pecas });
      }
      if (url.startsWith("/api/v1/modelos")) {
        return jsonResponse({ items: [modelo], total: 1, limit: 20, offset: 0 });
      }
      if (url.startsWith("/api/v1/acabamentos")) {
        return jsonResponse({ items: [finish], total: 1, limit: 500, offset: 0 });
      }
      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<ModelsPartsPage />, ["/modelos?modeloId=mod-1"]);

    await screen.findByText("Tampo Centro");

    // Multi-select the 3 Tampo parts via row checkboxes
    await user.click(screen.getByLabelText("Selecionar peça Tampo Centro"));
    await user.click(screen.getByLabelText("Selecionar peça Tampo Aba Esq"));
    await user.click(screen.getByLabelText("Selecionar peça Tampo Aba Dir"));

    const toolbar = await screen.findByRole("toolbar", {
      name: /Ações em lote para peças selecionadas/i,
    });
    expect(toolbar).toHaveTextContent("3 peças selecionadas");

    // Create subconjunto "Tampo" from toolbar
    await user.click(within(toolbar).getByRole("button", { name: /Criar Subconjunto/i }));
    const subDialog = await screen.findByRole("dialog");
    await user.type(within(subDialog).getByLabelText(/Nome do Subconjunto/i), "Tampo");
    await user.click(within(subDialog).getByRole("button", { name: /^Criar Subconjunto$/i }));

    await waitFor(() => {
      expect(subconjuntos).toHaveLength(1);
      expect(subconjuntos[0].nome).toBe("Tampo");
      expect(subconjuntos[0].total_pecas).toBe(3);
    });

    // Apply finish in batch to the 3 selected parts
    await user.click(
      within(toolbar).getByRole("button", { name: /Aplicar Acabamento em Lote/i }),
    );
    const batchDialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(batchDialog).getByLabelText(/Acabamento do Catálogo/i),
      finish.id,
    );
    await user.click(
      within(batchDialog).getByRole("button", { name: /Aplicar em 3 peças/i }),
    );

    await waitFor(() => {
      expect(pecas.slice(0, 3).every((p) => p.atributos?.acabamento_id === finish.id)).toBe(true);
      expect(pecas[3].atributos).toBeNull();
    });
  });

  it("applies a catalog finish in batch to a subconjunto directly from FinishesPage", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    const lacaFinish = makeAcabamento("acab-laca", {
      codigo_acabamento: "LAC-OFFWHITE",
      categoria: "laca",
      descricao: "Laca Off-White",
      cor_hex: "#F4F1EA",
      codigo_lamina: null,
      cor_codigo: "L-01",
      brilho: "acetinado",
    });
    const pecas: PecaResponse[] = [
      makePeca("p-1", {
        rotulo_exibicao: "Tampo 1",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
      }),
      makePeca("p-2", {
        rotulo_exibicao: "Tampo 2",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
      }),
      makePeca("p-3", {
        rotulo_exibicao: "Tampo 3",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
      }),
    ];
    const subconjunto: SubconjuntoResponse = {
      id: "sub-1",
      modelo_id: "mod-1",
      nome: "Tampo",
      descricao: null,
      ordem_exibicao: 0,
      total_pecas: 3,
      peca_ids: ["p-1", "p-2", "p-3"],
      created_at: "2026-11-27T08:00:00Z",
      updated_at: "2026-11-27T08:00:00Z",
    };

    let appliedCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/v1/acabamentos")) {
        return jsonResponse({ items: [lacaFinish], total: 1, limit: 500, offset: 0 });
      }
      if (url.startsWith("/api/v1/modelos/mod-1/subconjuntos")) {
        return jsonResponse({ items: [subconjunto], total: 1 });
      }
      if (url === "/api/v1/modelos/mod-1/pecas/atributos/lote" && method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { peca_ids: string[] };
        appliedCount = body.peca_ids.length;
        return jsonResponse({
          total_atualizadas: appliedCount,
          pecas: pecas.map((p) => ({ ...p, status_conciliacao: "ativa" })),
        });
      }
      if (url.startsWith("/api/v1/modelos/mod-1/pecas")) {
        return jsonResponse({ items: pecas, total: pecas.length });
      }
      if (url.startsWith("/api/v1/modelos")) {
        return jsonResponse({ items: [modelo], total: 1, limit: 100, offset: 0 });
      }
      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<FinishesPage />, ["/acabamentos"]);

    const applyRowBtn = await screen.findByRole("button", {
      name: /Aplicar acabamento LAC-OFFWHITE em lote/i,
    });
    await user.click(applyRowBtn);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Tampo")).toBeInTheDocument();

    // Check subconjunto 'Tampo' checkbox to select all 3 parts at once
    await user.click(within(dialog).getByLabelText("Selecionar subconjunto Tampo"));
    await user.click(
      within(dialog).getByRole("button", { name: /Aplicar em 3 peças/i }),
    );

    await waitFor(() => {
      expect(appliedCount).toBe(3);
    });
  });

  it("groups parts by subconjunto in ViewerPage and shows Subconjunto in PartInspectorPanel", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    const pecas: PecaResponse[] = [
      makePeca("p-1", {
        rotulo_exibicao: "Tampo Lâmina 1",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
        status_conciliacao: "ativa",
      }),
      makePeca("p-2", {
        rotulo_exibicao: "Tampo Lâmina 2",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
        status_conciliacao: "ativa",
      }),
      makePeca("p-3", {
        rotulo_exibicao: "Tampo Lâmina 3",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
        status_conciliacao: "ativa",
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/modelos/mod-1")) {
        return jsonResponse({ modelo, pecas });
      }
      if (url.includes("/api/v1/modelos")) {
        return jsonResponse({ items: [modelo], total: 1, limit: 100, offset: 0 });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<ViewerPage />, ["/?modeloId=mod-1"]);

    await screen.findByText("Tampo Lâmina 1");
    expect(
      screen.getByLabelText(/Agrupar por subconjunto/i),
    ).toBeChecked();
    expect(
      screen.getByRole("region", { name: "Subconjunto Tampo" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Tampo Lâmina 1/i }));
    expect(screen.getByText("Tampo (3 peças)")).toBeInTheDocument();
  });

  it("enables Subconjuntos explode mode in ViewerPage when model has multiple distinct groups", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    const pecas: PecaResponse[] = [
      makePeca("p-1", {
        rotulo_exibicao: "Tampo Lâmina 1",
        subconjunto_id: "sub-1",
        subconjunto_nome: "Tampo",
        status_conciliacao: "ativa",
      }),
      makePeca("p-2", {
        rotulo_exibicao: "Base Metálica",
        subconjunto_id: "sub-2",
        subconjunto_nome: "Base",
        status_conciliacao: "ativa",
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/modelos/mod-1")) {
        return jsonResponse({ modelo, pecas });
      }
      if (url.includes("/api/v1/modelos")) {
        return jsonResponse({ items: [modelo], total: 1, limit: 100, offset: 0 });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<ViewerPage />, ["/?modeloId=mod-1"]);

    await screen.findByText("Tampo Lâmina 1");
    await user.click(screen.getByRole("button", { name: /^Explodir$/i }));

    const panel = screen.getByTestId("explode-control-panel");
    const subconjuntosBtn = within(panel).getByRole("button", {
      name: "Subconjuntos",
    });
    expect(subconjuntosBtn).toBeEnabled();
    await user.click(subconjuntosBtn);
    expect(useViewerStore.getState().explodeMode).toBe("subconjunto");
  });
});
