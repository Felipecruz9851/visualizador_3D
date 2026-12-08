import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Layers, Search, SlidersHorizontal, X } from "lucide-react";
import { useAcabamentosList } from "../../api/acabamentos";
import { ApiError } from "../../api/client";
import {
  useCreateModeloSubconjunto,
  useUpdateSubconjunto,
} from "../../api/pecas";
import type {
  PecaResponse,
  RegrasAcabamento,
  SubconjuntoResponse,
} from "../../api/types";
import { FinishRulesEditor } from "./FinishRulesEditor";
import {
  isRuleEmpty,
  normalizeFinishRule,
} from "../../three/configurator/finishFilter";

export interface SubconjuntoModalProps {
  isOpen: boolean;
  modeloId: string;
  pecas: PecaResponse[];
  editingSubconjunto?: SubconjuntoResponse | null;
  initialSelectedPecaIds?: string[];
  onClose: () => void;
  onSaved?: (subconjunto: SubconjuntoResponse) => void;
}

export function SubconjuntoModal({
  isOpen,
  modeloId,
  pecas,
  editingSubconjunto = null,
  initialSelectedPecaIds = [],
  onClose,
  onSaved,
}: SubconjuntoModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const nomeId = useId();
  const nomeErrId = useId();
  const descId = useId();
  const searchId = useId();

  const isEditMode = editingSubconjunto !== null;

  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [regrasAcabamento, setRegrasAcabamento] =
    useState<RegrasAcabamento | null>(null);
  const [search, setSearch] = useState("");
  const [touched, setTouched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const acabamentosQuery = useAcabamentosList({ limit: 200 });
  const createMutation = useCreateModeloSubconjunto();
  const updateMutation = useUpdateSubconjunto();
  const isSaving = createMutation.isPending || updateMutation.isPending;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingSubconjunto) {
      setNome(editingSubconjunto.nome);
      setDescricao(editingSubconjunto.descricao ?? "");
      setSelectedIds(editingSubconjunto.peca_ids);
      setRegrasAcabamento(editingSubconjunto.regras_acabamento ?? null);
    } else {
      setNome("");
      setDescricao("");
      setSelectedIds(initialSelectedPecaIds);
      setRegrasAcabamento(null);
    }
    setSearch("");
    setTouched(false);
    setErrorMsg(null);
  }, [isOpen, editingSubconjunto, initialSelectedPecaIds]);

  const filteredPecas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pecas;
    return pecas.filter((p) => {
      const rotulo = p.rotulo_exibicao.toLowerCase();
      const node = (p.node_name_3d ?? "peça lógica").toLowerCase();
      const cod = (p.codigo_peca_externo ?? "").toLowerCase();
      return rotulo.includes(q) || node.includes(q) || cod.includes(q);
    });
  }, [pecas, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const togglePeca = (pecaId: string) => {
    setSelectedIds((prev) =>
      prev.includes(pecaId) ? prev.filter((id) => id !== pecaId) : [...prev, pecaId],
    );
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredPecas) next.add(p.id);
      return Array.from(next);
    });
  };

  const clearAll = () => {
    setSelectedIds([]);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    setErrorMsg(null);

    const trimmedNome = nome.trim();
    if (!trimmedNome) {
      return;
    }

    try {
      let saved: SubconjuntoResponse;
      if (isEditMode && editingSubconjunto) {
        saved = await updateMutation.mutateAsync({
          subconjuntoId: editingSubconjunto.id,
          data: {
            nome: trimmedNome,
            descricao: descricao.trim() || null,
            peca_ids: selectedIds,
            regras_acabamento: normalizeFinishRule(regrasAcabamento),
          },
        });
      } else {
        saved = await createMutation.mutateAsync({
          modeloId,
          data: {
            nome: trimmedNome,
            descricao: descricao.trim() || null,
            peca_ids: selectedIds,
            regras_acabamento: normalizeFinishRule(regrasAcabamento),
          },
        });
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Erro ao salvar subconjunto.",
        );
      }
    }
  };

  const nomeInvalid = touched && !nome.trim();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className="w-full max-w-xl rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
    >
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-subtle pb-3">
        <div>
          <h1 id={titleId} className="text-xl font-medium text-ink-primary">
            {isEditMode
              ? `Editar Subconjunto · ${editingSubconjunto?.nome}`
              : "Criar Subconjunto"}
          </h1>
          <p className="mt-0.5 text-xs text-ink-subtle">
            Agrupe peças relacionadas (ex.: Tampo composto por 3 peças) para
            aplicar materiais em conjunto.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar modal de subconjunto"
          className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded border border-error-border bg-error-container px-3 py-2.5 text-xs text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {isOpen ? (
        <form
          noValidate
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor={nomeId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Nome do Subconjunto *
            </label>
            <input
              id={nomeId}
              type="text"
              required
              autoFocus
              maxLength={120}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={nomeInvalid ? "true" : "false"}
              aria-describedby={nomeInvalid ? nomeErrId : undefined}
              placeholder="Ex.: Tampo, Base Estrutural, Encosto"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                nomeInvalid ? "user-invalid-fallback" : ""
              }`}
            />
            {nomeInvalid ? (
              <p id={nomeErrId} className="mt-1 text-xs text-error-text">
                Informe o nome do subconjunto.
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={descId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Descrição (opcional)
            </label>
            <input
              id={descId}
              type="text"
              maxLength={500}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Tampo em 3 lâminas maciças"
              className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none"
            />
          </div>

          <div className="space-y-2 rounded border border-outline-subtle bg-surface p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-primary">
                Peças do Subconjunto ({selectedIds.length} selecionada
                {selectedIds.length === 1 ? "" : "s"})
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="font-medium text-brand-off-black hover:underline"
                >
                  Selecionar visíveis
                </button>
                <span className="text-ink-subtle">·</span>
                <button
                  type="button"
                  onClick={clearAll}
                  className="text-ink-muted hover:text-ink-primary hover:underline"
                >
                  Limpar
                </button>
              </div>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <label htmlFor={searchId} className="sr-only">
                Filtrar peças para o subconjunto
              </label>
              <input
                id={searchId}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar peças..."
                className="h-9 w-full rounded border border-outline-base bg-surface-card pl-8 pr-3 text-xs text-ink-primary"
              />
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
              {filteredPecas.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-subtle">
                  <Layers className="mx-auto mb-1 h-5 w-5" aria-hidden="true" />
                  Nenhuma peça encontrada.
                </div>
              ) : (
                filteredPecas.map((peca) => {
                  const checked = selectedSet.has(peca.id);
                  const belongsToOther =
                    peca.subconjunto_id &&
                    peca.subconjunto_id !== editingSubconjunto?.id &&
                    peca.subconjunto_nome;

                  return (
                    <label
                      key={peca.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-3 py-2 text-xs transition-colors ${
                        checked
                          ? "border-brand-off-black bg-brand-off-white/70"
                          : "border-outline-subtle bg-surface-card hover:bg-brand-off-white/30"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePeca(peca.id)}
                          className="h-4 w-4 shrink-0 accent-brand-off-black"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink-primary">
                            {peca.rotulo_exibicao}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-ink-subtle">
                            {peca.node_name_3d ?? "Peça lógica"}
                          </span>
                        </span>
                      </span>

                      {belongsToOther ? (
                        <span className="shrink-0 rounded-xs border border-warning-border bg-warning-container px-1.5 py-0.5 text-[10px] font-medium text-warning-text">
                          Atual: {peca.subconjunto_nome}
                        </span>
                      ) : null}
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <details className="rounded border border-outline-subtle bg-surface p-3.5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-ink-primary">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Acabamentos Permitidos / Banidos (Configurador 3D)</span>
              </span>
              <span
                className={`rounded-xs border px-1.5 py-0.5 text-[10px] font-medium ${
                  isRuleEmpty(regrasAcabamento)
                    ? "border-outline-subtle bg-surface-card text-ink-muted"
                    : "border-brand-off-black bg-brand-off-white text-brand-off-black"
                }`}
              >
                {isRuleEmpty(regrasAcabamento)
                  ? "Em branco (herda modelo)"
                  : "Regra do subconjunto"}
              </span>
            </summary>

            <div className="mt-3 border-t border-outline-subtle pt-3">
              <FinishRulesEditor
                value={regrasAcabamento}
                acabamentos={acabamentosQuery.data?.items ?? []}
                onChange={setRegrasAcabamento}
                compact
                inheritHint="Em branco: herda as regras do modelo (ou permite todos os acabamentos caso o modelo também esteja em branco)."
              />
            </div>
          </details>

          <div className="flex justify-end gap-3 border-t border-outline-subtle pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="h-10 rounded bg-brand-off-black px-5 text-sm font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              {isSaving
                ? "Salvando..."
                : isEditMode
                  ? "Salvar Subconjunto"
                  : "Criar Subconjunto"}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
