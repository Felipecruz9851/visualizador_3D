import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModeloComPecasResponse, ModeloListResponse, ModeloResponse } from "../api/types";
import { ModelContoursPage } from "../pages/ModelContoursPage";

vi.mock("@react-three/fiber", async () => {
  const three = await import("three");
  return {
    Canvas: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="r3f-contour-canvas-mock">{children ? null : null}</div>
    ),
    useThree: () => ({
      camera: new three.OrthographicCamera(-400, 400, 300, -300, 0.01, 200),
      size: { width: 800, height: 600 },
      invalidate: vi.fn(),
    }),
    useFrame: vi.fn(),
  };
});

vi.mock("@react-three/drei", async () => {
  const three = await import("three");
  const scene = new three.Group();
  const body = new three.Mesh(
    new three.BoxGeometry(1.4, 0.8, 0.9),
    new three.MeshStandardMaterial(),
  );
  body.name = "Corpo";
  scene.add(body);

  const useGLTF = Object.assign(vi.fn(() => ({ scene })), {
    setDecoderPath: vi.fn(),
    preload: vi.fn(),
    clear: vi.fn(),
  });
  return {
    useGLTF,
    OrbitControls: () => null,
    Environment: () => null,
    Lightformer: () => null,
  };
});

function makeModelo(overrides: Partial<ModeloResponse> = {}): ModeloResponse {
  return {
    id: "mod-1",
    cod_modelo: "MOD-CHAISE",
    nome: "Chaise Chanfrada",
    descricao: null,
    codigo_produto_externo: null,
    unidade_medida: "cm",
    glb_nome_original: "chaise.glb",
    glb_tamanho_bytes: 1024,
    glb_sha256: "b".repeat(64),
    glb_versao: 1,
    glb_download_url: "/api/v1/modelos/mod-1/glb",
    contorno_poligono: {
      versao: 1,
      unidade: "m",
      origem: "centro_base",
      vertices: [
        { x: -0.7, z: -0.45 },
        { x: 0.3, z: -0.45 },
        { x: 0.7, z: -0.05 },
        { x: 0.7, z: 0.45 },
        { x: -0.7, z: 0.45 },
      ],
      arestas_snap_desabilitadas: [],
    },
    total_pecas: 1,
    pecas_pendentes_revisao: 0,
    pecas_ausentes_no_3d: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function renderContoursPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/contornos?modeloId=mod-1"]}>
        <ModelContoursPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ModelContoursPage (Configuração & Cadastro)", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    let currentModelo = makeModelo();
    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/api/v1/modelos?") && method === "GET") {
        const listPayload: ModeloListResponse = {
          items: [currentModelo],
          total: 1,
          limit: 100,
          offset: 0,
        };
        return new Response(JSON.stringify(listPayload), { status: 200 });
      }

      if (url.includes("/api/v1/modelos/mod-1/contorno") && method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        currentModelo = makeModelo({
          contorno_poligono: {
            versao: 1,
            unidade: "m",
            origem: "centro_base",
            vertices: body.vertices,
            arestas_snap_desabilitadas: body.arestas_snap_desabilitadas ?? [],
          },
        });
        return new Response(JSON.stringify(currentModelo), { status: 200 });
      }

      if (url.includes("/api/v1/modelos/mod-1/contorno") && method === "DELETE") {
        currentModelo = makeModelo({ contorno_poligono: null });
        return new Response(JSON.stringify(currentModelo), { status: 200 });
      }

      if (url.includes("/api/v1/modelos/mod-1") && method === "GET") {
        const detail: ModeloComPecasResponse = {
          modelo: currentModelo,
          pecas: [],
        };
        return new Response(JSON.stringify(detail), { status: 200 });
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("displays angled faces, toggles snap per edge, saves contour, and resets to default box", async () => {
    const user = userEvent.setup();
    renderContoursPage();

    await waitFor(() => {
      expect(screen.getByText("Face #2")).toBeInTheDocument();
    });

    // Edge #2 is the 45° chamfered edge -> flagged as Inclinada
    expect(screen.getByText("Inclinada")).toBeInTheDocument();
    expect(screen.getByText("Customizado")).toBeInTheDocument();

    // Disable snap on Face #1
    const snapButtons = screen.getAllByRole("button", { name: "Snap Ativo" });
    await user.click(snapButtons[0]);
    expect(screen.getByRole("button", { name: "Ignorada" })).toBeInTheDocument();

    // Save contour via PUT /contorno
    await user.click(
      screen.getByRole("button", { name: /Salvar Contorno no Modelo/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Contorno salvo e disponível no Configurador 3D/i),
      ).toBeInTheDocument();
    });

    const putCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).includes("/api/v1/modelos/mod-1/contorno") &&
        (init?.method ?? "GET").toUpperCase() === "PUT",
    );
    expect(putCall).toBeDefined();
    const sentBody = JSON.parse(String(putCall![1]?.body ?? "{}"));
    expect(sentBody.arestas_snap_desabilitadas).toEqual([0]);

    // Delete custom contour via DELETE /contorno
    await user.click(
      screen.getByRole("button", { name: /Remover Customização/i }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Contorno restaurado para Bounding Box automática/i),
      ).toBeInTheDocument();
    });
  });
});
