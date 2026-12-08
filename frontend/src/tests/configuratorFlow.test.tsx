import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AmbienteDetailResponse,
  AmbienteListResponse,
  ModeloListResponse,
  ModeloResponse,
} from "../api/types";
import { TopNavBar } from "../components/layout/TopNavBar";
import { ConfiguratorPage } from "../pages/ConfiguratorPage";
import { useConfiguratorStore } from "../store/useConfiguratorStore";

vi.mock("@react-three/fiber", async () => {
  const three = await import("three");
  return {
    Canvas: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="r3f-configurator-canvas-mock">{children ? null : null}</div>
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
  const mesh = new three.Mesh(
    new three.BoxGeometry(1.6, 0.8, 0.9),
    new three.MeshStandardMaterial(),
  );
  mesh.name = "Modulo";
  scene.add(mesh);

  const useGLTF = Object.assign(vi.fn(() => ({ scene })), {
    setDecoderPath: vi.fn(),
    preload: vi.fn(),
    clear: vi.fn(),
  });
  return {
    useGLTF,
    OrbitControls: () => null,
    OrthographicCamera: () => null,
    PerspectiveCamera: () => null,
    Environment: () => null,
    Lightformer: () => null,
  };
});

function makeModelo(): ModeloResponse {
  return {
    id: "mod-sofa",
    cod_modelo: "MOD-SOFA-45",
    nome: "Sofá Angular",
    descricao: null,
    codigo_produto_externo: null,
    unidade_medida: "cm",
    glb_nome_original: "sofa.glb",
    glb_tamanho_bytes: 2048,
    glb_sha256: "c".repeat(64),
    glb_versao: 1,
    glb_download_url: "/api/v1/modelos/mod-sofa/glb",
    contorno_poligono: {
      versao: 1,
      unidade: "m",
      origem: "centro_base",
      vertices: [
        { x: -0.8, z: -0.45 },
        { x: 0.4, z: -0.45 },
        { x: 0.8, z: -0.05 },
        { x: 0.8, z: 0.45 },
        { x: -0.8, z: 0.45 },
      ],
      arestas_snap_desabilitadas: [],
    },
    total_pecas: 1,
    pecas_pendentes_revisao: 0,
    pecas_ausentes_no_3d: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function renderConfiguratorApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/configurador"]}>
        <TopNavBar />
        <ConfiguratorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ConfiguratorPage & Navigation Split (Exibição × Configuração & Cadastro)", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    useConfiguratorStore.getState().resetNewScene();

    const modelo = makeModelo();
    let savedDetail: AmbienteDetailResponse | null = null;
    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/api/v1/modelos") && method === "GET") {
        const listPayload: ModeloListResponse = {
          items: [modelo],
          total: 1,
          limit: 200,
          offset: 0,
        };
        return new Response(JSON.stringify(listPayload), { status: 200 });
      }

      if (url.includes("/api/v1/ambientes/amb-1") && method === "GET" && savedDetail) {
        return new Response(JSON.stringify(savedDetail), { status: 200 });
      }

      if (url.includes("/api/v1/ambientes") && method === "GET") {
        const listAmb: AmbienteListResponse = {
          items: savedDetail ? [savedDetail.ambiente] : [],
          total: savedDetail ? 1 : 0,
          limit: 100,
          offset: 0,
        };
        return new Response(JSON.stringify(listAmb), { status: 200 });
      }

      if (url.endsWith("/api/v1/ambientes") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const created: AmbienteDetailResponse = {
          ambiente: {
            id: "amb-1",
            nome: body.nome,
            descricao: body.descricao ?? null,
            unidade_exibicao: body.unidade_exibicao ?? "cm",
            sala_config: body.sala_config,
            snap_config: body.snap_config,
            total_itens: (body.itens ?? []).length,
            created_at: "2026-12-08T08:00:00Z",
            updated_at: "2026-12-08T08:00:00Z",
          },
          itens: (body.itens ?? []).map((it: Record<string, unknown>, idx: number) => ({
            id: `item-${idx}`,
            ambiente_id: "amb-1",
            modelo_id: it.modelo_id,
            rotulo: it.rotulo ?? null,
            pos_x: it.pos_x ?? 0,
            pos_y: it.pos_y ?? 0,
            pos_z: it.pos_z ?? 0,
            rot_y_graus: it.rot_y_graus ?? 0,
            travado: Boolean(it.travado),
            ordem_exibicao: idx,
            created_at: "2026-12-08T08:00:00Z",
            updated_at: "2026-12-08T08:00:00Z",
          })),
        };
        savedDetail = created;
        return new Response(JSON.stringify(created), { status: 201 });
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders TopNavBar separated into Exibição and Configuração & Cadastro groups", async () => {
    renderConfiguratorApp();

    const exibicaoGroup = screen.getByTestId("nav-group-exibicao");
    const cadastroGroup = screen.getByTestId("nav-group-cadastro");

    expect(
      within(exibicaoGroup).getByRole("link", { name: "Visualizador 3D" }),
    ).toHaveAttribute("href", "/");
    expect(
      within(exibicaoGroup).getByRole("link", { name: "Configurador 3D" }),
    ).toHaveAttribute("href", "/configurador");

    expect(
      within(cadastroGroup).getByRole("link", { name: "Modelos & Peças" }),
    ).toHaveAttribute("href", "/modelos");
    expect(
      within(cadastroGroup).getByRole("link", { name: "Contornos & Snap" }),
    ).toHaveAttribute("href", "/contornos");
    expect(
      within(cadastroGroup).getByRole("link", {
        name: "Catálogo de Acabamentos",
      }),
    ).toHaveAttribute("href", "/acabamentos");
  });

  it("adds product, rotates, enables chamfered 45° room, supports undo/redo, and saves environment", async () => {
    const user = userEvent.setup();
    renderConfiguratorApp();

    await waitFor(() => {
      expect(screen.getByText("Sofá Angular")).toBeInTheDocument();
    });

    // Add model instance
    await user.click(screen.getByRole("button", { name: /Adicionar/i }));
    expect(useConfiguratorStore.getState().instances).toHaveLength(1);

    // Inspector shows contour link back to Cadastro (/contornos)
    const inspector = screen.getByRole("complementary", {
      name: /Inspetor do Produto Selecionado/i,
    });
    const contourLink = within(inspector).getByRole("link", {
      name: /Configurar contorno no Cadastro/i,
    });
    expect(contourLink).toHaveAttribute("href", "/contornos?modeloId=mod-sofa");

    // Rotate +45° via quick button
    await user.click(screen.getByRole("button", { name: "+45°" }));
    expect(useConfiguratorStore.getState().instances[0].rotYDeg).toBe(45);

    // Toggle Top Orthographic View and back to 3D Perspective
    const topBtn = screen.getByRole("button", { name: "Topo" });
    const view3dBtn = screen.getByRole("button", { name: "3D" });
    await user.click(topBtn);
    expect(useConfiguratorStore.getState().viewMode).toBe("top");
    expect(topBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(view3dBtn);
    expect(useConfiguratorStore.getState().viewMode).toBe("perspective");
    expect(view3dBtn).toHaveAttribute("aria-pressed", "true");

    // Undo restores 0°, Redo restores 45°
    await user.click(screen.getByRole("button", { name: /Desfazer/i }));
    expect(useConfiguratorStore.getState().instances[0].rotYDeg).toBe(0);
    await user.click(screen.getByRole("button", { name: /Refazer/i }));
    expect(useConfiguratorStore.getState().instances[0].rotYDeg).toBe(45);

    // Switch left tab to Ambiente and select Chanfrada 45°
    await user.click(screen.getByRole("button", { name: "Ambiente" }));
    await user.click(screen.getByRole("button", { name: /Chanfrada 45°/i }));
    expect(useConfiguratorStore.getState().salaConfig.modo).toBe("chanfrada");
    expect(useConfiguratorStore.getState().salaConfig.mostrar_paredes).toBe(true);
    expect(useConfiguratorStore.getState().salaConfig.paredes).toHaveLength(5);

    // Save As dialog -> POST /api/v1/ambientes
    await user.click(screen.getByRole("button", { name: /Salvar Como/i }));
    const nameInput = screen.getByLabelText(/Nome do Ambiente/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Showroom Chanfrado");
    await user.click(screen.getByRole("button", { name: /Confirmar/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Ambiente criado e salvo/i),
      ).toBeInTheDocument();
    });

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/v1/ambientes") &&
        (init?.method ?? "GET").toUpperCase() === "POST",
    );
    expect(postCall).toBeDefined();
    const sent = JSON.parse(String(postCall![1]?.body ?? "{}"));
    expect(sent.nome).toBe("Showroom Chanfrado");
    expect(sent.sala_config.modo).toBe("chanfrada");
    expect(sent.itens[0].rot_y_graus).toBe(45);
  });
});
