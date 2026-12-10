import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import { BrandLogoLink } from "./components/layout/BrandLogoLink";
import { FloatingNavDock } from "./components/layout/FloatingNavDock";
import { ConfiguratorPage } from "./pages/ConfiguratorPage";
import { FinishesPage } from "./pages/FinishesPage";
import { ModelContoursPage } from "./pages/ModelContoursPage";
import { ModelsPartsPage } from "./pages/ModelsPartsPage";
import { ViewerPage } from "./pages/ViewerPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function resolveRouteMeta(pathname: string): {
  title: string;
  sectionLabel: string;
  isLockedStageRoute: boolean;
} {
  if (pathname.startsWith("/configurador")) {
    return {
      title: "Configurador 3D | Lider",
      sectionLabel: "Configurador 3D",
      isLockedStageRoute: true,
    };
  }
  if (pathname.startsWith("/contornos")) {
    return {
      title: "Contornos & Snap | Lider",
      sectionLabel: "Contornos & Snap",
      isLockedStageRoute: true,
    };
  }
  if (pathname.startsWith("/modelos")) {
    return {
      title: "Modelos & Peças | Lider",
      sectionLabel: "Modelos & Peças",
      isLockedStageRoute: false,
    };
  }
  if (pathname.startsWith("/acabamentos")) {
    return {
      title: "Catálogo de Acabamentos | Lider",
      sectionLabel: "Catálogo de Acabamentos",
      isLockedStageRoute: false,
    };
  }
  return {
    title: "Visualizador 3D | Lider",
    sectionLabel: "Visualizador 3D",
    isLockedStageRoute: true,
  };
}

export function AppShell() {
  const { pathname } = useLocation();
  const { title, sectionLabel, isLockedStageRoute } = resolveRouteMeta(pathname);

  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <div
      data-testid="app-shell"
      className="h-[100dvh] w-full overflow-hidden flex flex-col bg-brand-off-white text-brand-off-black"
    >
      <a
        href="#main-content"
        className="visually-hidden fixed top-2 left-2 z-50 rounded bg-ink-primary px-3 py-2 text-xs font-medium text-brand-off-white shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-linho"
      >
        Pular para o conteúdo principal
      </a>

      <FloatingNavDock />

      {!isLockedStageRoute ? (
        <header className="shrink-0 h-12 bg-surface-card border-b border-outline-subtle px-5 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandLogoLink showDivider />
            <span className="text-xs font-medium text-ink-muted">
              {sectionLabel}
            </span>
          </div>
        </header>
      ) : null}

      {/* Independent Page Scroll Area */}
      <div
        id="main-content"
        tabIndex={-1}
        data-testid="app-page-scroll"
        className={
          isLockedStageRoute
            ? "flex-1 min-h-0 flex flex-col overflow-y-auto lg:overflow-hidden lider-scroll-light focus:outline-none"
            : "flex-1 min-h-0 overflow-y-auto overscroll-contain lider-scroll-light focus:outline-none pb-14 md:pb-0"
        }
      >
        <Routes>
          <Route path="/" element={<ViewerPage />} />
          <Route path="/configurador" element={<ConfiguratorPage />} />
          <Route path="/modelos" element={<ModelsPartsPage />} />
          <Route path="/contornos" element={<ModelContoursPage />} />
          <Route path="/acabamentos" element={<FinishesPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
