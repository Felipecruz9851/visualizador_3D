import { useId, type CSSProperties } from "react";
import { Expand, Maximize2, Minimize2, X } from "lucide-react";
import { useViewerStore, type ExplodeMode } from "../../store/useViewerStore";

export interface ExplodeControlPanelProps {
  canUseSubconjuntoMode: boolean;
  disabled: boolean;
  onClose: () => void;
  onFrameView: () => void;
}

const EXPLODE_PRESETS = [0, 35, 70, 100] as const;

const EXPLODE_MODES: Array<{
  id: ExplodeMode;
  label: string;
}> = [
  { id: "radial", label: "Radial" },
  { id: "subconjunto", label: "Subconjuntos" },
  { id: "vertical", label: "Vertical (Y)" },
  { id: "horizontal", label: "Horizontal (XZ)" },
];

export function ExplodeControlPanel({
  canUseSubconjuntoMode,
  disabled,
  onClose,
  onFrameView,
}: ExplodeControlPanelProps) {
  const sliderId = useId();
  const guidesId = useId();

  const explodeFactor = useViewerStore((s) => s.explodeFactor);
  const explodeMode = useViewerStore((s) => s.explodeMode);
  const showExplodeGuides = useViewerStore((s) => s.showExplodeGuides);

  const setExplodeFactor = useViewerStore((s) => s.setExplodeFactor);
  const toggleExplode = useViewerStore((s) => s.toggleExplode);
  const setExplodeMode = useViewerStore((s) => s.setExplodeMode);
  const toggleExplodeGuides = useViewerStore((s) => s.toggleExplodeGuides);

  const percent = Math.round(explodeFactor * 100);
  const isExploded = explodeFactor > 0.001;

  const sliderStyle = {
    "--attr-min": 0,
    "--attr-max": 100,
    "--control-value": percent,
  } as CSSProperties;

  return (
    <section
      data-testid="explode-control-panel"
      aria-label="Controles da vista explodida"
      className="pointer-events-auto explode-panel-reveal w-[288px] max-w-[calc(100vw-2rem)] rounded bg-surface-card border border-outline-subtle p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)] space-y-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-medium text-ink-primary leading-tight">
            Explodir Montagem
          </h3>
          <p
            data-testid="explode-percent-value"
            className="font-mono text-[11px] text-ink-muted tabular-nums mt-0.5"
          >
            {percent}%
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={disabled}
            onClick={toggleExplode}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-xs text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              isExploded
                ? "bg-brand-off-white text-brand-off-black border border-brand-off-black hover:bg-brand-linho"
                : "bg-brand-off-black text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black"
            }`}
          >
            {isExploded ? (
              <>
                <Minimize2 className="w-3 h-3" aria-hidden="true" />
                <span>Montar</span>
              </>
            ) : (
              <>
                <Expand className="w-3 h-3" aria-hidden="true" />
                <span>Explodir</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de explosão"
            className="w-7 h-7 inline-flex items-center justify-center rounded-xs text-ink-muted hover:text-ink-primary hover:bg-surface-subtle transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Continuous Slider + Presets */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-ink-muted">
          <label htmlFor={sliderId}>Intensidade da explosão</label>
          <span className="font-mono tabular-nums text-ink-primary">
            {percent}%
          </span>
        </div>

        <input
          id={sliderId}
          type="range"
          min={0}
          max={100}
          step={1}
          disabled={disabled}
          value={percent}
          aria-valuetext={`${percent}%`}
          style={sliderStyle}
          onChange={(e) => {
            const nextPct = Number(e.target.value);
            if (Number.isFinite(nextPct)) {
              setExplodeFactor(nextPct / 100);
            }
          }}
          className="explode-slider"
        />

        <div className="grid grid-cols-4 gap-1.5">
          {EXPLODE_PRESETS.map((preset) => {
            const active = percent === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => setExplodeFactor(preset / 100)}
                className={`h-7 rounded-xs border font-mono text-[11px] tabular-nums transition-colors disabled:opacity-40 ${
                  active
                    ? "border-brand-off-black bg-brand-off-black text-brand-off-white"
                    : "border-outline-subtle bg-surface-subtle text-ink-muted hover:text-ink-primary"
                }`}
              >
                {preset}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode Selector */}
      <div className="space-y-1.5 pt-2 border-t border-outline-subtle">
        <span className="block text-[11px] font-medium uppercase tracking-[0.04em] text-ink-muted">
          Modo de Separação
        </span>
        <div
          role="group"
          aria-label="Modo de explosão"
          className="grid grid-cols-2 gap-1.5"
        >
          {EXPLODE_MODES.map((mode) => {
            const isSubconjunto = mode.id === "subconjunto";
            const modeDisabled =
              disabled || (isSubconjunto && !canUseSubconjuntoMode);
            const active = explodeMode === mode.id;

            return (
              <button
                key={mode.id}
                type="button"
                disabled={modeDisabled}
                aria-pressed={active}
                title={
                  isSubconjunto && !canUseSubconjuntoMode
                    ? "Agrupe peças em subconjuntos para usar este modo"
                    : undefined
                }
                onClick={() => setExplodeMode(mode.id)}
                className={`h-8 px-2 rounded-xs border text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                    : "bg-surface-subtle text-ink-muted border-outline-subtle hover:text-ink-primary"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Guide Lines & Camera Framing */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-subtle">
        <label
          htmlFor={guidesId}
          className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none"
        >
          <input
            id={guidesId}
            type="checkbox"
            disabled={disabled}
            checked={showExplodeGuides}
            onChange={toggleExplodeGuides}
            className="w-4 h-4 rounded-xs border-outline-base accent-brand-off-black"
          />
          <span>Linhas-guia</span>
        </label>

        <button
          type="button"
          disabled={disabled}
          onClick={onFrameView}
          className="inline-flex items-center gap-1 h-7 px-2 rounded-xs border border-outline-subtle text-[11px] font-medium text-brand-off-black hover:bg-brand-off-white disabled:opacity-40 transition-colors"
        >
          <Maximize2 className="w-3 h-3" aria-hidden="true" />
          <span>Enquadrar</span>
        </button>
      </div>
    </section>
  );
}

export default ExplodeControlPanel;
