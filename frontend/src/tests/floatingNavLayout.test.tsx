import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../App";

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
    Environment: () => null,
    Lightformer: () => null,
  };
});

function renderShell(initialEntry = "/modelos") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppShell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AppShell & Floating Centered Navigation Dock", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ items: [], total: 0, limit: 100, offset: 0 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders centered floating dock at top with expandable label wrappers, brand logo, and independent page scroll", () => {
    renderShell("/modelos");

    const dock = screen.getByTestId("floating-nav-dock");
    expect(dock).toHaveClass(
      "floating-nav-dock",
      "fixed",
      "left-1/2",
      "-translate-x-1/2",
      "z-50",
    );
    expect(dock).toHaveAttribute("aria-label", "Principal");

    const brandLogo = screen.getByRole("img", { name: "Lider" });
    expect(brandLogo).toHaveAttribute("src", "/lider-logo.png");

    // All 5 routes + "+ Novo Modelo" exist with hover/focus expandable label spans
    const expectedLinks = [
      { name: "Visualizador 3D", href: "/" },
      { name: "Configurador 3D", href: "/configurador" },
      { name: "Modelos & Peças", href: "/modelos" },
      { name: "Contornos & Snap", href: "/contornos" },
      { name: "Catálogo de Acabamentos", href: "/acabamentos" },
      { name: "+ Novo Modelo", href: "/modelos?novo=1" },
    ];

    for (const item of expectedLinks) {
      const link = within(dock).getByRole("link", { name: item.name });
      expect(link).toHaveAttribute("href", item.href);
      expect(link.querySelector(".floating-nav-label-wrap")).not.toBeNull();
      expect(link.querySelector(".floating-nav-label-text")).toHaveTextContent(
        item.name,
      );
    }

    const activeLink = within(dock).getByRole("link", {
      name: "Modelos & Peças",
    });
    expect(activeLink).toHaveAttribute("aria-current", "page");

    const appShell = screen.getByTestId("app-shell");
    expect(appShell).toHaveClass("h-[100dvh]", "overflow-hidden", "flex", "flex-col");

    const pageScroll = screen.getByTestId("app-page-scroll");
    expect(pageScroll).toHaveClass(
      "overflow-y-auto",
      "overscroll-contain",
      "lider-scroll-light",
    );
  });

  it("navigates between routes via the floating dock and updates aria-current", async () => {
    const user = userEvent.setup();
    renderShell("/modelos");

    const dock = screen.getByTestId("floating-nav-dock");
    await user.click(
      within(dock).getByRole("link", { name: "Catálogo de Acabamentos" }),
    );

    expect(
      screen.getByRole("heading", { name: /Catálogo de Acabamentos/i }),
    ).toBeInTheDocument();
    expect(
      within(dock).getByRole("link", { name: "Catálogo de Acabamentos" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(dock).getByRole("link", { name: "Modelos & Peças" }),
    ).not.toHaveAttribute("aria-current", "page");
  });
});
