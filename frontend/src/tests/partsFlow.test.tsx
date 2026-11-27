import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AcabamentoResponse,
  ConciliacaoResumo,
  ModeloResponse,
  PecaResponse,
} from "../api/types";
import { ReconciliationBanner } from "../components/models/ReconciliationBanner";
import { FinishesPage } from "../pages/FinishesPage";
import { ModelsPartsPage } from "../pages/ModelsPartsPage";

function makeModelo(overrides: Partial<ModeloResponse> = {}): ModeloResponse {
  return {
    id: "mod-1",
    cod_modelo: "MOD-204",
    nome: "Mesa Studio",
    descricao: "Mesa de jantar em madeira maciça",
    codigo_produto_externo: "ERP-204",
    unidade_medida: "mm",
    glb_nome_original: "mesa_v1.glb",
    glb_tamanho_bytes: 2048,
    glb_sha256: "a".repeat(64),
    glb_versao: 1,
    glb_download_url: "/api/v1/modelos/mod-1/glb",
    total_pecas: 3,
    pecas_pendentes_revisao: 1,
    pecas_ausentes_no_3d: 1,
    created_at: "2026-11-26T10:00:00Z",
    updated_at: "2026-11-26T10:00:00Z",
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
    dim_y: 40,
    dim_z: 800,
    tem_material_glb: false,
    usa_cor_padrao_cinza: true,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: null,
    created_at: "2026-11-26T10:00:00Z",
    updated_at: "2026-11-26T10:00:00Z",
    ...overrides,
  };
}

