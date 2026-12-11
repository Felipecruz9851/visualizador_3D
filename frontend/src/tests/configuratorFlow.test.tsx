import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AcabamentoListResponse,
  AmbienteDetailResponse,
  AmbienteListResponse,
  ModeloComPecasResponse,
  ModeloListResponse,
  ModeloResponse,
  RegrasAcabamento,
  SubconjuntoListResponse,
} from "../api/types";
import { FloatingNavDock } from "../components/layout/FloatingNavDock";
import { ConfiguratorPage } from "../pages/ConfiguratorPage";
import { useConfiguratorStore } from "../store/useConfiguratorStore";
import { UNGROUPED_PARTS_GROUP_KEY } from "../three/configurator/finishFilter";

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

function makeModelo(
  regrasAcabamento: RegrasAcabamento | null = {
    categorias_permitidas: [],
    acabamentos_permitidos_ids: [],
    categorias_banidas: ["tecido"],
    acabamentos_banidos_ids: [],
  },
): ModeloResponse {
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
    regras_acabamento: regrasAcabamento,
    total_pecas: 3,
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
        <FloatingNavDock />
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

      if (url.includes("/api/v1/acabamentos") && method === "GET") {
        const acabPayload: AcabamentoListResponse = {
          items: [
            {
              id: "mad-1",
              codigo_acabamento: "MAD-01",
              descricao: "Carvalho Natural",
              categoria: "madeira",
              cor_hex: "#9B6B43",
              codigo_lamina: "CRV-01",
              cor_codigo: null,
              brilho: null,
              textura: null,
              codigo_tecido: null,
              parametros_visuais: null,
              possui_material_usdz: false,
              material_usdz_nome_original: null,
              material_usdz_tamanho_bytes: null,
              material_usdz_versao: 0,
              material_preview_url: null,
              material_pbr: null,
              pecas_vinculadas_count: 0,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
            {
              id: "lac-1",
              codigo_acabamento: "LAC-01",
              descricao: "Laca Off-White",
              categoria: "laca",
              cor_hex: "#F2EFE9",
              codigo_lamina: null,
              cor_codigo: "OW-01",
              brilho: "acetinado",
              textura: null,
              codigo_tecido: null,
              parametros_visuais: null,
              possui_material_usdz: false,
              material_usdz_nome_original: null,
              material_usdz_tamanho_bytes: null,
              material_usdz_versao: 0,
              material_preview_url: null,
              material_pbr: null,
              pecas_vinculadas_count: 0,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
            {
              id: "tec-1",
              codigo_acabamento: "TEC-01",
              descricao: "Linho Cru",
              categoria: "tecido",
              cor_hex: "#D6CFC2",
              codigo_lamina: null,
              cor_codigo: null,
              brilho: null,
              textura: null,
              codigo_tecido: "LIN-01",
              parametros_visuais: null,
              possui_material_usdz: false,
              material_usdz_nome_original: null,
              material_usdz_tamanho_bytes: null,
              material_usdz_versao: 0,
              material_preview_url: null,
              material_pbr: null,
              pecas_vinculadas_count: 0,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          total: 3,
          limit: 200,
          offset: 0,
        };
        return new Response(JSON.stringify(acabPayload), { status: 200 });
      }

      if (url.includes("/api/v1/modelos/mod-sofa/subconjuntos") && method === "GET") {
        const subs: SubconjuntoListResponse = {
          items: [
            {
              id: "sub-estrutura",
              modelo_id: "mod-sofa",
              nome: "Estrutura",
              descricao: null,
              ordem_exibicao: 1,
              total_pecas: 1,
              peca_ids: ["peca-1"],
              regras_acabamento: {
                categorias_permitidas: ["madeira"],
                acabamentos_permitidos_ids: [],
                categorias_banidas: [],
                acabamentos_banidos_ids: [],
              },
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          total: 1,
        };
        return new Response(JSON.stringify(subs), { status: 200 });
      }

      if (url.includes("/api/v1/modelos/mod-sofa") && method === "GET") {
        const detailPayload: ModeloComPecasResponse = {
          modelo,
          pecas: [
            {
              id: "peca-1",
              modelo_id: "mod-sofa",
              node_name_3d: "Base_Mesh",
              node_path_3d: "Root/Base_Mesh",
              rotulo_exibicao: "Base Madeira",
              codigo_peca_externo: null,
              dim_x: 1600,
              dim_y: 800,
              dim_z: 900,
              tem_material_glb: true,
              usa_cor_padrao_cinza: false,
              cor_padrao_hex: "#9CA3AF",
              visivel_padrao: true,
              status_conciliacao: "ativa",
              observacoes: null,
              ordem_exibicao: 0,
              subconjunto_id: "sub-estrutura",
              subconjunto_nome: "Estrutura",
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
              atributos: null,
            },
            {
              id: "peca-2",
              modelo_id: "mod-sofa",
              node_name_3d: "Braco_Esq",
              node_path_3d: "Root/Braco_Esq",
              rotulo_exibicao: "Braço Esquerdo",
              codigo_peca_externo: null,
              dim_x: 200,
              dim_y: 600,
              dim_z: 800,
              tem_material_glb: true,
              usa_cor_padrao_cinza: false,
              cor_padrao_hex: "#9CA3AF",
              visivel_padrao: true,
              status_conciliacao: "ativa",
              observacoes: null,
              ordem_exibicao: 1,
              subconjunto_id: null,
              subconjunto_nome: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
              atributos: null,
            },
            {
              id: "peca-3",
              modelo_id: "mod-sofa",
              node_name_3d: "Braco_Dir",
              node_path_3d: "Root/Braco_Dir",
              rotulo_exibicao: "Braço Direito",
              codigo_peca_externo: null,
              dim_x: 200,
              dim_y: 600,
              dim_z: 800,
              tem_material_glb: true,
              usa_cor_padrao_cinza: false,
              cor_padrao_hex: "#9CA3AF",
              visivel_padrao: true,
              status_conciliacao: "ativa",
              observacoes: null,
              ordem_exibicao: 2,
              subconjunto_id: null,
              subconjunto_nome: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
              atributos: null,
            },
          ],
        };
        return new Response(JSON.stringify(detailPayload), { status: 200 });
      }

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

  it("renders FloatingNavDock separated into Exibição and Configuração & Cadastro groups", async () => {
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

  it("allows session material switching per subconjunto and consolidated ungrouped group obeying finish rules", async () => {
    const user = userEvent.setup();
    renderConfiguratorApp();

    await waitFor(() => {
      expect(screen.getByText("Sofá Angular")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Adicionar/i }));

    const inspector = screen.getByRole("complementary", {
      name: /Inspetor do Produto Selecionado/i,
    });

    const estruturaSelect = await within(inspector).findByLabelText(
      "Acabamento para Estrutura",
    );
    const semSubconjuntoSelect = await within(inspector).findByLabelText(
      "Acabamento para Demais Peças (Sem Subconjunto)",
    );

    // Regra do subconjunto Estrutura permite apenas madeira (mad-1)
    expect(
      within(estruturaSelect).getByRole("option", { name: /MAD-01/i }),
    ).toBeInTheDocument();
    expect(
      within(estruturaSelect).queryByRole("option", { name: /LAC-01/i }),
    ).toBeNull();
    expect(
      within(estruturaSelect).queryByRole("option", { name: /TEC-01/i }),
    ).toBeNull();

    // Grupo consolidado "Peças sem subconjunto" herda regra do modelo (bane tecido tec-1, mantém mad-1 e lac-1)
    expect(within(inspector).getByText(/2 peças · Regra do modelo/i)).toBeInTheDocument();
    expect(
      within(semSubconjuntoSelect).getByRole("option", { name: /MAD-01/i }),
    ).toBeInTheDocument();
    expect(
      within(semSubconjuntoSelect).getByRole("option", { name: /LAC-01/i }),
    ).toBeInTheDocument();
    expect(
      within(semSubconjuntoSelect).queryByRole("option", { name: /TEC-01/i }),
    ).toBeNull();

    await user.selectOptions(estruturaSelect, "mad-1");
    await user.selectOptions(semSubconjuntoSelect, "lac-1");

    expect(useConfiguratorStore.getState().instances[0].materialOverrides).toEqual({
      "sub-estrutura": "mad-1",
      [UNGROUPED_PARTS_GROUP_KEY]: "lac-1",
    });

    // Troca em sessão não deve disparar PUT/PATCH no backend de cadastro
    const mutatingCalls = fetchSpy.mock.calls.filter(([, init]) => {
      const m = (init?.method ?? "GET").toUpperCase();
      return m === "PUT" || m === "PATCH";
    });
    expect(mutatingCalls).toHaveLength(0);

    await user.click(within(inspector).getByRole("button", { name: /Restaurar padrão/i }));
    expect(useConfiguratorStore.getState().instances[0].materialOverrides).toEqual({});
  });

  it("opens top-view line wall creator when generating walls, toggles snaps, edits wall measurements inline, and exits on 3D view", async () => {
    const user = userEvent.setup();
    renderConfiguratorApp();

    await waitFor(() => {
      expect(screen.getByText("Sofá Angular")).toBeInTheDocument();
    });

    // Open Ambiente tab and generate rectangular walls
    await user.click(screen.getByRole("button", { name: "Ambiente" }));
    await user.click(screen.getByRole("button", { name: /Sala Retangular/i }));
    expect(useConfiguratorStore.getState().salaConfig.paredes).toHaveLength(4);

    // Top-view line creator button is visible in the wall panel
    const drawLinesBtn = screen.getByRole("button", {
      name: /Desenhar Linhas \(Vista Superior\)/i,
    });
    await user.click(drawLinesBtn);

    // Switches to top view and enables wallDrawMode
    expect(useConfiguratorStore.getState().wallDrawMode).toBe(true);
    expect(useConfiguratorStore.getState().viewMode).toBe("top");

    // Top-view CAD toolbar & measurement form render
    const toolbar = screen.getByRole("toolbar", {
      name: /Ferramentas de desenho de paredes/i,
    });
    expect(toolbar).toBeInTheDocument();
    expect(screen.getByLabelText(/Comprimento \(cm\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Ângulo \(°\)/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Aplicar Medida/i }),
    ).toBeInTheDocument();

    // Toggle Snap Ponto, Snap Ângulo and select 45° angle step
    const snapPontoBtn = within(toolbar).getByRole("button", {
      name: "Snap Ponto",
    });
    const snapAnguloBtn = within(toolbar).getByRole("button", {
      name: "Snap Ângulo",
    });
    const step45Btn = within(toolbar).getByRole("button", { name: "45°" });

    await user.click(snapPontoBtn);
    expect(useConfiguratorStore.getState().wallDrawSettings.pointSnap).toBe(false);
    await user.click(snapPontoBtn);
    expect(useConfiguratorStore.getState().wallDrawSettings.pointSnap).toBe(true);

    await user.click(snapAnguloBtn);
    expect(useConfiguratorStore.getState().wallDrawSettings.angleSnap).toBe(false);
    await user.click(step45Btn);
    expect(useConfiguratorStore.getState().wallDrawSettings.angleStepDeg).toBe(45);
    expect(useConfiguratorStore.getState().wallDrawSettings.angleSnap).toBe(true);

    // Edit wall segment #1 measurements inline in the Ambiente panel
    const editButtons = screen.getAllByRole("button", {
      name: /Editar medidas da parede/i,
    });
    await user.click(editButtons[0]);

    const segLengthInput = screen.getByLabelText(
      /Comprimento da parede #1 \(cm\)/i,
    );
    const segAngleInput = screen.getByLabelText(/Ângulo da parede #1 \(°\)/i);
    await user.clear(segLengthInput);
    await user.type(segLengthInput, "450");
    await user.clear(segAngleInput);
    await user.type(segAngleInput, "30");
    await user.click(screen.getByRole("button", { name: /Salvar Medida/i }));

    const updatedWall = useConfiguratorStore.getState().salaConfig.paredes[0];
    const updatedLen = Math.hypot(
      updatedWall.x2 - updatedWall.x1,
      updatedWall.z2 - updatedWall.z1,
    );
    const updatedAng =
      ((Math.atan2(
        updatedWall.z2 - updatedWall.z1,
        updatedWall.x2 - updatedWall.x1,
      ) *
        180) /
        Math.PI +
        360) %
      360;
    expect(updatedLen).toBeCloseTo(4.5, 2);
    expect(updatedAng).toBeCloseTo(30, 1);
    expect(useConfiguratorStore.getState().salaConfig.modo).toBe("personalizada");

    // Switching back to 3D perspective exits wallDrawMode
    await user.click(screen.getByRole("button", { name: "3D" }));
    expect(useConfiguratorStore.getState().viewMode).toBe("perspective");
    expect(useConfiguratorStore.getState().wallDrawMode).toBe(false);
  });
});
