import { useId, useMemo, useState } from "react";
import { Ban, CheckCircle2, RotateCcw, Search } from "lucide-react";
import type {
  AcabamentoResponse,
  CategoriaAcabamento,
  RegrasAcabamento,
} from "../../api/types";
import {
  isAcabamentoAllowedByRule,
  isRuleEmpty,
  normalizeFinishRule,
} from "../../three/configurator/finishFilter";

const CATEGORIA_OPTIONS: Array<{
  value: CategoriaAcabamento;
  label: string;
}> = [
  { value: "madeira", label: "Madeira" },
  { value: "laca", label: "Laca" },
  { value: "pintura_eletrostatica", label: "Pintura Eletrostática" },
  { value: "tecido", label: "Tecido" },
];

const CATEGORIA_LABEL_MAP: Record<CategoriaAcabamento, string> = {
  madeira: "Madeira",
  laca: "Laca",
  pintura_eletrostatica: "Pintura Eletrostática",
  tecido: "Tecido",
};

interface FinishRulesEditorProps {
  value: RegrasAcabamento | null | undefined;
  acabamentos: AcabamentoResponse[];
  onChange: (next: RegrasAcabamento | null) => void;
  inheritHint?: string;
  compact?: boolean;
}

function toggleArrayItem<T extends string>(items: T[], target: T): T[] {
  return items.includes(target)
    ? items.filter((item) => item !== target)
    : [...items, target];
}

