import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";

/** Ativo somente com `?perf=1` na URL (diagnostico, Fase 0). */
export function isPerfProbeEnabled(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("perf") === "1"
  );
}

/**
 * Le `gl.info` (draw calls, triangulos, geometrias, texturas) e a taxa de frames
 * renderizados/s, escrevendo em um overlay DOM sem passar por estado React.
 */
export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const el = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isPerfProbeEnabled()) return;
    const div = document.createElement("div");
    div.style.cssText =
      "position:fixed;left:8px;bottom:8px;z-index:9999;padding:6px 8px;font:11px monospace;" +
      "background:rgba(0,0,0,.75);color:#9f9;white-space:pre;pointer-events:none";
    document.body.appendChild(div);
    el.current = div;
    const timer = window.setInterval(() => {
      const { render, memory } = gl.info;
      div.textContent =
        `fps(render): ${frames.current}\ncalls: ${render.calls}\n` +
        `triangles: ${render.triangles}\ngeometries: ${memory.geometries}\n` +
        `textures: ${memory.textures}`;
      frames.current = 0;
    }, 1000);
    return () => {
      window.clearInterval(timer);
      div.remove();
    };
  }, [gl]);

  useFrame(() => {
    frames.current += 1;
  });

  return null;
}