function makeAcabamento(
  id: string,
  overrides: Partial<AcabamentoResponse> = {},
): AcabamentoResponse {
  return {
    id,
    codigo_acabamento: "MAD-CARV-01",
    categoria: "madeira",
    descricao: "Carvalho Natural",
    cor_hex: "#8C6239",
    codigo_lamina: "LAM-CARV",
    cor_codigo: null,
    brilho: null,
    textura: null,
    codigo_tecido: null,
    parametros_visuais: null,
    pecas_vinculadas_count: 0,
    created_at: "2026-11-26T10:00:00Z",
    updated_at: "2026-11-26T10:00:00Z",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderWithProviders(
  ui: React.ReactElement,
  initialEntries: string[] = ["/modelos"],
) {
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

describe("Screen 2 (ModelsPartsPage) & Screen 3 (FinishesPage) Flows", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders ReconciliationBanner for active reconciliation and idempotent SHA-256 skip", () => {
    const activeResumo: ConciliacaoResumo = {
      idempotente: false,
      versao_anterior: 1,
      versao_nova: 2,
      glb_sha256: "b".repeat(64),
      mantidas: 4,
      novas_pendente_revisao: 2,
      ausentes_no_3d: 1,
      reaparecidas_pendente_revisao: 1,
      ignoradas_preservadas: 3,
      logicas_preservadas: 2,
    };

    const { rerender } = render(
      <ReconciliationBanner conciliacao={activeResumo} codModelo="MOD-204" />,
    );

    expect(
      screen.getByText(/Conciliação concluída · v1 → v2/i),
    ).toBeInTheDocument();
    const banner = screen.getByTestId("reconciliation-banner");
    expect(banner).toHaveTextContent("Mantidas:4");
    expect(banner).toHaveTextContent("Novas (pendente revisão):2");
    expect(banner).toHaveTextContent("Ausentes no 3D:1");
    expect(banner).toHaveTextContent("Reaparecidas (pendente revisão):1");
    expect(banner).toHaveTextContent("Ignoradas preservadas:3");
    expect(banner).toHaveTextContent("Lógicas preservadas:2");

    rerender(
      <ReconciliationBanner
        conciliacao={{ ...activeResumo, idempotente: true, versao_nova: 1 }}
        codModelo="MOD-204"
      />,
    );

    expect(
      screen.getByText(/Arquivo idêntico \(SHA-256\) — nenhuma alteração aplicada/i),
    ).toBeInTheDocument();
  });

  it("supports ?novo=1 model upload, Substituir GLB label (no Sincronizar GLB), and reconciliation flow", async () => {
    const user = userEvent.setup();
    const mod1 = makeModelo();
    let modelos = [mod1];
    const pecasMod1 = [
      makePeca("p-1", {
        rotulo_exibicao: "Tampo Superior",
        status_conciliacao: "ativa",
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/v1/modelos?") || url === "/api/v1/modelos") {
        if (method === "GET") {
          return jsonResponse({ items: modelos, total: modelos.length, limit: 20, offset: 0 });
        }
        if (method === "POST") {
          const newMod = makeModelo({
            id: "mod-2",
            cod_modelo: "MOD-300",
            nome: "Aparador Linho",
            unidade_medida: "mm",
          });
          modelos = [newMod, ...modelos];
          return jsonResponse({ modelo: newMod, pecas: [] }, 201);
        }
      }

      if (url.startsWith("/api/v1/modelos/mod-1/pecas")) {
        return jsonResponse({ items: pecasMod1, total: pecasMod1.length });
      }
      if (url.startsWith("/api/v1/modelos/mod-2/pecas")) {
        return jsonResponse({ items: [], total: 0 });
      }
      if (url.startsWith("/api/v1/modelos/mod-1/glb") && method === "PUT") {
        const updatedMod = makeModelo({
          glb_versao: 2,
          glb_sha256: "c".repeat(64),
        });
        modelos = [updatedMod];
        return jsonResponse({
          modelo: updatedMod,
          conciliacao: {
            idempotente: false,
            versao_anterior: 1,
            versao_nova: 2,
            glb_sha256: "c".repeat(64),
            mantidas: 1,
            novas_pendente_revisao: 2,
            ausentes_no_3d: 0,
            reaparecidas_pendente_revisao: 0,
            ignoradas_preservadas: 0,
            logicas_preservadas: 1,
          },
          pecas: pecasMod1,
        });
      }
      if (url.startsWith("/api/v1/modelos/mod-1")) {
        return jsonResponse({
          modelo: modelos.find((m) => m.id === "mod-1") ?? mod1,
          pecas: pecasMod1,
        });
      }
      if (url.startsWith("/api/v1/modelos/mod-2")) {
        return jsonResponse({
          modelo: modelos.find((m) => m.id === "mod-2") ?? modelos[0],
          pecas: [],
        });
      }
      if (url.startsWith("/api/v1/acabamentos")) {
        return jsonResponse({ items: [], total: 0, limit: 500, offset: 0 });
      }
      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1) Render with ?novo=1 -> dialog opens with default unit 'mm'
    renderWithProviders(<ModelsPartsPage />, ["/modelos?novo=1"]);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(screen.queryByText(/Sincronizar GLB/i)).not.toBeInTheDocument();

    const mmBtn = within(dialog).getByRole("button", { name: "mm" });
    expect(mmBtn).toHaveAttribute("aria-pressed", "true");

    await user.type(within(dialog).getByLabelText(/Código do Modelo/i), "MOD-300");
    await user.type(within(dialog).getByLabelText(/Nome do Modelo/i), "Aparador Linho");

    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const fakeGlb = new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], "aparador.glb", {
      type: "model/gltf-binary",
    });
    await user.upload(fileInput, fakeGlb);
    await user.click(within(dialog).getByRole("button", { name: /Cadastrar Modelo/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 2) Select mod-1 and verify "Substituir GLB" action + ReconciliationBanner
    await user.click(screen.getByText("Mesa Studio"));

    const replaceBtn = await screen.findByRole("button", { name: "Substituir GLB" });
    expect(replaceBtn).toBeInTheDocument();
    expect(screen.queryByText(/Sincronizar GLB/i)).not.toBeInTheDocument();

    const editFileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const v2Glb = new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02])], "mesa_v2.glb", {
      type: "model/gltf-binary",
    });
    await user.upload(editFileInput, v2Glb);
    await user.click(replaceBtn);

    const banner = await screen.findByTestId("reconciliation-banner");
    expect(banner).toHaveTextContent("Conciliação concluída · v1 → v2");
    expect(banner).toHaveTextContent("Novas (pendente revisão):2");
  });

  it("handles Aprovar (Ativa), Converter em Peça Lógica, and 400 INVALID_STATE_TRANSITION recovery on PartsDataTable", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    let pecas: PecaResponse[] = [
      makePeca("p-pend", {
        rotulo_exibicao: "Travessa Nova",
        node_name_3d: "Mesh_Travessa",
        status_conciliacao: "pendente_revisao",
      }),
      makePeca("p-aus", {
        rotulo_exibicao: "Suporte Removido",
        node_name_3d: "Mesh_Suporte",
        status_conciliacao: "ausente_no_3d",
      }),
      makePeca("p-ign", {
        rotulo_exibicao: "Nó Auxiliar Antigo",
        node_name_3d: "Mesh_Aux_Antigo",
        status_conciliacao: "ignorada",
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/v1/modelos/mod-1/pecas")) {
        const parsedUrl = new URL(url, "http://localhost");
        const statusParam = parsedUrl.searchParams.get("status");
        const includeIgnored =
          parsedUrl.searchParams.get("incluir_ignoradas") !== "false";

        const filtered = pecas.filter((p) => {
          if (statusParam) return p.status_conciliacao === statusParam;
          if (!includeIgnored && p.status_conciliacao === "ignorada") return false;
          return true;
        });
        return jsonResponse({ items: filtered, total: filtered.length });
      }

      if (url.startsWith("/api/v1/modelos/mod-1")) {
        return jsonResponse({ modelo, pecas });
      }
      if (url.startsWith("/api/v1/modelos")) {
        return jsonResponse({ items: [modelo], total: 1, limit: 20, offset: 0 });
      }
      if (url.startsWith("/api/v1/acabamentos")) {
        return jsonResponse({ items: [], total: 0, limit: 500, offset: 0 });
      }

      if (url.startsWith("/api/v1/pecas/") && method === "PATCH") {
        const pecaId = url.split("/").pop()!;
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          node_name_3d?: string | null;
          status_conciliacao?: "ativa" | "ignorada";
        };
        const target = pecas.find((p) => p.id === pecaId)!;

        // Simulate 400 INVALID_STATE_TRANSITION when restoring p-ign without node_name_3d: null
        if (
          target.id === "p-ign" &&
          target.status_conciliacao === "ignorada" &&
          body.status_conciliacao === "ativa" &&
          body.node_name_3d === undefined
        ) {
          return jsonResponse(
            {
              error_code: "INVALID_STATE_TRANSITION",
              message:
                "Nó 'Mesh_Aux_Antigo' não existe no .glb ativo. Converta em peça lógica para reativar.",
              details: [],
              timestamp: "2026-11-26T10:00:00Z",
            },
            400,
          );
        }

        const updated: PecaResponse = {
          ...target,
          node_name_3d:
            body.node_name_3d === null ? null : target.node_name_3d,
          status_conciliacao:
            body.status_conciliacao ?? target.status_conciliacao,
        };
        pecas = pecas.map((p) => (p.id === pecaId ? updated : p));
        return jsonResponse(updated);
      }

      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<ModelsPartsPage />, ["/modelos?modeloId=mod-1"]);

    // Ignoradas hidden by default (Q1)
    await screen.findByText("Travessa Nova");
    expect(screen.queryByText("Nó Auxiliar Antigo")).not.toBeInTheDocument();

    // 1) Approve pendente_revisao -> ativa
    await user.click(screen.getByRole("button", { name: /Aprovar \(Ativa\)/i }));
    await waitFor(() => {
      expect(pecas.find((p) => p.id === "p-pend")?.status_conciliacao).toBe("ativa");
    });

    // 2) Convert ausente_no_3d -> logical part
    await user.click(
      screen.getByRole("button", { name: /Converter em Peça Lógica/i }),
    );
    await waitFor(() => {
      const converted = pecas.find((p) => p.id === "p-aus");
      expect(converted?.node_name_3d).toBeNull();
      expect(converted?.status_conciliacao).toBe("ativa");
    });

    // 3) Toggle "Incluir ignoradas", attempt "Restaurar (Ativa)" -> 400 INVALID_STATE_TRANSITION banner -> 1-click convert
    await user.click(screen.getByLabelText(/Incluir ignoradas/i));
    await screen.findByText("Nó Auxiliar Antigo");

    await user.click(screen.getByRole("button", { name: /Restaurar \(Ativa\)/i }));

    const alertBanner = await screen.findByRole("alert");
    expect(alertBanner).toHaveTextContent(/não existe no \.glb ativo/i);

    // Click the inline recovery CTA inside the alert banner
    await user.click(
      within(alertBanner).getByRole("button", {
        name: /Converter em Peça Lógica/i,
      }),
    );

    await waitFor(() => {
      const restored = pecas.find((p) => p.id === "p-ign");
      expect(restored?.node_name_3d).toBeNull();
      expect(restored?.status_conciliacao).toBe("ativa");
    });
  });

  it("auto-opens part editor from ?modeloId=&pecaId=, guards dim_* on geometric parts, and assigns/removes wood finish", async () => {
    const user = userEvent.setup();
    const modelo = makeModelo();
    const woodFinish = makeAcabamento("acab-1");
    let pecas: PecaResponse[] = [
      makePeca("p-geo", {
        rotulo_exibicao: "Lateral Direita",
        node_name_3d: "Mesh_Lateral",
        status_conciliacao: "pendente_revisao",
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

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
        return jsonResponse({ items: [woodFinish], total: 1, limit: 500, offset: 0 });
      }
      if (url === "/api/v1/pecas/p-geo" && method === "GET") {
        return jsonResponse(pecas[0]);
      }
      if (url === "/api/v1/pecas/p-geo/atributos" && method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        pecas = [
          {
            ...pecas[0],
            status_conciliacao: "ativa",
            usa_cor_padrao_cinza: false,
            atributos: {
              id: "attr-1",
              peca_id: "p-geo",
              acabamento_id: body.acabamento_id,
              acabamento: woodFinish,
              sentido_veio: body.sentido_veio,
              angulo_veio_graus: body.angulo_veio_graus ?? null,
              sentido_trama: null,
              observacao_visual: body.observacao_visual ?? null,
              updated_at: "2026-11-26T10:05:00Z",
            },
          },
        ];
        return jsonResponse(pecas[0]);
      }
      if (url === "/api/v1/pecas/p-geo/atributos" && method === "DELETE") {
        pecas = [{ ...pecas[0], atributos: null, usa_cor_padrao_cinza: true }];
        return jsonResponse(pecas[0]);
      }
      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(
      <ModelsPartsPage />,
      ["/modelos?modeloId=mod-1&pecaId=p-geo"],
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Editar Peça · Lateral Direita/i)).toBeInTheDocument();

    // Geometric part dimensions must be disabled (readonly)
    expect(within(dialog).getByLabelText(/Largura \(mm\)/i)).toBeDisabled();

    // Select wood finish and set grain direction
    await user.selectOptions(
      within(dialog).getByLabelText(/Acabamento do Catálogo/i),
      "acab-1",
    );
    await user.selectOptions(
      within(dialog).getByLabelText(/Sentido do Veio/i),
      "largura",
    );
    await user.click(
      within(dialog).getByRole("button", { name: /Salvar Acabamento/i }),
    );

    await waitFor(() => {
      expect(pecas[0].atributos?.sentido_veio).toBe("largura");
      expect(pecas[0].status_conciliacao).toBe("ativa");
    });

    // Remove finish binding
    await user.click(
      within(dialog).getByRole("button", { name: /Remover Acabamento/i }),
    );
    await waitFor(() => {
      expect(pecas[0].atributos).toBeNull();
    });
  });

  it("supports discriminated finish CRUD, immutable categoria on edit, and 409 ACABAMENTO_IN_USE with pecas_vinculadas_count on FinishesPage", async () => {
    const user = userEvent.setup();
    let finishes: AcabamentoResponse[] = [
      makeAcabamento("acab-stale", {
        codigo_acabamento: "LAC-FENDI",
        categoria: "laca",
        descricao: "Laca Fendi Acetinada",
        cor_hex: "#C5BEB3",
        codigo_lamina: null,
        cor_codigo: "FENDI-04",
        brilho: "acetinado",
        pecas_vinculadas_count: 0,
      }),
      makeAcabamento("acab-used", {
        codigo_acabamento: "MAD-NOG",
        categoria: "madeira",
        descricao: "Nogueira Escura",
        cor_hex: "#5C4033",
        codigo_lamina: "LAM-NOG",
        pecas_vinculadas_count: 2,
      }),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/v1/acabamentos?") || url === "/api/v1/acabamentos") {
        if (method === "GET") {
          return jsonResponse({
            items: finishes,
            total: finishes.length,
            limit: 100,
            offset: 0,
          });
        }
        if (method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}"));
          const created = makeAcabamento("acab-new", {
            ...body,
            pecas_vinculadas_count: 0,
          });
          finishes = [...finishes, created];
          return jsonResponse(created, 201);
        }
      }

      if (url === "/api/v1/acabamentos/acab-stale" && method === "DELETE") {
        return jsonResponse(
          {
            error_code: "ACABAMENTO_IN_USE",
            message: "Não é possível excluir acabamento vinculado a peças ativas.",
            details: [{ pecas_vinculadas_count: 4 }],
            timestamp: "2026-11-26T10:10:00Z",
          },
          409,
        );
      }

      return jsonResponse({ error_code: "NOT_FOUND", message: "Not found", timestamp: "" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<FinishesPage />, ["/acabamentos"]);

    // Verify NO "Sincronizar GLB" button exists on Screen 3
    expect(screen.queryByText(/Sincronizar GLB/i)).not.toBeInTheDocument();

    // Wait for list
    await screen.findByText("LAC-FENDI");

    // In-use finish has disabled delete button in table
    expect(
      screen.getByRole("button", { name: /Excluir acabamento MAD-NOG/i }),
    ).toBeDisabled();

    // Create new discriminated "tecido" finish
    await user.selectOptions(screen.getByLabelText(/^Categoria/i), "tecido");
    await user.type(screen.getByLabelText(/Código do Acabamento/i), "TEC-LINHO-01");
    await user.type(screen.getByLabelText(/^Descrição/i), "Linho Cru Natural");
    await user.type(screen.getByLabelText(/Código do Tecido/i), "LINHO-CRU");
    await user.click(
      screen.getByRole("button", { name: /Cadastrar Acabamento/i }),
    );

    await waitFor(() => {
      expect(finishes.some((f) => f.codigo_acabamento === "TEC-LINHO-01")).toBe(
        true,
      );
    });

    // Select LAC-FENDI to edit: categoria must be disabled/immutable
    await user.click(
      screen.getByRole("button", { name: /Editar acabamento LAC-FENDI/i }),
    );
    expect(screen.getByLabelText(/^Categoria/i)).toBeDisabled();

    // Trigger delete on LAC-FENDI -> confirm dialog -> 409 ACABAMENTO_IN_USE shows exact count (4)
    await user.click(
      screen.getByRole("button", { name: /Excluir acabamento LAC-FENDI/i }),
    );
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: /Confirmar Exclusão/i }),
    );

    const alerts = await screen.findAllByRole("alert");
    expect(
      alerts.some((el) => /4 peças vinculadas/i.test(el.textContent ?? "")),
    ).toBe(true);
  });
});
