import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Focus, Layers, Search } from "lucide-react";
import type { ModeloResponse, PecaResponse, StatusConciliacao } from "../../api/types";
import { isPecaVisivelNaCena, useViewerStore } from "../../store/useViewerStore";
import { FALLBACK_GRAY_HEX } from "../../three/materialResolver";

export interface PartsListPanelProps {
  modelo: ModeloResponse | null;
  pecas: PecaResponse[];
}

type StatusFilterTab = "todas" | "ativas" | "pendentes" | "ocultas";

const STATUS_TABS: Array<{ id: StatusFilterTab; label: string }> = [
  { id: "todas", label: "Todas" },
  { id: "ativas", label: "Ativas" },
  { id: "pendentes", label: "Pendentes" },
  { id: "ocultas", label: "Ocultas" },
];

const STATUS_BADGE_MAP: Record<
  StatusConciliacao,
  { label: string; className: string }
> = {
  ativa: {
    label: "Ativa",
    className: "bg-success-container text-success-text border-success-border",
  },
  pendente_revisao: {
    label: "Pendente",
    className: "bg-warning-container text-warning-text border-warning-border",
  },
  ausente_no_3d: {
    label: "Ausente 3D",
    className: "bg-error-container text-error-text border-error-border",
  },
  ignorada: {
    label: "Ignorada",
    className: "bg-surface-subtle text-ink-muted border-outline-subtle",
  },
};

