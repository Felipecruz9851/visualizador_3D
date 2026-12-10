import { useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, Sparkles } from "lucide-react";
import type { UnidadeMedida } from "../../api/types";
import { formatDimension } from "../../three/boundsCalculator";
import {
  computePolygonMetrics,
  validatePolygon2D,
  type Point2D,
} from "../../three/configurator/polygon2d";

export interface ContourToolsPanelProps {
  vertices: Point2D[];
  disabledEdges: number[];
  displayUnit: UnidadeMedida;
  hasCustomSavedContour: boolean;
  canAutoContour: boolean;
  isSaving: boolean;
  onAutoContour: (toleranceM: number) => void;
  onResetRectangle: () => void;
  onToggleEdgeSnap: (edgeIndex: number) => void;
  onSave: () => void;
  onDeleteCustomContour: () => void;
}

export function ContourToolsPanel({
  vertices,
  disabledEdges,
  displayUnit,
  hasCustomSavedContour,
  canAutoContour,
  isSaving,
  onAutoContour,
  onResetRectangle,
  onToggleEdgeSnap,
  onSave,
  onDeleteCustomContour,
}: ContourToolsPanelProps) {
  const [toleranceMm, setToleranceMm] = useState(20);
  const validation = validatePolygon2D(vertices, disabledEdges);
  const metrics = computePolygonMetrics(vertices, disabledEdges);

  return (
    <aside
      aria-label="Ferramentas de Contorno e Planos de Snap"
      className="flex flex-col h-full min-h-0 bg-surface-card border-l border-outline-subtle"
    >
      <div className="p-4 border-b border-outline-subtle space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">
            Contorno & Planos de Snap
          </h2>
          <span
            className={`px-2 py-0.5 rounded-xs text-[11px] font-medium ${
              hasCustomSavedContour
                ? "bg-success-container text-success-text border border-success-border"
                : "bg-surface-subtle text-ink-muted border border-outline-subtle"
            }`}
          >
            {hasCustomSavedContour ? "Customizado" : "Box Padrão"}
          </span>
        </div>

        {/* Auto-Contour Generator */}
        <div className="rounded border border-outline-subtle bg-surface p-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-ink-primary">
              Auto-Contorno (.glb Convex Hull)
            </span>
            <span className="font-mono text-ink-muted tabular-nums">
              ±{toleranceMm} mm
            </span>
          </div>
          <input
            type="range"
            aria-label="Tolerância de simplificação do auto-contorno"
            min={5}
            max={100}
            step={5}
            value={toleranceMm}
            onChange={(e) => setToleranceMm(Number(e.target.value))}
            className="w-full accent-brand-secondary-medium"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canAutoContour}
              onClick={() => onAutoContour(toleranceMm / 1000)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-xs bg-brand-secondary-medium text-white text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Gerar Auto-Contorno</span>
            </button>
            <button
              type="button"
              onClick={onResetRectangle}
              title="Restaurar retângulo da Bounding Box"
              className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Box</span>
            </button>
          </div>
        </div>

        {/* Geometry Metrics */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded border border-outline-subtle bg-surface-subtle px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
              Lados
            </div>
            <div className="font-mono text-xs font-semibold text-ink-primary tabular-nums">
              {metrics.vertexCount}
            </div>
          </div>
          <div className="rounded border border-outline-subtle bg-surface-subtle px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
              Área
            </div>
            <div className="font-mono text-xs font-semibold text-ink-primary tabular-nums">
              {metrics.areaSqM.toFixed(2)} m²
            </div>
          </div>
          <div className="rounded border border-outline-subtle bg-surface-subtle px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
              Perímetro
            </div>
            <div className="font-mono text-xs font-semibold text-ink-primary tabular-nums">
              {formatDimension(metrics.perimeterM * 1000, displayUnit)}{" "}
              {displayUnit}
            </div>
          </div>
        </div>

        {/* Validation Status */}
        {validation.valid ? (
          <div className="flex items-center gap-2 rounded border border-success-border bg-success-container px-2.5 py-2 text-xs text-success-text">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Polígono válido e pronto para snap no Configurador 3D.</span>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded border border-error-border bg-error-container px-2.5 py-2 text-xs text-error-text space-y-1"
          >
            <div className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Contorno inválido</span>
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {validation.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Edge Table */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain lider-scroll-light p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Faces / Planos de Acoplamento
          </h3>
          <span className="text-[11px] text-ink-subtle">
            {metrics.edges.filter((e) => e.snapEnabled).length} ativos
          </span>
        </div>

        <div className="space-y-1.5">
          {metrics.edges.map((edge) => {
            const mod90 = Math.abs(edge.edgeAngleDeg % 90);
            const isAngled = mod90 > 0.5 && mod90 < 89.5;
            return (
              <div
                key={edge.index}
                className="flex items-center justify-between gap-2 rounded border border-outline-subtle bg-surface px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-ink-primary">
                      Face #{edge.index + 1}
                    </span>
                    {isAngled && (
                      <span className="px-1.5 py-0.2 rounded-xs bg-warning-container border border-warning-border text-[10px] font-medium text-warning-text">
                        Inclinada
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {formatDimension(edge.lengthM * 1000, displayUnit)}{" "}
                    {displayUnit} · {edge.edgeAngleDeg.toFixed(1)}°
                  </div>
                </div>

                <button
                  type="button"
                  aria-pressed={edge.snapEnabled}
                  onClick={() => onToggleEdgeSnap(edge.index)}
                  className={`h-7 px-2.5 rounded-xs text-[11px] font-medium border transition-colors ${
                    edge.snapEnabled
                      ? "bg-brand-secondary-medium text-white border-brand-secondary-medium"
                      : "bg-surface-card text-ink-muted border-outline-base hover:text-ink-primary"
                  }`}
                >
                  {edge.snapEnabled ? "Snap Ativo" : "Ignorada"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Save Actions */}
      <div className="p-4 border-t border-outline-subtle bg-surface space-y-2">
        <button
          type="button"
          disabled={!validation.valid || isSaving}
          onClick={onSave}
          className="w-full h-10 rounded bg-brand-off-black text-brand-off-white text-sm font-medium hover:bg-brand-eucalipto hover:text-brand-off-black disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {isSaving ? "Salvando contorno..." : "Salvar Contorno no Modelo"}
        </button>

        {hasCustomSavedContour && (
          <button
            type="button"
            disabled={isSaving}
            onClick={onDeleteCustomContour}
            className="w-full h-8 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-muted hover:text-error-text hover:border-error-border transition-colors"
          >
            Remover Customização (Usar Box)
          </button>
        )}
      </div>
    </aside>
  );
}
