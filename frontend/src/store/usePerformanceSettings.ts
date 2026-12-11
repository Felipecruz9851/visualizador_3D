import { create } from "zustand";

const STORAGE_KEY = "visualizador3d:performanceMode";

function readInitial(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage?.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

interface PerformanceSettingsState {
  /** DPR 1, sem MSAA, sem sombras e meshes mescladas por subconjunto. */
  performanceMode: boolean;
  setPerformanceMode: (value: boolean) => void;
  togglePerformanceMode: () => void;
}

export const usePerformanceSettings = create<PerformanceSettingsState>((set, get) => ({
  performanceMode: readInitial(),
  setPerformanceMode: (value) => {
    try {
      window.localStorage?.setItem(STORAGE_KEY, value ? "1" : "0");
    } catch {
      /* storage indisponivel */
    }
    set({ performanceMode: value });
  },
  togglePerformanceMode: () => get().setPerformanceMode(!get().performanceMode),
}));

/** Parametros de Canvas derivados do modo desempenho (frameloop sob demanda sempre). */
export function canvasPerfProps(performanceMode: boolean) {
  return {
    frameloop: "demand" as const,
    dpr: (performanceMode ? 1 : [1, 1.5]) as number | [number, number],
    gl: {
      powerPreference: "high-performance" as const,
      antialias: !performanceMode,
    },
    shadowMapSize: performanceMode ? 512 : 1024,
  };
}
