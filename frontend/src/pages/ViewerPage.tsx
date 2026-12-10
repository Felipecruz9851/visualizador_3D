import { useEffect, useMemo, useRef } from "react";
import { AlertCircle, Eye, EyeOff, Focus } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useModeloDetail, useModelosList } from "../api/modelos";
import type { UnidadeMedida } from "../api/types";
import { BrandLogoLink } from "../components/layout/BrandLogoLink";
import { PartInspectorPanel } from "../components/viewer/PartInspectorPanel";
import { PartsListPanel } from "../components/viewer/PartsListPanel";
import { useViewerStore } from "../store/useViewerStore";
import { Viewport3D } from "../three/Viewport3D";

const DISPLAY_UNITS: UnidadeMedida[] = ["mm", "cm", "m"];

export function ViewerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlModeloId =
    searchParams.get("modeloId") ?? searchParams.get("modelo");
  const urlPecaId = searchParams.get("pecaId") ?? searchParams.get("peca");

  const activeModeloId = useViewerStore((s) => s.activeModeloId);
  const selectedPecaId = useViewerStore((s) => s.selectedPecaId);
  const displayUnit = useViewerStore((s) => s.displayUnit);
  const isolatedPecaId = useViewerStore((s) => s.isolatedPecaId);
  const hiddenPecaIds = useViewerStore((s) => s.hiddenPecaIds);

  const initFromModelo = useViewerStore((s) => s.initFromModelo);
  const selectPeca = useViewerStore((s) => s.selectPeca);
  const setDisplayUnit = useViewerStore((s) => s.setDisplayUnit);
  const toggleHidePeca = useViewerStore((s) => s.toggleHidePeca);
  const isolatePeca = useViewerStore((s) => s.isolatePeca);
  const showAllPecas = useViewerStore((s) => s.showAllPecas);

  const modelosQuery = useModelosList({ limit: 100 });
  const modelos = modelosQuery.data?.items ?? [];

  const resolvedModeloId = useMemo(() => {
    if (urlModeloId) {
      return urlModeloId;
    }
    if (
      activeModeloId &&
      modelos.some((modelo) => modelo.id === activeModeloId)
    ) {
      return activeModeloId;
    }
    return modelos[0]?.id ?? null;
  }, [urlModeloId, activeModeloId, modelos]);

  // Fetch full parts array including `ignorada` so toggling Incluir ignoradas is instant in memory
  const modeloDetailQuery = useModeloDetail(resolvedModeloId, true);
  const activeModelo = modeloDetailQuery.data?.modelo ?? null;
  const pecas = modeloDetailQuery.data?.pecas ?? [];

  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeModelo) {
      return;
    }
    const initKey = `${activeModelo.id}:${activeModelo.glb_versao}`;
    if (lastInitKeyRef.current !== initKey) {
      lastInitKeyRef.current = initKey;
      initFromModelo(activeModelo, pecas);

      if (urlPecaId && pecas.some((peca) => peca.id === urlPecaId)) {
        selectPeca(urlPecaId);
      }
    }
  }, [activeModelo, pecas, initFromModelo, selectPeca, urlPecaId]);

  // Keep URL ?modeloId in sync when auto-resolving the default model
  useEffect(() => {
    if (resolvedModeloId && !urlModeloId) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("modeloId", resolvedModeloId);
      setSearchParams(nextParams, { replace: true });
    }
  }, [resolvedModeloId, urlModeloId, searchParams, setSearchParams]);

  const handleModeloSelect = (nextModeloId: string) => {
    lastInitKeyRef.current = null;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("modeloId", nextModeloId);
    nextParams.delete("modelo");
    nextParams.delete("pecaId");
    nextParams.delete("peca");
    setSearchParams(nextParams);
  };

  const selectedPeca = useMemo(
    () => pecas.find((peca) => peca.id === selectedPecaId) ?? null,
    [pecas, selectedPecaId],
  );

  const selectedSubconjuntoCount = useMemo(() => {
    if (!selectedPeca?.subconjunto_id) return undefined;
    return pecas.filter((p) => p.subconjunto_id === selectedPeca.subconjunto_id)
      .length;
  }, [pecas, selectedPeca]);

  const selectedIsGeometric =
    selectedPeca !== null && selectedPeca.node_name_3d !== null;
  const selectedIsHidden =
    selectedPeca !== null && hiddenPecaIds.includes(selectedPeca.id);
  const selectedIsIsolated =
    selectedPeca !== null && isolatedPecaId === selectedPeca.id;

  return (
    <main className="flex flex-col flex-1 min-h-0 lg:overflow-hidden bg-brand-off-white">
      {/* Workspace Controls Strip (Model Selector, Visual Unit Switcher, Ignored Toggle, Session Visibility) */}
      <div className="shrink-0 bg-surface-card border-b border-outline-subtle">
        <div className="w-full min-h-[48px] px-4 py-1.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <BrandLogoLink showDivider />
            <div className="flex items-center gap-2">
              <label
                htmlFor="viewer-model-select"
                className="text-xs font-medium text-ink-muted whitespace-nowrap"
              >
                Modelo 3D:
              </label>
              <select
                id="viewer-model-select"
                value={resolvedModeloId ?? ""}
                onChange={(e) => handleModeloSelect(e.target.value)}
                disabled={modelos.length === 0}
                className="h-8 min-w-[180px] max-w-[210px] xl:max-w-[270px] px-2.5 rounded border border-outline-base bg-surface-card text-sm font-mono text-ink-primary focus:border-[1.5px] focus:border-brand-off-black focus:outline-none disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {modelos.length === 0 ? (
                  <option value="">Nenhum modelo cadastrado</option>
                ) : (
                  modelos.map((modelo) => (
                    <option key={modelo.id} value={modelo.id}>
                      {modelo.cod_modelo}
                      {modelo.nome ? ` — ${modelo.nome}` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            {activeModelo && (
              <span className="hidden 2xl:inline font-mono text-[11px] text-ink-subtle">
                v{activeModelo.glb_versao} · sha256:
                {activeModelo.glb_sha256.slice(0, 8)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Visual Display Unit Switcher (Q3 — purely visual conversion, never mutates DB) */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-ink-muted">
                Unidade:
              </span>
              <div
                role="group"
                aria-label="Unidade de exibição visual"
                className="inline-flex rounded border border-outline-base bg-surface-subtle p-0.5"
              >
                {DISPLAY_UNITS.map((unit) => {
                  const active = displayUnit === unit;
                  return (
                    <button
                      key={unit}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDisplayUnit(unit)}
                      className={`h-7 px-2.5 rounded-xs font-mono text-xs font-medium transition-colors ${
                        active
                          ? "bg-brand-off-black text-brand-off-white"
                          : "text-ink-muted hover:text-ink-primary"
                      }`}
                    >
                      {unit}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Session Visibility Controls (Q2 — temporary session state only) */}
            <div className="hidden md:flex items-center gap-1 border-l border-outline-subtle pl-3">
              <button
                type="button"
                disabled={!selectedIsGeometric}
                onClick={() => {
                  if (selectedPeca) {
                    toggleHidePeca(selectedPeca.id);
                  }
                }}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium text-brand-off-black hover:bg-brand-off-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {selectedIsHidden ? (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Exibir</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ocultar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!selectedIsGeometric}
                aria-pressed={selectedIsIsolated}
                onClick={() => {
                  if (selectedPeca) {
                    isolatePeca(selectedPeca.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  selectedIsIsolated
                    ? "bg-brand-off-black text-brand-off-white"
                    : "text-brand-off-black hover:bg-brand-off-white"
                }`}
              >
                <Focus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Isolar</span>
              </button>

              <button
                type="button"
                disabled={!activeModelo}
                onClick={showAllPecas}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium text-ink-muted hover:text-brand-off-black hover:bg-brand-off-white disabled:opacity-40 transition-colors"
              >
                <span>Mostrar Todas</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* API Error Banner */}
      {(modelosQuery.isError || modeloDetailQuery.isError) && (
        <div
          role="alert"
          className="mx-6 lg:mx-8 mt-4 rounded border border-error-border bg-error-container px-4 py-3 flex items-center justify-between gap-3 text-error-text"
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {(modeloDetailQuery.error as Error | undefined)?.message ??
                (modelosQuery.error as Error | undefined)?.message ??
                "Erro ao carregar os dados do modelo 3D."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              void modelosQuery.refetch();
              void modeloDetailQuery.refetch();
            }}
            className="h-8 px-3 rounded-xs border border-error-text text-xs font-medium hover:bg-error-text hover:text-white transition-colors"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Empty Catalog State */}
      {!modelosQuery.isLoading && !modelosQuery.isError && modelos.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md w-full rounded border border-outline-subtle bg-surface-card p-8 text-center">
            <h1 className="font-serif text-3xl text-ink-primary">
              Nenhum modelo 3D cadastrado
            </h1>
            <p className="mt-2 text-sm text-ink-muted leading-relaxed">
              Cadastre o primeiro modelo `.glb` para extrair automaticamente a
              tabela de peças e iniciar a inspeção interativa.
            </p>
            <Link
              to="/modelos?novo=1"
              className="mt-5 inline-flex items-center justify-center h-11 px-6 rounded bg-brand-off-black text-brand-off-white text-sm font-medium hover:bg-brand-eucalipto hover:text-brand-off-black transition-colors"
            >
              + Novo Modelo
            </Link>
          </div>
        </div>
      ) : (
        /* Strict 3-Column Layout: PartsListPanel | Viewport3D | PartInspectorPanel */
        <div
          data-testid="viewer-3col-grid"
          className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)_320px] xl:grid-cols-[296px_minmax(0,1fr)_336px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
        >
          <PartsListPanel modelo={activeModelo} pecas={pecas} />
          <Viewport3D modelo={activeModelo} pecas={pecas} />
          <PartInspectorPanel
            modeloId={activeModelo?.id ?? resolvedModeloId}
            selectedPeca={selectedPeca}
            subconjuntoMemberCount={selectedSubconjuntoCount}
          />
        </div>
      )}
    </main>
  );
}

export default ViewerPage;
