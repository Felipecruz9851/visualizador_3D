import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AcabamentoListResponse,
  AcabamentoResponse,
  ModeloListResponse,
  PecaListResponse,
  PecaResponse,
  SubconjuntoListResponse,
} from "../api/types";
import { BatchFinishModal } from "../components/finishes/BatchFinishModal";
import { PartInspectorPanel } from "../components/viewer/PartInspectorPanel";
import { FinishesPage } from "../pages/FinishesPage";
import { useViewerStore } from "../store/useViewerStore";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeUsdzAcabamento(overrides: Partial<AcabamentoResponse> = {}): AcabamentoResponse {
  return {
    id: "acab-usdz-1",
    codigo_acabamento: "MAD-USDZ-01",
    categoria: "madeira",
    descricao: "Carvalho PBR USDZ",
    cor_hex: "#A0643C",
    codigo_lamina: "LAM-USDZ-01",
    cor_codigo: null,
    brilho: null,
    textura: null,
    codigo_tecido: null,
    parametros_visuais: null,
    possui_material_usdz: true,
    material_usdz_nome_original: "carvalho.usdz",
    material_usdz_tamanho_bytes: 2048,
    material_usdz_versao: 1,
    material_preview_url: "/api/v1/acabamentos/acab-usdz-1/material-assets/preview.png?v=1&h=abcd1234",
    material_pbr: {
      shader_type: "UsdPreviewSurface",
      material_name: "CarvalhoMat",
      tile_width_mm: 1000,
      tile_height_mm: 1000,
      default_scale_u: 1,
      default_scale_v: 1,
      default_rotation_graus: 0,
      scalars: { diffuse_hex: "#A0643C", roughness: 0.45 },
      maps: {
        map: {
          url: "/api/v1/acabamentos/acab-usdz-1/material-assets/map.png?v=1&h=abcd1234",
          mime_type: "image/png",
          width: 256,
          height: 256,
          color_space: "srgb",
          wrap_s: "repeat",
          wrap_t: "repeat",
        },
      },
      warnings: [],
    },
    pecas_vinculadas_count: 0,
    created_at: "2026-11-27T13:00:00Z",
    updated_at: "2026-11-27T13:00:00Z",
    ...overrides,
  };
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

describe("USDZ Material Upload & Per-Part UV Controls", () => {
  beforeEach(() => {
    useViewerStore.getState().resetViewerState();
    vi.restoreAllMocks();
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.open = false;
      };
    }
  });

  it("uploads a .usdz file during finish creation and renders the USDZ badge in the catalog", async () => {
    const user = userEvent.setup();
    let storedItems: AcabamentoResponse[] = [];
    let capturedCreateBody: Record<string, unknown> | null = null;
    const usdzCreated = makeUsdzAcabamento({ rotacao_padrao_graus: 90 });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();

        if (url.startsWith("/api/v1/acabamentos") && method === "GET") {
          const payload: AcabamentoListResponse = {
            items: storedItems,
            total: storedItems.length,
            limit: 100,
            offset: 0,
          };
          return jsonResponse(payload);
        }
        if (url === "/api/v1/acabamentos" && method === "POST") {
          capturedCreateBody = JSON.parse(String(init?.body));
          const plain = makeUsdzAcabamento({
            rotacao_padrao_graus: 90,
            possui_material_usdz: false,
            material_preview_url: null,
            material_pbr: null,
          });
          storedItems = [plain];
          return jsonResponse(plain, 201);
        }
        if (url === "/api/v1/acabamentos/acab-usdz-1/material-usdz" && method === "PUT") {
          storedItems = [usdzCreated];
          return jsonResponse(usdzCreated, 200);
        }
        return jsonResponse({ error_code: "NOT_FOUND", message: "Not found" }, 404);
      });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <FinishesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText(/Nenhum acabamento encontrado/i);

    await user.type(screen.getByLabelText(/Código do Acabamento/i), "MAD-USDZ-01");
    await user.type(screen.getByLabelText(/Descrição/i), "Carvalho PBR USDZ");
    await user.type(screen.getByLabelText(/Código da Lâmina/i), "LAM-USDZ-01");
    await user.click(screen.getByRole("button", { name: "90°" }));

    const fileInput = screen.getByLabelText(/Anexar arquivo \.usdz/i) as HTMLInputElement;
    const fakeUsdz = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "carvalho.usdz", {
      type: "model/vnd.usdz+zip",
    });
    await user.upload(fileInput, fakeUsdz);

    await user.click(screen.getByRole("button", { name: /Cadastrar Acabamento/i }));

    await waitFor(() => {
      expect(capturedCreateBody).toMatchObject({
        codigo_acabamento: "MAD-USDZ-01",
        rotacao_padrao_graus: 90,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/acabamentos/acab-usdz-1/material-usdz",
        expect.objectContaining({ method: "PUT" }),
      );
    });

    expect(await screen.findByText("USDZ")).toBeInTheDocument();
    expect(screen.getByText("Rot. 90°")).toBeInTheDocument();
  });

  it("updates uvPreviewOverrides live in PartInspectorPanel and persists scale/rotation", async () => {
    const user = userEvent.setup();
    const usdzAcab = makeUsdzAcabamento({ rotacao_padrao_graus: 90 });
    const peca: PecaResponse = {
      id: "peca-uv-1",
      modelo_id: "mod-1",
      node_name_3d: "Tampo",
      node_path_3d: "Cena/Tampo",
      rotulo_exibicao: "Tampo Principal",
      codigo_peca_externo: null,
      dim_x: 1200,
      dim_y: 30,
      dim_z: 600,
      tem_material_glb: true,
      usa_cor_padrao_cinza: false,
      cor_padrao_hex: "#9CA3AF",
      visivel_padrao: true,
      status_conciliacao: "ativa",
      observacoes: null,
      ordem_exibicao: 0,
      atributos: {
        id: "atr-1",
        peca_id: "peca-uv-1",
        acabamento_id: usdzAcab.id,
        acabamento: usdzAcab,
        sentido_veio: "comprimento",
        angulo_veio_graus: 0,
        sentido_trama: null,
        escala_textura_u: 1,
        escala_textura_v: 1,
        rotacao_textura_graus: 0,
        usar_projecao_planar: false,
        observacao_visual: null,
        updated_at: "2026-11-27T13:00:00Z",
      },
      created_at: "2026-11-27T13:00:00Z",
      updated_at: "2026-11-27T13:00:00Z",
    };

    let capturedPutBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/v1/pecas/peca-uv-1/atributos" && init?.method === "PUT") {
        capturedPutBody = JSON.parse(String(init.body));
        return jsonResponse({
          ...peca,
          atributos: {
            ...peca.atributos!,
            ...(capturedPutBody as object),
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <PartInspectorPanel modeloId="mod-1" selectedPeca={peca} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Base material: 90°/i)).toBeInTheDocument();

    const scaleUInput = screen.getByLabelText("Escala U") as HTMLInputElement;
    await user.clear(scaleUInput);
    await user.type(scaleUInput, "2.5");
    await user.click(screen.getByRole("button", { name: "90°" }));

    const preview = useViewerStore.getState().uvPreviewOverrides["peca-uv-1"];
    expect(preview).toEqual({
      escala_textura_u: 2.5,
      escala_textura_v: 2.5,
      rotacao_textura_graus: 90,
      usar_projecao_planar: false,
    });

    await user.click(screen.getByRole("button", { name: /Salvar Ajuste/i }));

    await waitFor(() => {
      expect(capturedPutBody).toMatchObject({
        acabamento_id: "acab-usdz-1",
        escala_textura_u: 2.5,
        escala_textura_v: 2.5,
        rotacao_textura_graus: 90,
        usar_projecao_planar: false,
      });
    });
  });

  it("applies UV scale and rotation in BatchFinishModal", async () => {
    const user = userEvent.setup();
    const usdzAcab = makeUsdzAcabamento();
    let capturedBatchBody: Record<string, unknown> | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/v1/modelos?") || url === "/api/v1/modelos") {
        const res: ModeloListResponse = {
          items: [
            {
              id: "mod-1",
              cod_modelo: "MOD-01",
              nome: "Mesa",
              descricao: null,
              codigo_produto_externo: null,
              unidade_medida: "mm",
              glb_nome_original: "mesa.glb",
              glb_tamanho_bytes: 1024,
              glb_sha256: "a".repeat(64),
              glb_versao: 1,
              glb_download_url: "/api/v1/modelos/mod-1/glb",
              total_pecas: 1,
              pecas_pendentes_revisao: 0,
              pecas_ausentes_no_3d: 0,
              created_at: "2026-11-27T00:00:00Z",
              updated_at: "2026-11-27T00:00:00Z",
            },
          ],
          total: 1,
          limit: 100,
          offset: 0,
        };
        return jsonResponse(res);
      }
      if (url.startsWith("/api/v1/modelos/mod-1/pecas?")) {
        const res: PecaListResponse = {
          items: [
            {
              id: "p-1",
              modelo_id: "mod-1",
              node_name_3d: "Tampo",
              node_path_3d: "Tampo",
              rotulo_exibicao: "Tampo",
              codigo_peca_externo: null,
              dim_x: 1000,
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
              created_at: "2026-11-27T00:00:00Z",
              updated_at: "2026-11-27T00:00:00Z",
            },
          ],
          total: 1,
        };
        return jsonResponse(res);
      }
      if (url === "/api/v1/modelos/mod-1/subconjuntos") {
        const res: SubconjuntoListResponse = { items: [], total: 0 };
        return jsonResponse(res);
      }
      if (url.startsWith("/api/v1/acabamentos")) {
        const res: AcabamentoListResponse = {
          items: [usdzAcab],
          total: 1,
          limit: 500,
          offset: 0,
        };
        return jsonResponse(res);
      }
      if (url === "/api/v1/modelos/mod-1/pecas/atributos/lote" && init?.method === "PUT") {
        capturedBatchBody = JSON.parse(String(init.body));
        return jsonResponse({ total_atualizadas: 1, pecas: [] });
      }
      return jsonResponse({}, 404);
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <BatchFinishModal
          isOpen
          initialAcabamentoId="acab-usdz-1"
          initialPecaIds={["p-1"]}
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const scaleU = await screen.findByLabelText("Escala U");
    await user.clear(scaleU);
    await user.type(scaleU, "3");
    const rotInput = screen.getByLabelText("Rotação (°)");
    await user.clear(rotInput);
    await user.type(rotInput, "45");

    await user.click(screen.getByRole("button", { name: /Aplicar em 1 peça/i }));

    await waitFor(() => {
      expect(capturedBatchBody).toMatchObject({
        peca_ids: ["p-1"],
        acabamento_id: "acab-usdz-1",
        escala_textura_u: 3,
        escala_textura_v: 3,
        rotacao_textura_graus: 45,
      });
    });
  });
});
