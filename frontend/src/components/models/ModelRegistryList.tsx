import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Box,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Search,
  Trash2,
} from "lucide-react";
import type { ModeloResponse } from "../../api/types";

export interface ModelRegistryListProps {
  modelos: ModeloResponse[];
  total: number;
  limit: number;
  offset: number;
  search: string;
  selectedModeloId: string | null;
  isLoading: boolean;
  isDeleting?: boolean;
  errorMessage?: string | null;
  onSearchChange: (value: string) => void;
  onPageChange: (nextOffset: number) => void;
  onSelectModelo: (modeloId: string) => void;
  onEditModelo: (modelo: ModeloResponse) => void;
  onDeleteModelo: (modeloId: string) => Promise<void> | void;
}

export function ModelRegistryList({
  modelos,
  total,
  limit,
  offset,
  search,
  selectedModeloId,
  isLoading,
  isDeleting = false,
  errorMessage,
  onSearchChange,
  onPageChange,
  onSelectModelo,
  onEditModelo,
  onDeleteModelo,
}: ModelRegistryListProps) {
  const searchInputId = useId();
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteTitleId = useId();
  const [pendingDeleteModelo, setPendingDeleteModelo] =
    useState<ModeloResponse | null>(null);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (pendingDeleteModelo && !dialog.open) {
      dialog.showModal();
    } else if (!pendingDeleteModelo && dialog.open) {
      dialog.close();
    }
  }, [pendingDeleteModelo]);

  const handleConfirmDelete = async () => {
    if (!pendingDeleteModelo) return;
    await onDeleteModelo(pendingDeleteModelo.id);
    setPendingDeleteModelo(null);
  };

  const canGoPrev = offset > 0;
  const canGoNext = offset + limit < total;

  return (
    <section
      aria-label="Modelos Cadastrados"
      className="flex flex-col rounded border border-outline-subtle bg-surface-card p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-medium text-ink-primary">
            Modelos Cadastrados
          </h2>
          <p className="text-xs text-ink-subtle">
            {total} {total === 1 ? "modelo no acervo" : "modelos no acervo"}
          </p>
        </div>
      </div>

      <div className="mb-4">
        <label htmlFor={searchInputId} className="sr-only">
          Buscar modelos cadastrados
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar por código, nome ou cód. externo..."
            className="h-10 w-full rounded border border-outline-base bg-surface-card pl-9 pr-3 text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
          />
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mb-4 rounded border border-error-border bg-error-container px-3 py-2 text-xs text-error-text"
        >
          {errorMessage}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-28 animate-pulse rounded border border-outline-subtle bg-surface-subtle"
            />
          ))}
        </div>
      ) : modelos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-dashed border-outline-base bg-surface px-4 py-10 text-center">
          <Box className="mb-2 h-8 w-8 text-ink-subtle" aria-hidden="true" />
          <p className="text-sm font-medium text-ink-primary">
            Nenhum modelo encontrado
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {search.trim()
              ? "Tente ajustar o termo de busca ou limpar o filtro."
              : "Cadastre um arquivo .glb ao lado para extrair as peças automaticamente."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3" data-testid="model-registry-list">
          {modelos.map((modelo) => {
            const isSelected = modelo.id === selectedModeloId;
            return (
              <li key={modelo.id}>
                <article
                  className={`rounded p-4 transition-colors ${
                    isSelected
                      ? "border-[1.5px] border-outline-strong bg-brand-off-white/50"
                      : "border border-outline-subtle bg-surface-card hover:bg-brand-off-white/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectModelo(modelo.id)}
                      className="min-w-0 flex-1 text-left focus:outline-none"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-medium tabular-nums text-ink-primary">
                          {modelo.cod_modelo}
                        </span>
                        <span className="rounded-xs border border-outline-subtle bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] uppercase text-ink-muted">
                          {modelo.unidade_medida}
                        </span>
                        <span className="rounded-xs border border-outline-subtle bg-surface-card px-1.5 py-0.5 text-[11px] text-ink-muted">
                          {modelo.total_pecas}{" "}
                          {modelo.total_pecas === 1 ? "peça" : "peças"}
                        </span>
                      </div>

                      <h3 className="mt-1 truncate font-serif text-xl text-ink-primary">
                        {modelo.nome || modelo.cod_modelo}
                      </h3>

                      {modelo.descricao ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                          {modelo.descricao}
                        </p>
                      ) : null}

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                        <span className="font-mono tabular-nums">
                          v{modelo.glb_versao} · sha256:
                          {modelo.glb_sha256.slice(0, 8)}
                        </span>
                        {modelo.codigo_produto_externo ? (
                          <span className="font-mono tabular-nums">
                            · Ext: {modelo.codigo_produto_externo}
                          </span>
                        ) : null}
                       </div>

                      {modelo.tags_otimizacao && modelo.tags_otimizacao.length > 0 ? (
                        <div
                          className="mt-2 flex flex-wrap gap-1.5"
                          data-testid="tags-otimizacao"
                        >
                          {modelo.tags_otimizacao.includes("triangulos_altos") ? (
                            <span
                              className="rounded-xs border border-warning-border bg-warning-container px-2 py-0.5 text-[11px] font-medium text-warning-text"
                              title="Acima do teto de triângulos; candidato à otimização"
                            >
                              Otimizar: {modelo.glb_metricas?.total_triangulos.toLocaleString("pt-BR")} triângulos
                            </span>
                          ) : null}
                          {modelo.tags_otimizacao.includes("primitives_altas") ? (
                            <span
                              className="rounded-xs border border-warning-border bg-warning-container px-2 py-0.5 text-[11px] font-medium text-warning-text"
                              title="Muitas primitives (draw calls); candidato à otimização"
                            >
                              Otimizar: {modelo.glb_metricas?.total_primitives.toLocaleString("pt-BR")} primitives
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {modelo.pecas_pendentes_revisao > 0 ||
                      modelo.pecas_ausentes_no_3d > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {modelo.pecas_pendentes_revisao > 0 ? (
                            <span className="rounded-xs border border-warning-border bg-warning-container px-2 py-0.5 text-[11px] font-medium text-warning-text">
                              {modelo.pecas_pendentes_revisao} pendente(s) revisão
                            </span>
                          ) : null}
                          {modelo.pecas_ausentes_no_3d > 0 ? (
                            <span className="rounded-xs border border-error-border bg-error-container px-2 py-0.5 text-[11px] font-medium text-error-text">
                              {modelo.pecas_ausentes_no_3d} ausente(s) no 3D
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditModelo(modelo)}
                        aria-label={`Editar modelo ${modelo.cod_modelo}`}
                        title="Editar metadados e .glb"
                        className="rounded-xs border border-outline-subtle bg-surface-card p-1.5 text-ink-muted transition-colors hover:border-outline-strong hover:text-ink-primary"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteModelo(modelo)}
                        aria-label={`Excluir modelo ${modelo.cod_modelo}`}
                        title="Excluir modelo"
                        className="rounded-xs border border-outline-subtle bg-surface-card p-1.5 text-ink-muted transition-colors hover:border-error-border hover:bg-error-container hover:text-error-text"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline-subtle pt-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectModelo(modelo.id)}
                      className="text-xs font-medium text-ink-muted hover:text-ink-primary"
                    >
                      {isSelected ? "Modelo selecionado" : "Ver peças do modelo"}
                    </button>
                    <Link
                      to={`/?modelo=${encodeURIComponent(modelo.id)}`}
                      className="inline-flex items-center gap-1.5 rounded-xs border border-outline-strong px-3 py-1.5 text-xs font-medium text-brand-off-black transition-colors hover:bg-brand-off-black hover:text-brand-off-white"
                    >
                      <span>Abrir no Visualizador 3D</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {total > limit ? (
        <div className="mt-4 flex items-center justify-between border-t border-outline-subtle pt-3 text-xs text-ink-muted">
          <span className="tabular-nums">
            Exibindo {offset + 1}–{Math.min(offset + limit, total)} de {total}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
              className="inline-flex items-center gap-1 rounded-xs border border-outline-base px-2.5 py-1 text-xs disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Anterior
            </button>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => onPageChange(offset + limit)}
              className="inline-flex items-center gap-1 rounded-xs border border-outline-base px-2.5 py-1 text-xs disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteTitleId}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setPendingDeleteModelo(null);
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
              Excluir modelo 3D?
            </h1>
            <p className="text-sm text-ink-muted">
              Esta ação excluirá permanentemente o modelo{" "}
              <span className="font-mono font-medium text-ink-primary">
                {pendingDeleteModelo?.cod_modelo}
              </span>
              , todas as suas peças cadastradas e o arquivo{" "}
              <span className="font-mono">.glb</span> associado.
            </p>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setPendingDeleteModelo(null)}
            className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => {
              void handleConfirmDelete();
            }}
            className="h-10 rounded border border-error-border bg-error-container px-4 text-sm font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting ? "Excluindo..." : "Confirmar Exclusão"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
