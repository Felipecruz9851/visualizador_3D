import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  FolderPlus,
  Layers,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAcabamentosList } from "../../api/acabamentos";
import { ApiError } from "../../api/client";
import { useModelosList } from "../../api/modelos";
import {
  useBatchDeletePecaAtributos,
  useBatchUpsertPecaAtributos,
  useCreateModeloSubconjunto,
  useModeloPecas,
  useModeloSubconjuntos,
} from "../../api/pecas";
import type {
  AcabamentoResponse,
  ModeloResponse,
  PecaAtributosBatchResponse,
  PecaAtributosBatchUpsertRequest,
  PecaResponse,
  SentidoTrama,
  SentidoVeio,
  SubconjuntoResponse,
} from "../../api/types";
import { CATEGORY_LABELS } from "./FinishCatalogTable";

export interface BatchFinishModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAcabamentoId?: string | null;
  lockedModelo?: ModeloResponse | null;
  initialPecaIds?: string[];
  onBatchApplied?: (result: PecaAtributosBatchResponse) => void;
}

interface BatchFinishModalBodyProps {
  onClose: () => void;
  initialAcabamentoId?: string | null;
  lockedModelo?: ModeloResponse | null;
  initialPecaIds?: string[];
  onBatchApplied?: (result: PecaAtributosBatchResponse) => void;
}

function SubconjuntoGroupCheckbox({
  subconjunto,
  selectedSet,
  onToggleGroup,
}: {
  subconjunto: SubconjuntoResponse;
  selectedSet: Set<string>;
  onToggleGroup: (subconjunto: SubconjuntoResponse) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const memberIds = subconjunto.peca_ids;
  const selectedMembersCount = memberIds.filter((id) => selectedSet.has(id)).length;
  const allChecked = memberIds.length > 0 && selectedMembersCount === memberIds.length;
  const isIndeterminate =
    selectedMembersCount > 0 && selectedMembersCount < memberIds.length;

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = isIndeterminate;
    }
  }, [isIndeterminate]);

  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xs border border-outline-subtle bg-surface-card px-2.5 py-1.5 text-xs transition-colors hover:border-outline-strong">
      <input
        ref={inputRef}
        type="checkbox"
        checked={allChecked}
        disabled={memberIds.length === 0}
        aria-label={`Selecionar subconjunto ${subconjunto.nome}`}
        onChange={() => onToggleGroup(subconjunto)}
        className="h-3.5 w-3.5 accent-brand-off-black disabled:cursor-not-allowed"
      />
      <span className="font-medium text-ink-primary">{subconjunto.nome}</span>
      <span className="font-mono text-[11px] tabular-nums text-ink-subtle">
        ({selectedMembersCount}/{memberIds.length})
      </span>
    </label>
  );
}

