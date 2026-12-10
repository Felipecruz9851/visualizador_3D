import { useId } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Layers,
  Palette,
  Search,
  Trash2,
} from "lucide-react";
import { resolveApiUrl } from "../../api/client";
import type {
  AcabamentoResponse,
  CategoriaAcabamento,
} from "../../api/types";

export const CATEGORY_LABELS: Record<CategoriaAcabamento, string> = {
  madeira: "Madeira",
  laca: "Laca",
  pintura_eletrostatica: "Pintura Eletrostática",
  tecido: "Tecido",
};

const CATEGORY_TABS: Array<{
  value: CategoriaAcabamento | "todos";
  label: string;
}> = [
  { value: "todos", label: "Todos" },
  { value: "madeira", label: "Madeira" },
  { value: "laca", label: "Laca" },
  { value: "pintura_eletrostatica", label: "Pintura Eletrostática" },
  { value: "tecido", label: "Tecido" },
];

export interface FinishCatalogTableProps {
  items: AcabamentoResponse[];
  total: number;
  limit: number;
  offset: number;
  selectedCategory: CategoriaAcabamento | "todos";
  search: string;
  selectedFinishId: string | null;
  isLoading: boolean;
  onCategoryChange: (cat: CategoriaAcabamento | "todos") => void;
  onSearchChange: (value: string) => void;
  onPageChange: (nextOffset: number) => void;
  onSelectFinish: (finish: AcabamentoResponse) => void;
  onRequestDeleteFinish: (finish: AcabamentoResponse) => void;
  onApplyFinishBatch?: (finish: AcabamentoResponse) => void;
}

function formatCategorySummary(item: AcabamentoResponse): string {
  switch (item.categoria) {
    case "madeira":
      return `Lâmina: ${item.codigo_lamina ?? "—"}`;
    case "laca":
      return `Cor: ${item.cor_codigo ?? "—"} · ${item.brilho ?? "—"}`;
    case "pintura_eletrostatica":
      return `Cor: ${item.cor_codigo ?? "—"} · ${item.textura ?? "—"}`;
    case "tecido":
      return `Tecido: ${item.codigo_tecido ?? "—"}`;
  }
}