export function PartsListPanel({ modelo, pecas }: PartsListPanelProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilterTab>("todas");
  const [groupBySubconjunto, setGroupBySubconjunto] = useState(true);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Record<string, boolean>>({});
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  const selectedPecaId = useViewerStore((s) => s.selectedPecaId);
  const hiddenPecaIds = useViewerStore((s) => s.hiddenPecaIds);
  const isolatedPecaId = useViewerStore((s) => s.isolatedPecaId);
  const showIgnored = useViewerStore((s) => s.showIgnored);

  const selectPeca = useViewerStore((s) => s.selectPeca);
  const hoverPeca = useViewerStore((s) => s.hoverPeca);
  const toggleHidePeca = useViewerStore((s) => s.toggleHidePeca);
  const hidePeca = useViewerStore((s) => s.hidePeca);
  const showPeca = useViewerStore((s) => s.showPeca);
  const isolatePeca = useViewerStore((s) => s.isolatePeca);
  const showAllPecas = useViewerStore((s) => s.showAllPecas);
  const setShowIgnored = useViewerStore((s) => s.setShowIgnored);

  useEffect(() => {
    if (!selectedPecaId) {
      return;
    }
    const el = rowRefs.current.get(selectedPecaId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedPecaId]);

  const visibilityState = useMemo(
    () => ({ showIgnored, isolatedPecaId, hiddenPecaIds }),
    [showIgnored, isolatedPecaId, hiddenPecaIds],
  );

  const nonIgnoredOrAllowed = useMemo(
    () =>
      pecas.filter(
        (peca) => showIgnored || peca.status_conciliacao !== "ignorada",
      ),
    [pecas, showIgnored],
  );

  const visibleCount = useMemo(
    () =>
      nonIgnoredOrAllowed.filter(
        (peca) =>
          peca.node_name_3d !== null &&
          isPecaVisivelNaCena(peca, visibilityState),
      ).length,
    [nonIgnoredOrAllowed, visibilityState],
  );

  const filteredPecas = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return nonIgnoredOrAllowed.filter((peca) => {
      if (statusFilter === "ativas" && peca.status_conciliacao !== "ativa") {
        return false;
      }
      if (
        statusFilter === "pendentes" &&
        peca.status_conciliacao !== "pendente_revisao"
      ) {
        return false;
      }
      if (statusFilter === "ocultas") {
        const isVisible = isPecaVisivelNaCena(peca, visibilityState);
        if (peca.node_name_3d === null || isVisible) {
          return false;
        }
      }

      if (!query) {
        return true;
      }
      const rotulo = peca.rotulo_exibicao.toLowerCase();
      const node = (peca.node_name_3d ?? "peça lógica").toLowerCase();
      const codExt = (peca.codigo_peca_externo ?? "").toLowerCase();
      const subNome = (peca.subconjunto_nome ?? "").toLowerCase();
      return (
        rotulo.includes(query) ||
        node.includes(query) ||
        codExt.includes(query) ||
        subNome.includes(query)
      );
    });
  }, [nonIgnoredOrAllowed, searchTerm, statusFilter, visibilityState]);

  const hasAnySubconjunto = useMemo(
    () => nonIgnoredOrAllowed.some((peca) => Boolean(peca.subconjunto_id)),
    [nonIgnoredOrAllowed],
  );

  const groupedSections = useMemo(() => {
    const subMap = new Map<
      string,
      { key: string; title: string; items: PecaResponse[] }
    >();
    const ungrouped: PecaResponse[] = [];

    for (const peca of filteredPecas) {
      if (peca.subconjunto_id && peca.subconjunto_nome) {
        const existing = subMap.get(peca.subconjunto_id);
        if (existing) {
          existing.items.push(peca);
        } else {
          subMap.set(peca.subconjunto_id, {
            key: peca.subconjunto_id,
            title: peca.subconjunto_nome,
            items: [peca],
          });
        }
      } else {
        ungrouped.push(peca);
      }
    }

    const sections = Array.from(subMap.values());
    if (ungrouped.length > 0) {
      sections.push({
        key: "__ungrouped__",
        title: "Sem subconjunto",
        items: ungrouped,
      });
    }
    return sections;
  }, [filteredPecas]);

  const toggleGroupVisibility = (items: PecaResponse[]) => {
    const geometricItems = items.filter((p) => p.node_name_3d !== null);
    if (geometricItems.length === 0) return;
    const anyVisible = geometricItems.some((p) =>
      isPecaVisivelNaCena(p, visibilityState),
    );
    for (const item of geometricItems) {
      if (anyVisible) {
        hidePeca(item.id);
      } else {
        showPeca(item.id);
      }
    }
  };

  const renderPecaRow = (peca: PecaResponse) => {
    const isSelected = selectedPecaId === peca.id;
    const isLogical = peca.node_name_3d === null;
    const isVisible = isPecaVisivelNaCena(peca, visibilityState);
    const isIsolated = isolatedPecaId === peca.id;
    const badge = STATUS_BADGE_MAP[peca.status_conciliacao];

    const swatchColor = peca.atributos
      ? peca.atributos.acabamento.cor_hex
      : peca.usa_cor_padrao_cinza
        ? FALLBACK_GRAY_HEX
        : "#D6D3D1";

    const swatchTitle = peca.atributos
      ? `${peca.atributos.acabamento.codigo_acabamento} (${peca.atributos.acabamento.cor_hex})`
      : peca.usa_cor_padrao_cinza
        ? "Sem material — Cor cinza padrão (#9CA3AF)"
        : "Material original do .glb";

    return (
      <li
        key={peca.id}
        ref={(el) => {
          if (el) {
            rowRefs.current.set(peca.id, el);
          } else {
            rowRefs.current.delete(peca.id);
          }
        }}
        onMouseEnter={() => hoverPeca(peca.id)}
        onMouseLeave={() => hoverPeca(null)}
        className={`rounded p-2.5 transition-colors ${
          isSelected
            ? "border-[1.5px] border-brand-off-black bg-brand-off-white/70"
            : "border border-outline-subtle bg-surface-card hover:bg-brand-off-white/40"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => selectPeca(peca.id)}
            className="flex items-start gap-2.5 text-left min-w-0 flex-1 focus-visible:outline-none"
          >
            <span
              title={swatchTitle}
              aria-hidden="true"
              className="mt-0.5 w-4 h-4 rounded-full shrink-0 border border-outline-base"
              style={{ backgroundColor: swatchColor }}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-medium text-ink-primary truncate">
                  {peca.rotulo_exibicao}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-medium leading-none ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                {isLogical ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-surface-subtle border border-outline-subtle text-[10px] font-medium text-ink-muted">
                    <Layers className="w-2.5 h-2.5" aria-hidden="true" />
                    Peça lógica
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-ink-subtle truncate">
                    {peca.node_name_3d}
                  </span>
                )}
                {peca.subconjunto_nome ? (
                  <span className="px-1.5 py-0.5 rounded-xs bg-surface-subtle border border-outline-subtle text-[10px] font-medium text-ink-muted truncate">
                    {peca.subconjunto_nome}
                  </span>
                ) : null}
              </div>
            </div>
          </button>

          {!isLogical && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => isolatePeca(peca.id)}
                aria-label={`Isolar ${peca.rotulo_exibicao}`}
                aria-pressed={isIsolated}
                title="Isolar peça"
                className={`w-7 h-7 inline-flex items-center justify-center rounded-xs border transition-colors ${
                  isIsolated
                    ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                    : "border-transparent text-ink-muted hover:text-ink-primary hover:bg-surface-subtle"
                }`}
              >
                <Focus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => toggleHidePeca(peca.id)}
                aria-label={
                  isVisible
                    ? `Ocultar ${peca.rotulo_exibicao}`
                    : `Exibir ${peca.rotulo_exibicao}`
                }
                aria-pressed={!isVisible}
                title={isVisible ? "Ocultar na cena" : "Exibir na cena"}
                className={`w-7 h-7 inline-flex items-center justify-center rounded-xs transition-colors ${
                  isVisible
                    ? "text-ink-muted hover:text-ink-primary hover:bg-surface-subtle"
                    : "text-ink-subtle bg-surface-subtle hover:text-ink-primary"
                }`}
              >
                {isVisible ? (
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
      </li>
    );
  };

  return (
    <aside
      aria-label="Lista de Peças do Modelo"
      className="bg-surface-card border-r border-outline-subtle flex flex-col min-h-0 h-full overflow-hidden"
    >
      <div className="shrink-0 p-4 border-b border-outline-subtle space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-medium text-ink-primary leading-tight">
              Peças do Modelo
            </h2>
            {modelo && (
              <p className="font-mono text-[11px] text-ink-muted mt-0.5">
                {modelo.cod_modelo}
              </p>
            )}
          </div>
          <span className="px-2.5 py-1 rounded-full bg-surface-subtle border border-outline-subtle text-[11px] font-medium text-ink-muted tabular-nums">
            {visibleCount} / {nonIgnoredOrAllowed.length}
          </span>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="parts-list-search" className="sr-only">
            Buscar peça ou nó 3D
          </label>
          <input
            id="parts-list-search"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar peça ou nó 3D..."
            className="w-full h-10 pl-9 pr-3 rounded border border-outline-base bg-surface-card text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-brand-off-black focus:outline-none"
          />
        </div>

        {/* Status Filter Chips */}
        <div
          role="group"
          aria-label="Filtrar peças por status"
          className="flex flex-wrap gap-1.5"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`h-7 px-2.5 rounded-xs text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-brand-off-black text-brand-off-white"
                    : "bg-surface-subtle text-ink-muted hover:text-ink-primary border border-outline-subtle"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Incluir ignoradas (default false per Q1) + Mostrar Todas */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showIgnored}
              onChange={(e) => setShowIgnored(e.target.checked)}
              className="w-4 h-4 rounded-xs border-outline-base accent-brand-off-black"
            />
            <span>Incluir ignoradas</span>
          </label>

          <button
            type="button"
            onClick={showAllPecas}
            disabled={!modelo}
            className="text-xs font-medium text-brand-off-black hover:underline disabled:opacity-40"
          >
            Mostrar Todas
          </button>
        </div>

        {hasAnySubconjunto ? (
          <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={groupBySubconjunto}
              onChange={(e) => setGroupBySubconjunto(e.target.checked)}
              className="w-4 h-4 rounded-xs border-outline-base accent-brand-off-black"
            />
            <span>Agrupar por subconjunto</span>
          </label>
        ) : null}
      </div>

      {/* Scrollable Parts List */}
      <div
        data-testid="parts-list-scroll"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 [scrollbar-gutter:stable]"
      >
        {!modelo ? (
          <p className="text-xs text-ink-subtle p-3 text-center">
            Nenhum modelo carregado.
          </p>
        ) : filteredPecas.length === 0 ? (
          <div className="p-4 text-center rounded border border-dashed border-outline-subtle">
            <p className="text-xs text-ink-muted">
              Nenhuma peça encontrada com os filtros atuais.
            </p>
          </div>
        ) : hasAnySubconjunto && groupBySubconjunto ? (
          <div className="space-y-3">
            {groupedSections.map((section) => {
              const collapsed = Boolean(collapsedGroupKeys[section.key]);
              const anyVisible = section.items.some(
                (p) =>
                  p.node_name_3d !== null &&
                  isPecaVisivelNaCena(p, visibilityState),
              );
              const hasGeometric = section.items.some(
                (p) => p.node_name_3d !== null,
              );

              return (
                <section
                  key={section.key}
                  aria-label={`Subconjunto ${section.title}`}
                  className="space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 rounded-xs bg-surface-subtle px-2 py-1.5 border border-outline-subtle">
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() =>
                        setCollapsedGroupKeys((prev) => ({
                          ...prev,
                          [section.key]: !collapsed,
                        }))
                      }
                      className="inline-flex items-center gap-1.5 text-left text-xs font-medium text-ink-primary min-w-0 flex-1"
                    >
                      {collapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{section.title}</span>
                      <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                        ({section.items.length})
                      </span>
                    </button>

                    {hasGeometric ? (
                      <button
                        type="button"
                        onClick={() => toggleGroupVisibility(section.items)}
                        aria-label={
                          anyVisible
                            ? `Ocultar grupo ${section.title}`
                            : `Exibir grupo ${section.title}`
                        }
                        title={anyVisible ? "Ocultar subconjunto" : "Exibir subconjunto"}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-xs text-ink-muted hover:text-ink-primary hover:bg-surface-card"
                      >
                        {anyVisible ? (
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                  </div>

                  {!collapsed ? (
                    <ul className="space-y-2">{section.items.map(renderPecaRow)}</ul>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          <ul className="space-y-2">{filteredPecas.map(renderPecaRow)}</ul>
        )}
      </div>
    </aside>
  );
}

export default PartsListPanel;
