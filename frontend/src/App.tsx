import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { TopNavBar } from "./components/layout/TopNavBar";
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

export function AppShell() {
  const { pathname } = useLocation();
  const isLockedStageRoute =
    pathname === "/" ||
    pathname.startsWith("/configurador") ||
    pathname.startsWith("/contornos");

  return (
    <div
      className={`flex flex-col bg-[#F4F1EA] text-[#44403B] ${
        isLockedStageRoute
          ? "min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden"
          : "min-h-[100dvh]"
      }`}
    >
      <TopNavBar />
      <div className="flex flex-1 flex-col min-h-0">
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
