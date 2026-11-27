import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Layers, Plus } from "lucide-react";
import {
  useAcabamentosList,
  useCreateAcabamento,
  useDeleteAcabamento,
  useDeleteAcabamentoMaterialUsdz,
  useUpdateAcabamento,
  useUploadAcabamentoMaterialUsdz,
} from "../api/acabamentos";
import { ApiError } from "../api/client";
import type {
  AcabamentoCreateRequest,
  AcabamentoResponse,
  AcabamentoUpdateRequest,
  CategoriaAcabamento,
} from "../api/types";
import { BatchFinishModal } from "../components/finishes/BatchFinishModal";
import { FinishCatalogTable } from "../components/finishes/FinishCatalogTable";
import { FinishEditorPanel } from "../components/finishes/FinishEditorPanel";

const FINISHES_PAGE_LIMIT = 100;

export function FinishesPage() {
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteTitleId = useId();

  const [selectedCategory, setSelectedCategory] = useState<
    CategoriaAcabamento | "todos"
  >("todos");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [editingFinish, setEditingFinish] = useState<AcabamentoResponse | null>(
    null,
  );
  const [pendingDeleteFinish, setPendingDeleteFinish] =
    useState<AcabamentoResponse | null>(null);
  const [deleteErrorBanner, setDeleteErrorBanner] = useState<string | null>(
    null,
  );
  // undefined = closed; null = open without preselected finish; string = open preselected
  const [batchFinishTargetId, setBatchFinishTargetId] = useState<
    string | null | undefined
  >(undefined);

  const listQuery = useAcabamentosList({
    categoria: selectedCategory === "todos" ? undefined : selectedCategory,
    search,
    limit: FINISHES_PAGE_LIMIT,
    offset,
  });

  const createMutation = useCreateAcabamento();
  const updateMutation = useUpdateAcabamento();
  const deleteMutation = useDeleteAcabamento();
  const uploadUsdzMutation = useUploadAcabamentoMaterialUsdz();
  const deleteUsdzMutation = useDeleteAcabamentoMaterialUsdz();

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (pendingDeleteFinish && !dialog.open) {
      dialog.showModal();
    } else if (!pendingDeleteFinish && dialog.open) {
      dialog.close();
    }
  }, [pendingDeleteFinish]);

  const handleCreateFinish = async (
    payload: AcabamentoCreateRequest,
  ): Promise<AcabamentoResponse> => {
    setDeleteErrorBanner(null);
    const created = await createMutation.mutateAsync(payload);
    return created;
  };

  const handleUpdateFinish = async (
    acabamentoId: string,
    payload: AcabamentoUpdateRequest,
  ): Promise<AcabamentoResponse> => {
    setDeleteErrorBanner(null);
    const updated = await updateMutation.mutateAsync({
      acabamentoId,
      data: payload,
    });
    setEditingFinish(updated);
    return updated;
  };

  const handleUploadUsdz = async (
    acabamentoId: string,
    file: File,
    atualizarCorHex: boolean,
  ): Promise<AcabamentoResponse> => {
    setDeleteErrorBanner(null);
    const updated = await uploadUsdzMutation.mutateAsync({
      acabamentoId,
      file,
      atualizarCorHex,
    });
    if (editingFinish?.id === updated.id) {
      setEditingFinish(updated);
    }
    return updated;
  };

  const handleDeleteUsdz = async (
    acabamentoId: string,
  ): Promise<AcabamentoResponse> => {
    setDeleteErrorBanner(null);
    const updated = await deleteUsdzMutation.mutateAsync(acabamentoId);
    setEditingFinish(updated);
    return updated;
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteFinish) return;
    setDeleteErrorBanner(null);
    try {
      await deleteMutation.mutateAsync(pendingDeleteFinish.id);
      if (editingFinish?.id === pendingDeleteFinish.id) {
        setEditingFinish(null);
      }
      setPendingDeleteFinish(null);
    } catch (err) {
      setPendingDeleteFinish(null);
      if (err instanceof ApiError && err.error_code === "ACABAMENTO_IN_USE") {
        const linkedCount =
          err.details.find((d) => typeof d.pecas_vinculadas_count === "number")
            ?.pecas_vinculadas_count ?? pendingDeleteFinish.pecas_vinculadas_count;
        setDeleteErrorBanner(
          `${err.message} (${linkedCount} ${
            linkedCount === 1 ? "peça vinculada" : "peças vinculadas"
          }).`,
        );
        return;
      }
      setDeleteErrorBanner(
        err instanceof Error
          ? err.message
          : "Erro ao excluir acabamento do catálogo.",
      );
    }
  };

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 px-8 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline-subtle pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-ink-subtle">
            Padronização de Materiais PBR
          </p>
          <h1 className="mt-1 font-serif text-4xl text-ink-primary md:text-5xl">
            Catálogo de <span className="italic">Acabamentos</span>
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
            <span>
              Gerencie acabamentos de madeira, laca, pintura eletrostática e tecido com proteção contra exclusão em uso.
            </span>
            <span className="rounded-xs border border-outline-subtle bg-surface-card px-2.5 py-0.5 font-mono text-xs tabular-nums text-ink-primary">
              {total} {total === 1 ? "material ativo" : "materiais ativos"} · 4
              categorias padronizadas
            </span>
          </div>
        </div>

        {/* §2.4 Mandatory Override: NO "Sincronizar GLB" action here */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setDeleteErrorBanner(null);
              setBatchFinishTargetId(editingFinish?.id ?? null);
            }}
            className="inline-flex h-12 items-center gap-2 rounded border border-outline-strong bg-surface-card px-5 text-sm font-medium text-brand-off-black transition-colors hover:bg-brand-off-white"
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Aplicar em Lote</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDeleteErrorBanner(null);
              setEditingFinish(null);
            }}
            className="inline-flex h-12 items-center gap-2 rounded bg-brand-off-black px-6 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Novo Acabamento</span>
          </button>
        </div>
      </header>

      {deleteErrorBanner ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded border border-error-border bg-error-container px-4 py-3 text-sm text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{deleteErrorBanner}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <FinishCatalogTable
            items={items}
            total={total}
            limit={FINISHES_PAGE_LIMIT}
            offset={offset}
            selectedCategory={selectedCategory}
            search={search}
            selectedFinishId={editingFinish?.id ?? null}
            isLoading={listQuery.isLoading}
            onCategoryChange={(cat) => {
              setSelectedCategory(cat);
              setOffset(0);
            }}
            onSearchChange={(val) => {
              setSearch(val);
              setOffset(0);
            }}
            onPageChange={setOffset}
            onSelectFinish={(finish) => {
              setDeleteErrorBanner(null);
              setEditingFinish(finish);
            }}
            onRequestDeleteFinish={(finish) => {
              setDeleteErrorBanner(null);
              setPendingDeleteFinish(finish);
            }}
            onApplyFinishBatch={(finish) => {
              setDeleteErrorBanner(null);
              setBatchFinishTargetId(finish.id);
            }}
          />
        </div>

        <div className="lg:col-span-5">
          <FinishEditorPanel
            finish={editingFinish}
            isSaving={createMutation.isPending || updateMutation.isPending}
            isDeleting={deleteMutation.isPending}
            isUploadingUsdz={uploadUsdzMutation.isPending}
            isDeletingUsdz={deleteUsdzMutation.isPending}
            externalError={deleteErrorBanner}
            onCreate={handleCreateFinish}
            onUpdate={handleUpdateFinish}
            onUploadUsdz={handleUploadUsdz}
            onDeleteUsdz={handleDeleteUsdz}
            onRequestDelete={(finish) => {
              setDeleteErrorBanner(null);
              setPendingDeleteFinish(finish);
            }}
            onResetToCreate={() => {
              setDeleteErrorBanner(null);
              setEditingFinish(null);
            }}
            onApplyFinishBatch={(finish) => {
              setDeleteErrorBanner(null);
              setBatchFinishTargetId(finish.id);
            }}
          />
        </div>
      </div>

      {/* Delete Finish Native Modal <dialog> */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteTitleId}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setPendingDeleteFinish(null);
        }}
        className="w-full max-w-md rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-error-text"
            aria-hidden="true"
          />
          <div className="space-y-2">
            <h1 id={deleteTitleId} className="text-lg font-medium text-ink-primary">
              Excluir acabamento do catálogo?
            </h1>
            <p className="text-sm text-ink-muted">
              Confirma a exclusão do acabamento{" "}
              <span className="font-mono font-medium text-ink-primary">
                {pendingDeleteFinish?.codigo_acabamento}
              </span>{" "}
              ({pendingDeleteFinish?.descricao})?
            </p>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setPendingDeleteFinish(null)}
            className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleteMutation.isPending}
            onClick={() => {
              void handleConfirmDelete();
            }}
            className="h-10 rounded border border-error-border bg-error-container px-4 text-sm font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {deleteMutation.isPending ? "Excluindo..." : "Confirmar Exclusão"}
          </button>
        </div>
      </dialog>

      <BatchFinishModal
        isOpen={batchFinishTargetId !== undefined}
        initialAcabamentoId={batchFinishTargetId ?? null}
        onClose={() => setBatchFinishTargetId(undefined)}
      />
    </main>
  );
}