export function FinishRulesEditor({
  value,
  acabamentos,
  onChange,
  inheritHint,
  compact = false,
}: FinishRulesEditorProps) {
  const searchId = useId();
  const [search, setSearch] = useState("");

  const currentRule: RegrasAcabamento = useMemo(
    () => ({
      categorias_permitidas: [...(value?.categorias_permitidas ?? [])],
      acabamentos_permitidos_ids: [...(value?.acabamentos_permitidos_ids ?? [])],
      categorias_banidas: [...(value?.categorias_banidas ?? [])],
      acabamentos_banidos_ids: [...(value?.acabamentos_banidos_ids ?? [])],
    }),
    [value],
  );

  const ruleIsBlank = isRuleEmpty(currentRule);

  const allowedCount = useMemo(
    () =>
      acabamentos.filter((acab) =>
        isAcabamentoAllowedByRule(acab, ruleIsBlank ? null : currentRule),
      ).length,
    [acabamentos, currentRule, ruleIsBlank],
  );

  const filteredAcabamentos = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...acabamentos].sort((a, b) =>
      `${a.categoria}:${a.codigo_acabamento}`.localeCompare(
        `${b.categoria}:${b.codigo_acabamento}`,
      ),
    );
    if (!q) return sorted;
    return sorted.filter(
      (a) =>
        a.descricao.toLowerCase().includes(q) ||
        a.codigo_acabamento.toLowerCase().includes(q) ||
        CATEGORIA_LABEL_MAP[a.categoria].toLowerCase().includes(q),
    );
  }, [acabamentos, search]);

  const emitRule = (next: RegrasAcabamento) => {
    onChange(normalizeFinishRule(next));
  };

  const handleToggleAllowedCategory = (categoria: CategoriaAcabamento) => {
    const nextAllowed = toggleArrayItem(
      currentRule.categorias_permitidas,
      categoria,
    );
    const nextBanned = nextAllowed.includes(categoria)
      ? currentRule.categorias_banidas.filter((c) => c !== categoria)
      : currentRule.categorias_banidas;
    emitRule({
      ...currentRule,
      categorias_permitidas: nextAllowed,
      categorias_banidas: nextBanned,
    });
  };

  const handleToggleBannedCategory = (categoria: CategoriaAcabamento) => {
    const nextBanned = toggleArrayItem(
      currentRule.categorias_banidas,
      categoria,
    );
    const nextAllowed = nextBanned.includes(categoria)
      ? currentRule.categorias_permitidas.filter((c) => c !== categoria)
      : currentRule.categorias_permitidas;
    emitRule({
      ...currentRule,
      categorias_permitidas: nextAllowed,
      categorias_banidas: nextBanned,
    });
  };

  const handleToggleAllowedAcabamento = (acabamentoId: string) => {
    const nextAllowed = toggleArrayItem(
      currentRule.acabamentos_permitidos_ids,
      acabamentoId,
    );
    const nextBanned = nextAllowed.includes(acabamentoId)
      ? currentRule.acabamentos_banidos_ids.filter((id) => id !== acabamentoId)
      : currentRule.acabamentos_banidos_ids;
    emitRule({
      ...currentRule,
      acabamentos_permitidos_ids: nextAllowed,
      acabamentos_banidos_ids: nextBanned,
    });
  };

  const handleToggleBannedAcabamento = (acabamentoId: string) => {
    const nextBanned = toggleArrayItem(
      currentRule.acabamentos_banidos_ids,
      acabamentoId,
    );
    const nextAllowed = nextBanned.includes(acabamentoId)
      ? currentRule.acabamentos_permitidos_ids.filter(
          (id) => id !== acabamentoId,
        )
      : currentRule.acabamentos_permitidos_ids;
    emitRule({
      ...currentRule,
      acabamentos_permitidos_ids: nextAllowed,
      acabamentos_banidos_ids: nextBanned,
    });
  };

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-outline-subtle bg-surface-subtle px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-medium text-ink-primary">
            {allowedCount} de {acabamentos.length} acabamentos disponíveis
          </span>
          {ruleIsBlank ? (
            <span className="rounded-xs border border-outline-subtle bg-surface-card px-1.5 py-0.5 text-[11px] text-ink-muted">
              Em branco (sem restrição própria)
            </span>
          ) : (
            <span className="rounded-xs border border-brand-off-black bg-brand-off-white px-1.5 py-0.5 text-[11px] font-medium text-brand-off-black">
              Regra personalizada ativa
            </span>
          )}
        </div>

        {!ruleIsBlank ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 rounded-xs px-2 py-1 text-[11px] font-medium text-ink-primary hover:bg-surface-card"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Limpar regras</span>
          </button>
        ) : null}
      </div>

      {ruleIsBlank && inheritHint ? (
        <p className="text-[11px] text-ink-subtle">{inheritHint}</p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <fieldset className="rounded border border-outline-subtle bg-surface-card p-3">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-success-text">
            Categorias Permitidas
          </legend>
          <p className="mb-2 text-[11px] text-ink-subtle">
            Se nenhuma for marcada (e nenhum acabamento específico permitido),
            todas as categorias ficam liberadas.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIA_OPTIONS.map((opt) => {
              const active = currentRule.categorias_permitidas.includes(
                opt.value,
              );
              return (
                <button
                  key={`allow-${opt.value}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleAllowedCategory(opt.value)}
                  className={`inline-flex items-center gap-1 rounded-xs border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-success-border bg-success-container text-success-text"
                      : "border-outline-subtle bg-surface text-ink-muted hover:border-outline-base hover:text-ink-primary"
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="rounded border border-outline-subtle bg-surface-card p-3">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-error-text">
            Categorias Banidas
          </legend>
          <p className="mb-2 text-[11px] text-ink-subtle">
            Bloqueia todos os acabamentos da categoria selecionada (exceto
            liberados individualmente).
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIA_OPTIONS.map((opt) => {
              const active = currentRule.categorias_banidas.includes(opt.value);
              return (
                <button
                  key={`ban-${opt.value}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleBannedCategory(opt.value)}
                  className={`inline-flex items-center gap-1 rounded-xs border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-error-border bg-error-container text-error-text"
                      : "border-outline-subtle bg-surface text-ink-muted hover:border-outline-base hover:text-ink-primary"
                  }`}
                >
                  <Ban className="h-3 w-3" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div className="space-y-2 rounded border border-outline-subtle bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-primary">
            Acabamentos Específicos ({acabamentos.length})
          </span>
          <span className="text-[11px] text-ink-subtle">
            Permitidos: {currentRule.acabamentos_permitidos_ids.length} · Banidos:{" "}
            {currentRule.acabamentos_banidos_ids.length}
          </span>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <label htmlFor={searchId} className="sr-only">
            Buscar acabamento para permitir ou banir
          </label>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar acabamento por nome, código ou categoria..."
            className="h-9 w-full rounded border border-outline-base bg-surface-card pl-8 pr-3 text-xs text-ink-primary"
          />
        </div>

        <div
          className={`${
            compact ? "max-h-48" : "max-h-64"
          } space-y-1.5 overflow-y-auto overscroll-contain pr-1`}
        >
          {filteredAcabamentos.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-subtle">
              Nenhum acabamento encontrado para o filtro atual.
            </p>
          ) : (
            filteredAcabamentos.map((acab) => {
              const isExplicitAllowed =
                currentRule.acabamentos_permitidos_ids.includes(acab.id);
              const isExplicitBanned =
                currentRule.acabamentos_banidos_ids.includes(acab.id);
              const effectiveAllowed = isAcabamentoAllowedByRule(
                acab,
                ruleIsBlank ? null : currentRule,
              );

              return (
                <div
                  key={acab.id}
                  className="flex items-center justify-between gap-2 rounded border border-outline-subtle bg-surface-card px-2.5 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-4 w-4 shrink-0 rounded-xs border border-outline-base"
                      style={{ backgroundColor: acab.cor_hex }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-primary">
                        {acab.codigo_acabamento} — {acab.descricao}
                      </p>
                      <p className="truncate text-[11px] text-ink-subtle">
                        {CATEGORIA_LABEL_MAP[acab.categoria]} ·{" "}
                        {effectiveAllowed ? "Disponível" : "Bloqueado"}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={isExplicitAllowed}
                      onClick={() => handleToggleAllowedAcabamento(acab.id)}
                      className={`rounded-xs border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        isExplicitAllowed
                          ? "border-success-border bg-success-container text-success-text"
                          : "border-outline-subtle bg-surface text-ink-muted hover:text-ink-primary"
                      }`}
                    >
                      Permitir
                    </button>
                    <button
                      type="button"
                      aria-pressed={isExplicitBanned}
                      onClick={() => handleToggleBannedAcabamento(acab.id)}
                      className={`rounded-xs border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        isExplicitBanned
                          ? "border-error-border bg-error-container text-error-text"
                          : "border-outline-subtle bg-surface text-ink-muted hover:text-ink-primary"
                      }`}
                    >
                      Banir
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
