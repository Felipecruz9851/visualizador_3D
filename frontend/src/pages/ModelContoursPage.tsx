import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { buildGlbUrl } from "../api/client";
import {
  useDeleteModeloContorno,
  useModeloDetail,
  useModelosList,
  useUpdateModeloContorno,
} from "../api/modelos";
import type { UnidadeMedida } from "../api/types";
import { ContourToolsPanel } from "../components/cadastro/ContourToolsPanel";
import { TopViewPolygonEditor } from "../components/cadastro/TopViewPolygonEditor";
import {
  rectFootprintFromSize,
  validatePolygon2D,
  type Point2D,
} from "../three/configurator/polygon2d";

const DISPLAY_UNITS: UnidadeMedida[] = ["mm", "cm", "m"];

export function ModelContoursPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlModeloId = searchParams.get("modeloId") ?? searchParams.get("modelo");

  const modelosQuery = useModelosList({ limit: 100 });
  const modelos = modelosQuery.data?.items ?? [];

  const resolvedModeloId = useMemo(() => {
    if (urlModeloId && modelos.some((m) => m.id === urlModeloId)) {
      return urlModeloId;
    }
    return modelos[0]?.id ?? null;
  }, [urlModeloId, modelos]);

  const modeloDetailQuery = useModeloDetail(resolvedModeloId, false);
  const activeModelo = modeloDetailQuery.data?.modelo ?? null;
  const pecas = modeloDetailQuery.data?.pecas ?? [];

  const updateContornoMutation = useUpdateModeloContorno();
  const deleteContornoMutation = useDeleteModeloContorno();

  const [displayUnit, setDisplayUnit] = useState<UnidadeMedida>("cm");
  const [vertices, setVertices] = useState<Point2D[]>(() =>
    rectFootprintFromSize(1.2, 0.8),
  );
  const [disabledEdges, setDisabledEdges] = useState<number[]>([]);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const modelLoaderRef = useRef<{
    widthM: number;
    heightM: number;
    depthM: number;
    autoContour: (toleranceM: number) => Point2D[];
  } | null>(null);
  const initializedModeloKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (resolvedModeloId && !urlModeloId) {
      const next = new URLSearchParams(searchParams);
      next.set("modeloId", resolvedModeloId);
      setSearchParams(next, { replace: true });
    }
  }, [resolvedModeloId, urlModeloId, searchParams, setSearchParams]);

  useEffect(() => {
    if (!activeModelo) return;
    const key = `${activeModelo.id}:${activeModelo.updated_at}`;
    if (initializedModeloKeyRef.current === key) return;
    initializedModeloKeyRef.current = key;

    setDisplayUnit(activeModelo.unidade_medida);
    setSaveFeedback(null);
    setSaveError(null);

    if (
      activeModelo.contorno_poligono &&
      activeModelo.contorno_poligono.vertices.length >= 3
    ) {
      setVertices(
        activeModelo.contorno_poligono.vertices.map((v) => ({ x: v.x, z: v.z })),
      );
      setDisabledEdges([
        ...(activeModelo.contorno_poligono.arestas_snap_desabilitadas ?? []),
      ]);
    } else if (modelLoaderRef.current) {
      setVertices(
        rectFootprintFromSize(
          modelLoaderRef.current.widthM,
          modelLoaderRef.current.depthM,
        ),
      );
      setDisabledEdges([]);
    }
  }, [activeModelo]);

  const handleModelLoaded = useCallback(
    (metrics: {
      widthM: number;
      heightM: number;
      depthM: number;
      autoContour: (toleranceM: number) => Point2D[];
    }) => {
      modelLoaderRef.current = metrics;
      if (
        activeModelo &&
        (!activeModelo.contorno_poligono ||
          activeModelo.contorno_poligono.vertices.length < 3)
      ) {
        setVertices(rectFootprintFromSize(metrics.widthM, metrics.depthM));
        setDisabledEdges([]);
      }
    },
    [activeModelo],
  );

  const handleSelectModelo = (modeloId: string) => {
    initializedModeloKeyRef.current = null;
    modelLoaderRef.current = null;
    const next = new URLSearchParams(searchParams);
    next.set("modeloId", modeloId);
    next.delete("modelo");
    setSearchParams(next);
  };

  const handleChangePolygon = (
    nextVertices: Point2D[],
    nextDisabledEdges: number[],
  ) => {
    setSaveFeedback(null);
    setSaveError(null);
    setVertices(nextVertices);
    setDisabledEdges(nextDisabledEdges);
  };

  const handleAutoContour = (toleranceM: number) => {
    if (!modelLoaderRef.current) return;
    const generated = modelLoaderRef.current.autoContour(toleranceM);
    setVertices(generated);
    setDisabledEdges([]);
    setSaveFeedback(null);
    setSaveError(null);
  };

  const handleResetRectangle = () => {
    const w = modelLoaderRef.current?.widthM ?? 1.2;
    const d = modelLoaderRef.current?.depthM ?? 0.8;
    setVertices(rectFootprintFromSize(w, d));
    setDisabledEdges([]);
    setSaveFeedback(null);
    setSaveError(null);
  };

  const handleToggleEdgeSnap = (edgeIndex: number) => {
    setDisabledEdges((prev) =>
      prev.includes(edgeIndex)
        ? prev.filter((i) => i !== edgeIndex)
        : [...prev, edgeIndex],
    );
    setSaveFeedback(null);
  };

  const handleSave = async () => {
    if (!activeModelo) return;
    const check = validatePolygon2D(vertices, disabledEdges);
    if (!check.valid) {
      setSaveError(check.errors[0] ?? "Polígono inválido.");
      return;
    }

    setSaveError(null);
    setSaveFeedback(null);
    try {
      const updated = await updateContornoMutation.mutateAsync({
        modeloId: activeModelo.id,
        data: {
          vertices: check.normalizedVertices,
          arestas_snap_desabilitadas: check.normalizedDisabledEdges,
        },
      });
      if (updated.contorno_poligono) {
        setVertices(updated.contorno_poligono.vertices);
        setDisabledEdges(updated.contorno_poligono.arestas_snap_desabilitadas);
      }
      setSaveFeedback("Contorno salvo e disponível no Configurador 3D.");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Erro ao salvar contorno.",
      );
    }
  };

  const handleDeleteCustomContour = async () => {
    if (!activeModelo) return;
    setSaveError(null);
    setSaveFeedback(null);
    try {
      await deleteContornoMutation.mutateAsync(activeModelo.id);
      handleResetRectangle();
      setSaveFeedback("Contorno restaurado para Bounding Box automática.");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Erro ao remover contorno.",
      );
    }
  };

  const glbUrl = activeModelo
    ? buildGlbUrl(
        activeModelo.glb_download_url,
        activeModelo.glb_versao,
        activeModelo.glb_sha256,
      )
    : null;

  return (
    <main className="flex flex-col flex-1 min-h-0 lg:overflow-hidden bg-brand-off-white">
      {/* Header Strip */}
      <div className="shrink-0 bg-surface-card border-b border-outline-subtle">
        <div className="w-full px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-subtle block">
                Configuração & Cadastro
              </span>
              <h1 className="font-serif text-xl text-ink-primary leading-tight">
                Contornos & Planos de Snap
              </h1>
            </div>

            <div className="flex items-center gap-2 border-l border-outline-subtle pl-3">
              <label
                htmlFor="contour-model-select"
                className="text-xs font-medium text-ink-muted"
              >
                Modelo:
              </label>
              <select
                id="contour-model-select"
                value={resolvedModeloId ?? ""}
                onChange={(e) => handleSelectModelo(e.target.value)}
                disabled={modelos.length === 0}
                className="h-9 min-w-[220px] max-w-[340px] px-3 rounded border border-outline-base bg-surface-card text-sm font-mono text-ink-primary"
              >
                {modelos.length === 0 ? (
                  <option value="">Nenhum modelo cadastrado</option>
                ) : (
                  modelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.cod_modelo}
                      {m.nome ? ` — ${m.nome}` : ""}
                      {m.contorno_poligono ? " ●" : ""}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {saveFeedback && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-success-container border border-success-border text-xs font-medium text-success-text">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saveFeedback}</span>
              </span>
            )}
            {saveError && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-error-container border border-error-border text-xs font-medium text-error-text">
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saveError}</span>
              </span>
            )}

            <div
              role="group"
              aria-label="Unidade de exibição no editor"
              className="inline-flex rounded border border-outline-base bg-surface-subtle p-0.5"
            >
              {DISPLAY_UNITS.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  aria-pressed={displayUnit === unit}
                  onClick={() => setDisplayUnit(unit)}
                  className={`h-7 px-2.5 rounded-xs font-mono text-xs font-medium transition-colors ${
                    displayUnit === unit
                      ? "bg-brand-off-black text-brand-off-white"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>

            <Link
              to="/configurador"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-brand-off-black text-xs font-medium text-brand-off-black hover:bg-brand-off-black hover:text-brand-off-white transition-colors"
            >
              <span>Abrir Configurador 3D</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {!activeModelo || !glbUrl ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md w-full rounded border border-outline-subtle bg-surface-card p-8 text-center">
            <h2 className="font-serif text-2xl text-ink-primary">
              Nenhum modelo disponível
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              Cadastre primeiro um modelo `.glb` em Modelos & Peças para definir
              seu polígono de contorno na vista de topo.
            </p>
            <Link
              to="/modelos?novo=1"
              className="mt-4 inline-flex items-center justify-center h-10 px-5 rounded bg-brand-off-black text-brand-off-white text-sm font-medium"
            >
              Cadastrar Modelo (.glb)
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          <TopViewPolygonEditor
            glbUrl={glbUrl}
            pecas={pecas}
            vertices={vertices}
            disabledEdges={disabledEdges}
            displayUnit={displayUnit}
            onChangePolygon={handleChangePolygon}
            onModelLoaded={handleModelLoaded}
          />
          <ContourToolsPanel
            vertices={vertices}
            disabledEdges={disabledEdges}
            displayUnit={displayUnit}
            hasCustomSavedContour={Boolean(activeModelo.contorno_poligono)}
            canAutoContour={Boolean(modelLoaderRef.current)}
            isSaving={
              updateContornoMutation.isPending || deleteContornoMutation.isPending
            }
            onAutoContour={handleAutoContour}
            onResetRectangle={handleResetRectangle}
            onToggleEdgeSnap={handleToggleEdgeSnap}
            onSave={handleSave}
            onDeleteCustomContour={handleDeleteCustomContour}
          />
        </div>
      )}
    </main>
  );
}

export default ModelContoursPage;