export function FinishCatalogTable({
  items,
  total,
  limit,
  offset,
  selectedCategory,
  search,
  selectedFinishId,
  isLoading,
  onCategoryChange,
  onSearchChange,
  onPageChange,
  onSelectFinish,
  onRequestDeleteFinish,
  onApplyFinishBatch,
}: FinishCatalogTableProps) {
  const captionId = useId();
  const searchInputId = useId();

  const canGoPrev = offset > 0;
  const canGoNext = offset + limit < total;

  return (
    <section
      aria-label="Tabela do Catálogo de Acabamentos"
      className="rounded border border-outline-subtle bg-surface-card p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Filtrar por categoria" className="flex flex-wrap gap-1.5">
          {CATEGORY_TABS.map((tab) => {
            const active = selectedCategory === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onCategoryChange(tab.value)}
                className={`rounded-xs border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-outline-strong bg-brand-off-black text-brand-off-white"
                    : "border-outline-subtle bg-surface-subtle text-ink-muted hover:border-outline-base hover:text-ink-primary"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor={searchInputId} className="sr-only">
            Buscar acabamento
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
              placeholder="Buscar código ou descrição..."
              className="h-9 w-full rounded border border-outline-base bg-surface-card pl-9 pr-3 text-xs text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-12 animate-pulse rounded border border-outline-subtle bg-surface-subtle"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-dashed border-outline-base bg-surface px-4 py-12 text-center">
          <Palette className="mb-2 h-8 w-8 text-ink-subtle" aria-hidden="true" />
          <p className="text-sm font-medium text-ink-primary">
            Nenhum acabamento encontrado
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            Cadastre um novo acabamento no painel ao lado ou limpe os filtros aplicados.
          </p>
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="table-wrapper max-h-[600px] rounded border border-outline-subtle"
        >
          <table className="w-full text-left text-sm">
            <caption id={captionId} className="sr-only">
              Catálogo padronizado de acabamentos
            </caption>
            <thead>
              <tr className="border-b border-outline-subtle bg-surface-subtle text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                <th scope="col" className="px-4 py-3">
                  Acabamento
                </th>
                <th scope="col" className="px-4 py-3">
                  Descrição
                </th>
                <th scope="col" className="px-4 py-3">
                  Categoria
                </th>
                <th scope="col" className="px-4 py-3">
                  Atributos
                </th>
                <th scope="col" className="px-4 py-3 text-center">
                  Vínculos
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-subtle">
              {items.map((item) => {
                const isSelected = item.id === selectedFinishId;
                const isInUse = item.pecas_vinculadas_count > 0;
                return (
                  <tr
                    key={item.id}
                    className={`transition-colors ${
                      isSelected
                        ? "bg-brand-off-white"
                        : "bg-surface-card hover:bg-brand-off-white/40"
                    }`}
                  >
                    <th scope="row" className="whitespace-nowrap px-4 py-3 font-normal">
                      <div className="flex items-center gap-2.5">
                        {item.material_preview_url ? (
                          <img
                            src={resolveApiUrl(item.material_preview_url)}
                            alt=""
                            aria-hidden="true"
                            className="h-5 w-5 shrink-0 rounded-full border border-outline-base object-cover"
                          />
                        ) : (
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-outline-base"
                            style={{ backgroundColor: item.cor_hex || "#9CA3AF" }}
                            aria-hidden="true"
                          />
                        )}
                        <div>
                          <div className="font-mono text-xs font-medium text-ink-primary">
                            {item.codigo_acabamento}
                          </div>
                          <div className="font-mono text-[11px] tabular-nums text-ink-subtle">
                            {item.cor_hex}
                          </div>
                        </div>
                      </div>
                    </th>
                    <td className="px-4 py-3 text-xs text-ink-primary">
                      {item.descricao}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="rounded-xs border border-outline-subtle bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                          {CATEGORY_LABELS[item.categoria]}
                        </span>
                        {item.possui_material_usdz ? (
                          <span className="rounded-xs border border-outline-strong bg-brand-off-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-brand-off-black">
                            USDZ
                          </span>
                        ) : null}
                        {(item.rotacao_padrao_graus ?? 0) !== 0 ? (
                          <span
                            title="Rotação padrão do material"
                            className="rounded-xs border border-outline-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-muted"
                          >
                            Rot. {item.rotacao_padrao_graus}°
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-ink-muted">
                      {formatCategorySummary(item)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-center">
                      <span
                        className={`inline-flex items-center rounded-xs border px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${
                          isInUse
                            ? "border-warning-border bg-warning-container text-warning-text"
                            : "border-success-border bg-success-container text-success-text"
                        }`}
                      >
                        {item.pecas_vinculadas_count}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {onApplyFinishBatch ? (
                          <button
                            type="button"
                            onClick={() => onApplyFinishBatch(item)}
                            aria-label={`Aplicar acabamento ${item.codigo_acabamento} em lote`}
                            className="inline-flex items-center gap-1 rounded-xs border border-outline-strong bg-surface-card px-2.5 py-1 text-xs font-medium text-brand-off-black transition-colors hover:bg-brand-off-black hover:text-brand-off-white"
                          >
                            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Aplicar</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onSelectFinish(item)}
                          aria-label={`Editar acabamento ${item.codigo_acabamento}`}
                          className="inline-flex items-center gap-1 rounded-xs border border-outline-subtle bg-surface-card px-2.5 py-1 text-xs font-medium text-ink-primary transition-colors hover:border-outline-strong"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          disabled={isInUse}
                          onClick={() => onRequestDeleteFinish(item)}
                          aria-label={`Excluir acabamento ${item.codigo_acabamento}`}
                          title={
                            isInUse
                              ? `Vinculado a ${item.pecas_vinculadas_count} peça(s)`
                              : "Excluir acabamento"
                          }
                          className="inline-flex items-center gap-1 rounded-xs border border-outline-subtle bg-surface-card px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-error-border hover:bg-error-container hover:text-error-text disabled:cursor-not-allowed disabled:border-outline-subtle disabled:bg-surface-muted disabled:text-ink-subtle"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Excluir</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-subtle pt-3 text-xs text-ink-muted">
        <span className="tabular-nums">
          {total === 0
            ? "0 acabamentos"
            : `Exibindo ${offset + 1}–${Math.min(offset + limit, total)} de ${total}`}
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
    </section>
  );
}