function BatchFinishModalBody({
  onClose,
  initialAcabamentoId = null,
  lockedModelo = null,
  initialPecaIds = [],
  onBatchApplied,
}: BatchFinishModalBodyProps) {
  const titleId = useId();
  const modelSelectId = useId();
  const searchId = useId();
  const finishSelectId = useId();
  const veioId = useId();
  const anguloId = useId();
  const tramaId = useId();
  const escalaUId = useId();
  const escalaVId = useId();
  const rotacaoTexId = useId();
  const obsVisualId = useId();
  const inlineSubNomeId = useId();

  const modelosQuery = useModelosList({ limit: 100 });
  const modelos = modelosQuery.data?.items ?? [];

  const [selectedModeloId, setSelectedModeloId] = useState<string>(
    lockedModelo?.id ?? "",
  );
  const resolvedModeloId = lockedModelo?.id ?? (selectedModeloId || modelos[0]?.id || "");

  const pecasQuery = useModeloPecas(resolvedModeloId || null, {
    incluir_ignoradas: true,
  });
  const subconjuntosQuery = useModeloSubconjuntos(resolvedModeloId || null);
  const acabamentosQuery = useAcabamentosList({ limit: 500, offset: 0 });

  const batchUpsertMutation = useBatchUpsertPecaAtributos();
  const batchDeleteMutation = useBatchDeletePecaAtributos();
  const createSubconjuntoMutation = useCreateModeloSubconjunto();

  const pecas = pecasQuery.data?.items ?? [];
  const subconjuntos = subconjuntosQuery.data?.items ?? [];
  const acabamentos = acabamentosQuery.data?.items ?? [];

  const [search, setSearch] = useState("");
  const [selectedPecaIds, setSelectedPecaIds] = useState<string[]>(initialPecaIds);

  const [selectedAcabamentoId, setSelectedAcabamentoId] = useState(
    initialAcabamentoId ?? "",
  );
  const [sentidoVeio, setSentidoVeio] = useState<SentidoVeio>("comprimento");
  const [anguloVeioGraus, setAnguloVeioGraus] = useState("");
  const [sentidoTrama, setSentidoTrama] = useState<SentidoTrama>("padrao");
  const [escalaTexturaU, setEscalaTexturaU] = useState("1");
  const [escalaTexturaV, setEscalaTexturaV] = useState("1");
  const [escalaProporcional, setEscalaProporcional] = useState(true);
  const [rotacaoTexturaGraus, setRotacaoTexturaGraus] = useState("0");
  const [usarProjecaoPlanar, setUsarProjecaoPlanar] = useState(false);
  const [observacaoVisual, setObservacaoVisual] = useState("");

  const [isCreatingSub, setIsCreatingSub] = useState(false);
  const [newSubNome, setNewSubNome] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    setSelectedPecaIds(initialPecaIds);
  }, [initialPecaIds]);

  useEffect(() => {
    if (initialAcabamentoId) {
      setSelectedAcabamentoId(initialAcabamentoId);
    }
  }, [initialAcabamentoId]);

  const selectedFinishObj: AcabamentoResponse | undefined = useMemo(
    () => acabamentos.find((a) => a.id === selectedAcabamentoId),
    [acabamentos, selectedAcabamentoId],
  );

  const selectedSet = useMemo(() => new Set(selectedPecaIds), [selectedPecaIds]);

  const filteredPecas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pecas;
    return pecas.filter((p) => {
      const rotulo = p.rotulo_exibicao.toLowerCase();
      const node = (p.node_name_3d ?? "peça lógica").toLowerCase();
      const subNome = (p.subconjunto_nome ?? "").toLowerCase();
      return rotulo.includes(q) || node.includes(q) || subNome.includes(q);
    });
  }, [pecas, search]);

  const groupedPecas = useMemo(() => {
    const groups: Array<{
      key: string;
      title: string;
      items: PecaResponse[];
    }> = [];
    const bySubId = new Map<string, PecaResponse[]>();
    const ungrouped: PecaResponse[] = [];

    for (const peca of filteredPecas) {
      if (peca.subconjunto_id) {
        const list = bySubId.get(peca.subconjunto_id) ?? [];
        list.push(peca);
        bySubId.set(peca.subconjunto_id, list);
      } else {
        ungrouped.push(peca);
      }
    }

    for (const sub of subconjuntos) {
      const items = bySubId.get(sub.id);
      if (items && items.length > 0) {
        groups.push({ key: sub.id, title: sub.nome, items });
      }
    }

    // Any orphan subconjunto_id not present in subconjuntos list
    for (const [subId, items] of bySubId.entries()) {
      if (!subconjuntos.some((s) => s.id === subId)) {
        groups.push({
          key: subId,
          title: items[0]?.subconjunto_nome ?? "Subconjunto",
          items,
        });
      }
    }

    if (ungrouped.length > 0) {
      groups.push({
        key: "__ungrouped__",
        title: "Peças sem subconjunto",
        items: ungrouped,
      });
    }

    return groups;
  }, [filteredPecas, subconjuntos]);

  const togglePeca = (pecaId: string) => {
    setSelectedPecaIds((prev) =>
      prev.includes(pecaId) ? prev.filter((id) => id !== pecaId) : [...prev, pecaId],
    );
  };

  const toggleSubconjuntoGroup = (subconjunto: SubconjuntoResponse) => {
    const memberIds = subconjunto.peca_ids;
    if (memberIds.length === 0) return;
    const allSelected = memberIds.every((id) => selectedSet.has(id));
    setSelectedPecaIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const id of memberIds) next.delete(id);
      } else {
        for (const id of memberIds) next.add(id);
      }
      return Array.from(next);
    });
  };

  const selectAllVisible = () => {
    setSelectedPecaIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredPecas) next.add(p.id);
      return Array.from(next);
    });
  };

  const handleModeloChange = (nextModeloId: string) => {
    setSelectedModeloId(nextModeloId);
    setSelectedPecaIds([]);
    setErrorMsg(null);
    setStatusMsg("");
  };

  const handleCreateInlineSubconjunto = async () => {
    if (!resolvedModeloId) return;
    const trimmed = newSubNome.trim();
    if (!trimmed) {
      setErrorMsg("Informe um nome para criar o subconjunto.");
      return;
    }
    setErrorMsg(null);
    try {
      const created = await createSubconjuntoMutation.mutateAsync({
        modeloId: resolvedModeloId,
        data: {
          nome: trimmed,
          peca_ids: selectedPecaIds,
        },
      });
      setNewSubNome("");
      setIsCreatingSub(false);
      setStatusMsg(
        `Subconjunto "${created.nome}" criado com ${created.total_pecas} peça(s).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Erro ao criar subconjunto.",
      );
    }
  };

  const handleApplyBatch = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg("");

    if (!resolvedModeloId) {
      setErrorMsg("Selecione um modelo 3D.");
      return;
    }
    if (selectedPecaIds.length === 0) {
      setErrorMsg("Marque ao menos uma peça ou subconjunto.");
      return;
    }
    if (!selectedAcabamentoId) {
      setErrorMsg("Selecione um acabamento do catálogo.");
      return;
    }

    const su = Number(escalaTexturaU || "1");
    const sv = Number(escalaTexturaV || "1");
    const rotTex = Number(rotacaoTexturaGraus || "0");
    if (!Number.isFinite(su) || su < 0.05 || su > 100 || !Number.isFinite(sv) || sv < 0.05 || sv > 100) {
      setErrorMsg("Escala de textura (U/V) deve estar entre 0.05 e 100.");
      return;
    }
    if (!Number.isFinite(rotTex) || rotTex < -180 || rotTex > 180) {
      setErrorMsg("Rotação de textura deve estar entre -180 e 180 graus.");
      return;
    }

    const cat = selectedFinishObj?.categoria;
    const payload: PecaAtributosBatchUpsertRequest = {
      peca_ids: selectedPecaIds,
      subconjunto_ids: [],
      acabamento_id: selectedAcabamentoId,
      observacao_visual: observacaoVisual.trim() || null,
      sentido_veio: null,
      angulo_veio_graus: null,
      sentido_trama: null,
      escala_textura_u: su,
      escala_textura_v: sv,
      rotacao_textura_graus: rotTex,
      usar_projecao_planar: usarProjecaoPlanar,
    };

    if (cat === "madeira") {
      payload.sentido_veio = sentidoVeio;
      if (sentidoVeio !== "nao_aplica" && anguloVeioGraus.trim() !== "") {
        const angle = Number(anguloVeioGraus);
        if (!Number.isFinite(angle) || angle < -180 || angle > 180) {
          setErrorMsg("Ângulo do veio deve estar entre -180 e 180 graus.");
          return;
        }
        payload.angulo_veio_graus = angle;
      }
    } else if (cat === "tecido") {
      payload.sentido_trama = sentidoTrama;
    }

    try {
      const result = await batchUpsertMutation.mutateAsync({
        modeloId: resolvedModeloId,
        data: payload,
      });
      setStatusMsg(
        `Acabamento aplicado em ${result.total_atualizadas} ${
          result.total_atualizadas === 1 ? "peça" : "peças"
        }.`,
      );
      onBatchApplied?.(result);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Erro ao aplicar acabamento em lote.",
      );
    }
  };

  const handleRemoveBatch = async () => {
    setErrorMsg(null);
    setStatusMsg("");
    if (!resolvedModeloId || selectedPecaIds.length === 0) return;

    try {
      const result = await batchDeleteMutation.mutateAsync({
        modeloId: resolvedModeloId,
        data: { peca_ids: selectedPecaIds, subconjunto_ids: [] },
      });
      setStatusMsg(
        `Acabamento removido de ${result.total_atualizadas} ${
          result.total_atualizadas === 1 ? "peça" : "peças"
        }.`,
      );
      onBatchApplied?.(result);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Erro ao remover acabamentos em lote.",
      );
    }
  };

  const isBusy =
    batchUpsertMutation.isPending || batchDeleteMutation.isPending;

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-subtle pb-3">
        <div>
          <h1 id={titleId} className="text-xl font-medium text-ink-primary">
            Aplicar Acabamento em Lote
          </h1>
          <p className="mt-0.5 text-xs text-ink-subtle">
            Marque várias peças ou selecione subconjuntos inteiros para aplicar o
            mesmo material de uma só vez.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar aplicação em lote"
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

      <div
        role="status"
        className={
          statusMsg
            ? "mb-4 flex items-center gap-2 rounded border border-success-border bg-success-container px-3 py-2.5 text-xs text-success-text"
            : "sr-only"
        }
      >
        {statusMsg ? (
          <>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </>
        ) : null}
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          void handleApplyBatch(e);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left 7 cols: Model, Subconjuntos & Parts Checklist */}
          <div className="space-y-3 rounded border border-outline-subtle bg-surface p-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={modelSelectId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Modelo 3D
                </label>
                {lockedModelo ? (
                  <div className="flex h-9 items-center rounded border border-outline-subtle bg-surface-subtle px-3 font-mono text-xs text-ink-primary">
                    {lockedModelo.cod_modelo}
                    {lockedModelo.nome ? ` — ${lockedModelo.nome}` : ""}
                  </div>
                ) : (
                  <select
                    id={modelSelectId}
                    value={resolvedModeloId}
                    onChange={(e) => handleModeloChange(e.target.value)}
                    disabled={modelos.length === 0}
                    className="h-9 w-full rounded border border-outline-base bg-surface-card px-2.5 text-xs text-ink-primary"
                  >
                    {modelos.length === 0 ? (
                      <option value="">Nenhum modelo cadastrado</option>
                    ) : (
                      modelos.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.cod_modelo}
                          {m.nome ? ` — ${m.nome}` : ""}
                        </option>
                      ))
                    )}
                  </select>
                )}
              </div>

              <div>
                <label
                  htmlFor={searchId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Buscar Peça
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id={searchId}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Nome, nó ou subconjunto..."
                    className="h-9 w-full rounded border border-outline-base bg-surface-card pl-8 pr-3 text-xs text-ink-primary"
                  />
                </div>
              </div>
            </div>

            {/* Subconjuntos Quick Select & Inline Creator */}
            <div className="space-y-2 border-t border-outline-subtle pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Subconjuntos do Modelo
                </span>
                <button
                  type="button"
                  disabled={!resolvedModeloId}
                  onClick={() => setIsCreatingSub((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-off-black hover:underline disabled:opacity-40"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isCreatingSub
                      ? "Cancelar subconjunto"
                      : "+ Criar Subconjunto"}
                  </span>
                </button>
              </div>

              {isCreatingSub ? (
                <div className="flex flex-wrap items-center gap-2 rounded border border-outline-base bg-surface-card p-2.5">
                  <label htmlFor={inlineSubNomeId} className="sr-only">
                    Nome do novo subconjunto
                  </label>
                  <input
                    id={inlineSubNomeId}
                    type="text"
                    maxLength={120}
                    value={newSubNome}
                    onChange={(e) => setNewSubNome(e.target.value)}
                    placeholder={`Nome (agrupará ${selectedPecaIds.length} peça${
                      selectedPecaIds.length === 1 ? "" : "s"
                    })`}
                    className="h-8 min-w-[180px] flex-1 rounded border border-outline-base bg-surface-card px-2.5 text-xs text-ink-primary"
                  />
                  <button
                    type="button"
                    disabled={createSubconjuntoMutation.isPending}
                    onClick={() => {
                      void handleCreateInlineSubconjunto();
                    }}
                    className="h-8 rounded bg-brand-off-black px-3 text-xs font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:opacity-50"
                  >
                    {createSubconjuntoMutation.isPending
                      ? "Criando..."
                      : "Salvar Subconjunto"}
                  </button>
                </div>
              ) : null}

              {subconjuntos.length === 0 ? (
                <p className="text-[11px] text-ink-subtle">
                  Nenhum subconjunto criado neste modelo ainda.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {subconjuntos.map((sub) => (
                    <SubconjuntoGroupCheckbox
                      key={sub.id}
                      subconjunto={sub}
                      selectedSet={selectedSet}
                      onToggleGroup={toggleSubconjuntoGroup}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Parts Checklist */}
            <div className="space-y-2 border-t border-outline-subtle pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink-primary">
                  Peças ({selectedPecaIds.length} selecionada
                  {selectedPecaIds.length === 1 ? "" : "s"})
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="font-medium text-brand-off-black hover:underline"
                  >
                    Marcar todas
                  </button>
                  <span className="text-ink-subtle">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedPecaIds([])}
                    className="text-ink-muted hover:text-ink-primary hover:underline"
                  >
                    Limpar
                  </button>
                </div>
              </div>

              <div className="max-h-64 space-y-3 overflow-y-auto overscroll-contain pr-1">
                {pecasQuery.isLoading ? (
                  <div className="h-24 animate-pulse rounded border border-outline-subtle bg-surface-subtle" />
                ) : groupedPecas.length === 0 ? (
                  <div className="py-8 text-center text-xs text-ink-subtle">
                    <Layers className="mx-auto mb-1 h-5 w-5" aria-hidden="true" />
                    Nenhuma peça encontrada neste modelo.
                  </div>
                ) : (
                  groupedPecas.map((group) => (
                    <div key={group.key} className="space-y-1">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                        {group.title} ({group.items.length})
                      </div>
                      <div className="space-y-1">
                        {group.items.map((peca) => {
                          const checked = selectedSet.has(peca.id);
                          const swatch =
                            peca.atributos?.acabamento.cor_hex ??
                            (peca.usa_cor_padrao_cinza ? "#9CA3AF" : "#D6D3D1");
                          return (
                            <label
                              key={peca.id}
                              className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-xs transition-colors ${
                                checked
                                  ? "border-brand-off-black bg-brand-off-white/70"
                                  : "border-outline-subtle bg-surface-card hover:bg-brand-off-white/30"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePeca(peca.id)}
                                  className="h-3.5 w-3.5 shrink-0 accent-brand-off-black"
                                />
                                <span
                                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-outline-base"
                                  style={{ backgroundColor: swatch }}
                                  aria-hidden="true"
                                />
                                <span className="min-w-0">
                                  <span className="block truncate font-medium text-ink-primary">
                                    {peca.rotulo_exibicao}
                                  </span>
                                  <span className="block truncate font-mono text-[10px] text-ink-subtle">
                                    {peca.node_name_3d ?? "Peça lógica"}
                                  </span>
                                </span>
                              </span>

                              <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                                {peca.atributos
                                  ? peca.atributos.acabamento.codigo_acabamento
                                  : "Sem material"}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Finish & Category Orientation */}
          <div className="space-y-4 rounded border border-outline-subtle bg-surface p-4 lg:col-span-5">
            <h2 className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Material / Acabamento
            </h2>

            <div>
              <label
                htmlFor={finishSelectId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Acabamento do Catálogo *
              </label>
              <div className="flex items-center gap-2">
                <span
                  className="h-5 w-5 shrink-0 rounded-full border border-outline-base"
                  style={{
                    backgroundColor: selectedFinishObj?.cor_hex ?? "#9CA3AF",
                  }}
                  aria-hidden="true"
                />
                <select
                  id={finishSelectId}
                  value={selectedAcabamentoId}
                  onChange={(e) => setSelectedAcabamentoId(e.target.value)}
                  className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-xs text-ink-primary"
                >
                  <option value="">— Selecione um acabamento —</option>
                  {acabamentos.map((acab) => (
                    <option key={acab.id} value={acab.id}>
                      {acab.codigo_acabamento} · {acab.descricao} (
                      {CATEGORY_LABELS[acab.categoria]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedFinishObj?.categoria === "madeira" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div>
                  <label
                    htmlFor={veioId}
                    className="mb-1 block text-xs font-medium text-ink-primary"
                  >
                    Sentido do Veio *
                  </label>
                  <select
                    id={veioId}
                    value={sentidoVeio}
                    onChange={(e) => {
                      const next = e.target.value as SentidoVeio;
                      setSentidoVeio(next);
                      if (next === "nao_aplica") {
                        setAnguloVeioGraus("");
                      }
                    }}
                    className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-xs text-ink-primary"
                  >
                    <option value="comprimento">Comprimento</option>
                    <option value="largura">Largura</option>
                    <option value="nao_aplica">Não aplica</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={anguloId}
                    className="mb-1 block text-xs font-medium text-ink-primary"
                  >
                    Ângulo do Veio (graus, -180..180)
                  </label>
                  <input
                    id={anguloId}
                    type="number"
                    min={-180}
                    max={180}
                    step="1"
                    disabled={sentidoVeio === "nao_aplica"}
                    value={anguloVeioGraus}
                    onChange={(e) => setAnguloVeioGraus(e.target.value)}
                    placeholder="0"
                    className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-xs text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                  />
                </div>
              </div>
            ) : null}

            {selectedFinishObj?.categoria === "tecido" ? (
              <div>
                <label
                  htmlFor={tramaId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Sentido da Trama *
                </label>
                <select
                  id={tramaId}
                  value={sentidoTrama}
                  onChange={(e) =>
                    setSentidoTrama(e.target.value as SentidoTrama)
                  }
                  className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-xs text-ink-primary"
                >
                  <option value="padrao">Padrão (0°)</option>
                  <option value="rotacionado_90">Rotacionado 90°</option>
                </select>
              </div>
            ) : null}

            {selectedFinishObj?.categoria === "laca" ||
            selectedFinishObj?.categoria === "pintura_eletrostatica" ? (
              <p className="text-xs text-ink-subtle">
                A categoria{" "}
                <span className="font-medium text-ink-primary">
                  {CATEGORY_LABELS[selectedFinishObj.categoria]}
                </span>{" "}
                não utiliza orientação de veio ou trama.
              </p>
            ) : null}

            {selectedFinishObj ? (
              <div className="space-y-2.5 rounded border border-outline-subtle bg-surface-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                    Escala & Rotação UV
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-primary">
                    <input
                      type="checkbox"
                      checked={escalaProporcional}
                      onChange={(e) => {
                        const locked = e.target.checked;
                        setEscalaProporcional(locked);
                        if (locked) {
                          setEscalaTexturaV(escalaTexturaU);
                        }
                      }}
                      className="h-3.5 w-3.5 accent-brand-off-black"
                    />
                    <span>Proporcional</span>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor={escalaUId}
                      className="mb-1 block text-[11px] text-ink-muted"
                    >
                      Escala U
                    </label>
                    <input
                      id={escalaUId}
                      type="number"
                      min={0.05}
                      max={100}
                      step="0.05"
                      value={escalaTexturaU}
                      onChange={(e) => {
                        setEscalaTexturaU(e.target.value);
                        if (escalaProporcional) {
                          setEscalaTexturaV(e.target.value);
                        }
                      }}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={escalaVId}
                      className="mb-1 block text-[11px] text-ink-muted"
                    >
                      Escala V
                    </label>
                    <input
                      id={escalaVId}
                      type="number"
                      min={0.05}
                      max={100}
                      step="0.05"
                      disabled={escalaProporcional}
                      value={escalaTexturaV}
                      onChange={(e) => setEscalaTexturaV(e.target.value)}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={rotacaoTexId}
                      className="mb-1 block text-[11px] text-ink-muted"
                    >
                      Rotação (°)
                    </label>
                    <input
                      id={rotacaoTexId}
                      type="number"
                      min={-180}
                      max={180}
                      step="1"
                      value={rotacaoTexturaGraus}
                      onChange={(e) => setRotacaoTexturaGraus(e.target.value)}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary"
                    />
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-ink-primary">
                  <input
                    type="checkbox"
                    checked={usarProjecaoPlanar}
                    onChange={(e) => setUsarProjecaoPlanar(e.target.checked)}
                    className="h-3.5 w-3.5 accent-brand-off-black"
                  />
                  <span>Projeção planar métrica</span>
                </label>
              </div>
            ) : null}

            <div>
              <label
                htmlFor={obsVisualId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Observação Visual (opcional)
              </label>
              <input
                id={obsVisualId}
                type="text"
                maxLength={255}
                value={observacaoVisual}
                onChange={(e) => setObservacaoVisual(e.target.value)}
                placeholder="Ex.: Lâmina contínua nas 3 peças do tampo"
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-xs text-ink-primary"
              />
            </div>

            <div className="space-y-2 border-t border-outline-subtle pt-3">
              <button
                type="submit"
                disabled={
                  isBusy ||
                  selectedPecaIds.length === 0 ||
                  !selectedAcabamentoId
                }
                className="h-10 w-full rounded bg-brand-off-black px-4 text-xs font-medium text-brand-off-white transition-colors hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {batchUpsertMutation.isPending
                  ? "Aplicando..."
                  : `Aplicar em ${selectedPecaIds.length} ${
                      selectedPecaIds.length === 1 ? "peça" : "peças"
                    }`}
              </button>

              <button
                type="button"
                disabled={isBusy || selectedPecaIds.length === 0}
                onClick={() => {
                  void handleRemoveBatch();
                }}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded border border-error-border bg-error-container px-3 text-xs font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:border-outline-subtle disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Remover Acabamento de {selectedPecaIds.length}{" "}
                  {selectedPecaIds.length === 1 ? "peça" : "peças"}
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-outline-subtle pt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded bg-brand-off-white px-5 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Fechar
          </button>
        </div>
      </form>
    </>
  );
}

export function BatchFinishModal({
  isOpen,
  onClose,
  initialAcabamentoId = null,
  lockedModelo = null,
  initialPecaIds = [],
  onBatchApplied,
}: BatchFinishModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Aplicar Acabamento em Lote"
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className="w-full max-w-4xl rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
    >
      {isOpen ? (
        <BatchFinishModalBody
          onClose={onClose}
          initialAcabamentoId={initialAcabamentoId}
          lockedModelo={lockedModelo}
          initialPecaIds={initialPecaIds}
          onBatchApplied={onBatchApplied}
        />
      ) : null}
    </dialog>
  );
}
