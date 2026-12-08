import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Compass, Plus, SlidersHorizontal, X } from "lucide-react";
import { useAcabamentosList } from "../api/acabamentos";
import { buildGlbUrl } from "../api/client";
import {
  useCreateModelo,
  useDeleteModelo,
  useModeloDetail,
  useModelosList,
  useReplaceModeloGlb,
  useUpdateModelo,
} from "../api/modelos";
import type {
  ConciliacaoResumo,
  ModeloComPecasResponse,
  ModeloConciliacaoResponse,
  ModeloCreateInput,
  ModeloResponse,
  ModeloUpdateRequest,
  RegrasAcabamento,
} from "../api/types";
import { FinishRulesEditor } from "../components/finishes/FinishRulesEditor";
import { ModelRegistryList } from "../components/models/ModelRegistryList";
import { ModelUploadForm } from "../components/models/ModelUploadForm";
import { PartsDataTable } from "../components/models/PartsDataTable";
import { ReconciliationBanner } from "../components/models/ReconciliationBanner";
import { useViewerStore } from "../store/useViewerStore";
import {
  isRuleEmpty,
  normalizeFinishRule,
} from "../three/configurator/finishFilter";

const MODELOS_PAGE_LIMIT = 20;

export function ModelsPartsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const urlModeloId =
    searchParams.get("modeloId") ?? searchParams.get("modelo");
  const urlPecaId = searchParams.get("pecaId") ?? searchParams.get("peca");
  const urlNovo = searchParams.get("novo") === "1";

  const createDialogRef = useRef<HTMLDialogElement | null>(null);
  const createDialogTitleId = useId();
  const finishRulesDialogRef = useRef<HTMLDialogElement | null>(null);
  const finishRulesDialogTitleId = useId();

  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [selectedModeloId, setSelectedModeloId] = useState<string | null>(
    urlModeloId,
  );
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(urlNovo);
  const [isFinishRulesDialogOpen, setIsFinishRulesDialogOpen] = useState(false);
  const [draftModelRules, setDraftModelRules] =
    useState<RegrasAcabamento | null>(null);
  const [finishRulesError, setFinishRulesError] = useState<string | null>(null);
  const [lastReconciliation, setLastReconciliation] =
    useState<ConciliacaoResumo | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const acabamentosQuery = useAcabamentosList({ limit: 200 });

  const modelosListQuery = useModelosList({
    search,
    limit: MODELOS_PAGE_LIMIT,
    offset,
  });

  const modelos = modelosListQuery.data?.items ?? [];
  const totalModelos = modelosListQuery.data?.total ?? 0;

  // Keep selectedModeloId synced with URL query params or fallback to first model
  useEffect(() => {
    if (urlModeloId) {
      setSelectedModeloId(urlModeloId);
    }
  }, [urlModeloId]);

  useEffect(() => {
    if (urlNovo) {
      setIsCreateDialogOpen(true);
    }
  }, [urlNovo]);

  useEffect(() => {
    if (!selectedModeloId && modelos.length > 0) {
      setSelectedModeloId(modelos[0].id);
    }
  }, [selectedModeloId, modelos]);

  const selectedModeloDetail = useModeloDetail(selectedModeloId, true);

  const activeModelo: ModeloResponse | null = useMemo(() => {
    if (selectedModeloDetail.data?.modelo) {
      return selectedModeloDetail.data.modelo;
    }
    return modelos.find((m) => m.id === selectedModeloId) ?? null;
  }, [selectedModeloDetail.data, modelos, selectedModeloId]);

  const createModeloMutation = useCreateModelo();
  const updateModeloMutation = useUpdateModelo();
  const replaceGlbMutation = useReplaceModeloGlb();
  const deleteModeloMutation = useDeleteModelo();

  useEffect(() => {
    const dialog = createDialogRef.current;
    if (!dialog) return;
    if (isCreateDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isCreateDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [isCreateDialogOpen]);

  useEffect(() => {
    const dialog = finishRulesDialogRef.current;
    if (!dialog) return;
    if (isFinishRulesDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isFinishRulesDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [isFinishRulesDialogOpen]);

  const openFinishRulesDialog = () => {
    if (!activeModelo) return;
    setDraftModelRules(activeModelo.regras_acabamento ?? null);
    setFinishRulesError(null);
    setIsFinishRulesDialogOpen(true);
  };

  const closeFinishRulesDialog = () => {
    setIsFinishRulesDialogOpen(false);
    setFinishRulesError(null);
  };

  const handleSaveModelFinishRules = async () => {
    if (!activeModelo) return;
    setFinishRulesError(null);
    try {
      await handleUpdateModelo(activeModelo.id, {
        regras_acabamento: normalizeFinishRule(draftModelRules),
      });
      setIsFinishRulesDialogOpen(false);
    } catch (err) {
      setFinishRulesError(
        err instanceof Error
          ? err.message
          : "Erro ao salvar regras de acabamento do modelo.",
      );
    }
  };

  const closeCreateDialog = () => {
    setIsCreateDialogOpen(false);
    if (searchParams.get("novo") === "1") {
      const next = new URLSearchParams(searchParams);
      next.delete("novo");
      setSearchParams(next, { replace: true });
    }
  };

  const handleSelectModelo = (modeloId: string) => {
    setSelectedModeloId(modeloId);
    setLastReconciliation(null);
    const next = new URLSearchParams(searchParams);
    next.delete("modeloId");
    next.set("modelo", modeloId);
    next.delete("pecaId");
    next.delete("peca");
    setSearchParams(next, { replace: true });
  };

  const handleClearPecaHighlight = () => {
    if (searchParams.has("peca") || searchParams.has("pecaId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("peca");
      next.delete("pecaId");
      setSearchParams(next, { replace: true });
    }
  };

  const handleCreateModelo = async (
    input: ModeloCreateInput,
  ): Promise<ModeloComPecasResponse> => {
    const res = await createModeloMutation.mutateAsync(input);
    setLastReconciliation(null);
    setSelectedModeloId(res.modelo.id);
    const next = new URLSearchParams(searchParams);
    next.delete("novo");
    next.delete("modeloId");
    next.set("modelo", res.modelo.id);
    setSearchParams(next, { replace: true });
    setIsCreateDialogOpen(false);
    return res;
  };

  const handleUpdateModelo = async (
    modeloId: string,
    data: ModeloUpdateRequest,
  ): Promise<ModeloResponse> => {
    const updated = await updateModeloMutation.mutateAsync({ modeloId, data });
    if (useViewerStore.getState().activeModeloId === updated.id) {
      useViewerStore.getState().setDisplayUnit(updated.unidade_medida);
    }
    return updated;
  };

  const handleReplaceGlb = async (
    modeloId: string,
    arquivoGlb: File,
  ): Promise<ModeloConciliacaoResponse> => {
    const res = await replaceGlbMutation.mutateAsync({ modeloId, arquivoGlb });
    setLastReconciliation(res.conciliacao);
    return res;
  };

  const handleDeleteModelo = async (modeloId: string) => {
    setListError(null);
    try {
      await deleteModeloMutation.mutateAsync(modeloId);
      if (selectedModeloId === modeloId) {
        setSelectedModeloId(null);
        setLastReconciliation(null);
        const next = new URLSearchParams(searchParams);
        next.delete("modelo");
        next.delete("modeloId");
        next.delete("peca");
        next.delete("pecaId");
        setSearchParams(next, { replace: true });
      }
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Erro ao excluir modelo.",
      );
    }
  };

  const activeCacheBustedGlbUrl = activeModelo
    ? buildGlbUrl(
        activeModelo.glb_download_url,
        activeModelo.glb_versao,
        activeModelo.glb_sha256,
      )
    : null;

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 px-8 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline-subtle pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-ink-subtle">
            Gestão Técnica & Conciliação Não-Destrutiva
          </p>
          <h1 className="mt-1 font-serif text-4xl text-ink-primary md:text-5xl">
            Modelos & <span className="italic">Peças</span>
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Cadastre arquivos <span className="font-mono">.glb</span>, gerencie versões sem perder edições manuais e vincule acabamentos padronizados.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreateDialogOpen(true)}
          className="inline-flex h-12 items-center gap-2 rounded bg-brand-off-black px-6 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Cadastrar Modelo (.glb)</span>
        </button>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <ModelRegistryList
            modelos={modelos}
            total={totalModelos}
            limit={MODELOS_PAGE_LIMIT}
            offset={offset}
            search={search}
            selectedModeloId={activeModelo?.id ?? null}
            isLoading={modelosListQuery.isLoading}
            isDeleting={deleteModeloMutation.isPending}
            errorMessage={
              listError ??
              (modelosListQuery.error instanceof Error
                ? modelosListQuery.error.message
                : null)
            }
            onSearchChange={(val) => {
              setSearch(val);
              setOffset(0);
            }}
            onPageChange={setOffset}
            onSelectModelo={handleSelectModelo}
            onEditModelo={(m) => handleSelectModelo(m.id)}
            onDeleteModelo={handleDeleteModelo}
          />
        </div>

        <div className="lg:col-span-7">
          {isCreateDialogOpen ? (
            <div className="flex h-full flex-col items-center justify-center rounded border border-dashed border-outline-base bg-surface p-8 text-center">
              <p className="text-sm font-medium text-ink-primary">
                Formulário de novo cadastro aberto na janela modal.
              </p>
              <p className="mt-1 text-xs text-ink-subtle">
                Conclua ou feche o modal para editar o modelo selecionado aqui.
              </p>
            </div>
          ) : (
            <ModelUploadForm
              mode={activeModelo ? "edit" : "create"}
              modelo={activeModelo}
              isSubmittingMetadata={
                activeModelo
                  ? updateModeloMutation.isPending
                  : createModeloMutation.isPending
              }
              isReplacingGlb={replaceGlbMutation.isPending}
              onCreateModelo={handleCreateModelo}
              onUpdateModelo={handleUpdateModelo}
              onReplaceGlb={handleReplaceGlb}
            />
          )}
        </div>
      </div>

      {lastReconciliation ? (
        <ReconciliationBanner
          conciliacao={lastReconciliation}
          codModelo={activeModelo?.cod_modelo}
          onDismiss={() => setLastReconciliation(null)}
        />
      ) : null}

      {activeModelo ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-outline-subtle bg-surface-card px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink-primary">
                Contorno para Configurador 3D:
              </span>
              {activeModelo.contorno_poligono ? (
                <span className="px-2 py-0.5 rounded-xs bg-success-container border border-success-border font-mono text-[11px] font-medium text-success-text">
                  Polígono customizado · {activeModelo.contorno_poligono.vertices.length} lados
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-xs bg-surface-subtle border border-outline-subtle font-mono text-[11px] text-ink-muted">
                  Bounding Box automática
                </span>
              )}
              {isRuleEmpty(activeModelo.regras_acabamento) ? (
                <span className="px-2 py-0.5 rounded-xs bg-surface-subtle border border-outline-subtle font-mono text-[11px] text-ink-muted">
                  Acabamentos: todos liberados
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-xs bg-brand-off-white border border-brand-off-black font-mono text-[11px] font-medium text-brand-off-black">
                  Acabamentos: regra ativa
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeCacheBustedGlbUrl ? (
                <span className="hidden md:inline font-mono text-[11px] text-ink-subtle">
                  Asset ativo: {activeCacheBustedGlbUrl}
                </span>
              ) : null}
              <button
                type="button"
                onClick={openFinishRulesDialog}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Regras de Acabamento (Modelo)</span>
              </button>
              <Link
                to={`/contornos?modeloId=${activeModelo.id}`}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xs border border-brand-off-black text-xs font-medium text-brand-off-black hover:bg-brand-off-black hover:text-brand-off-white transition-colors"
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Configurar Contorno (Topo)</span>
              </Link>
            </div>
          </div>
          <PartsDataTable
            modelo={activeModelo}
            highlightedPecaId={urlPecaId}
            onHighlightClear={handleClearPecaHighlight}
          />
        </div>
      ) : null}

      {/* New Model Upload Native Modal <dialog> (opened via + Cadastrar Modelo or ?novo=1) */}
      <dialog
        ref={createDialogRef}
        aria-labelledby={createDialogTitleId}
        onClose={() => {
          if (createDialogRef.current) {
            createDialogRef.current.returnValue = "";
          }
          closeCreateDialog();
        }}
        className="w-full max-w-2xl rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="mb-4 flex items-center justify-between border-b border-outline-subtle pb-3">
          <h1
            id={createDialogTitleId}
            className="text-xl font-medium text-ink-primary"
          >
            Novo Modelo 3D (.glb)
          </h1>
          <button
            type="button"
            onClick={closeCreateDialog}
            aria-label="Fechar cadastro de modelo"
            className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {isCreateDialogOpen ? (
          <ModelUploadForm
            mode="create"
            modelo={null}
            isSubmittingMetadata={createModeloMutation.isPending}
            onCreateModelo={handleCreateModelo}
            onUpdateModelo={handleUpdateModelo}
            onReplaceGlb={handleReplaceGlb}
            onCancelCreate={closeCreateDialog}
          />
        ) : null}
      </dialog>

      {/* Model-level Finish Rules Native Modal <dialog> */}
      <dialog
        ref={finishRulesDialogRef}
        aria-labelledby={finishRulesDialogTitleId}
        onClose={() => {
          if (finishRulesDialogRef.current) {
            finishRulesDialogRef.current.returnValue = "";
          }
          closeFinishRulesDialog();
        }}
        className="w-full max-w-2xl rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-subtle pb-3">
          <div>
            <h1
              id={finishRulesDialogTitleId}
              className="text-xl font-medium text-ink-primary"
            >
              Regras de Acabamento · {activeModelo?.cod_modelo}
            </h1>
            <p className="mt-0.5 text-xs text-ink-subtle">
              Defina categorias ou acabamentos específicos permitidos e banidos
              no Configurador 3D. Subconjuntos sem regra própria herdam esta
              configuração.
            </p>
          </div>
          <button
            type="button"
            onClick={closeFinishRulesDialog}
            aria-label="Fechar regras de acabamento do modelo"
            className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {finishRulesError ? (
          <div
            role="alert"
            className="mb-4 rounded border border-error-border bg-error-container px-3 py-2 text-xs text-error-text"
          >
            {finishRulesError}
          </div>
        ) : null}

        {isFinishRulesDialogOpen && activeModelo ? (
          <div className="space-y-4">
            <FinishRulesEditor
              value={draftModelRules}
              acabamentos={acabamentosQuery.data?.items ?? []}
              onChange={setDraftModelRules}
              inheritHint="Em branco: qualquer acabamento cadastrado no catálogo poderá ser aplicado no Configurador 3D."
            />

            <div className="flex justify-end gap-3 border-t border-outline-subtle pt-4">
              <button
                type="button"
                onClick={closeFinishRulesDialog}
                className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={updateModeloMutation.isPending}
                onClick={() => {
                  void handleSaveModelFinishRules();
                }}
                className="h-10 rounded bg-brand-off-black px-5 text-sm font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {updateModeloMutation.isPending
                  ? "Salvando..."
                  : "Salvar Regras"}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </main>
  );
}
