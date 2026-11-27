import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAcabamentosList } from "../../api/acabamentos";
import { ApiError } from "../../api/client";
import {
  useBatchDeletePecaAtributos,
  useCreateModeloPeca,
  useDeletePeca,
  useDeletePecaAtributos,
  useDeleteSubconjunto,
  useModeloPecas,
  useModeloSubconjuntos,
  usePecaDetail,
  useUpdatePeca,
  useUpsertPecaAtributos,
} from "../../api/pecas";
import type {
  AcabamentoResponse,
  ModeloResponse,
  PecaAtributosUpsertRequest,
  PecaResponse,
  PecaUpdateRequest,
  SentidoTrama,
  SentidoVeio,
  StatusConciliacao,
  SubconjuntoResponse,
} from "../../api/types";
import { formatDimension } from "../../three/boundsCalculator";
import { BatchFinishModal } from "../finishes/BatchFinishModal";
import { CATEGORY_LABELS } from "../finishes/FinishCatalogTable";
import { SubconjuntoModal } from "../finishes/SubconjuntoModal";

type StatusFilterTab = "todas" | StatusConciliacao;

const STATUS_TABS: Array<{ value: StatusFilterTab; label: string }> = [
  { value: "todas", label: "Todas" },
  { value: "ativa", label: "Ativas" },
  { value: "pendente_revisao", label: "Pendente Revisão" },
  { value: "ignorada", label: "Ignoradas" },
  { value: "ausente_no_3d", label: "Ausentes no 3D" },
];

const STATUS_BADGE: Record<
  StatusConciliacao,
  { label: string; className: string }
> = {
  ativa: {
    label: "Ativa",
    className: "border-success-border bg-success-container text-success-text",
  },
  pendente_revisao: {
    label: "Pendente Revisão",
    className: "border-warning-border bg-warning-container text-warning-text",
  },
  ausente_no_3d: {
    label: "Ausente no 3D",
    className: "border-error-border bg-error-container text-error-text",
  },
  ignorada: {
    label: "Ignorada",
    className: "border-outline-base bg-surface-subtle text-ink-muted",
  },
};

export interface PartsDataTableProps {
  modelo: ModeloResponse;
  highlightedPecaId?: string | null;
  onHighlightClear?: () => void;
}

function formatVeioTrama(peca: PecaResponse): string {
  const attr = peca.atributos;
  if (!attr) return "—";
  const parts: string[] = [];
  if (attr.acabamento.categoria === "madeira" && attr.sentido_veio) {
    const veioLabel =
      attr.sentido_veio === "comprimento"
        ? "Veio: Comprimento"
        : attr.sentido_veio === "largura"
          ? "Veio: Largura"
          : "Veio: Não aplica";
    parts.push(
      attr.angulo_veio_graus !== null && attr.sentido_veio !== "nao_aplica"
        ? `${veioLabel} (${attr.angulo_veio_graus}°)`
        : veioLabel,
    );
  } else if (attr.acabamento.categoria === "tecido" && attr.sentido_trama) {
    parts.push(
      attr.sentido_trama === "rotacionado_90"
        ? "Trama: Rotacionada 90°"
        : "Trama: Padrão",
    );
  }
  const scaleU = attr.escala_textura_u ?? 1;
  const scaleV = attr.escala_textura_v ?? 1;
  const rotDeg = attr.rotacao_textura_graus ?? 0;
  if (Math.abs(scaleU - 1) > 0.001 || Math.abs(scaleV - 1) > 0.001) {
    parts.push(
      Math.abs(scaleU - scaleV) <= 0.001
        ? `Escala ${scaleU}×`
        : `Escala ${scaleU}×${scaleV}`,
    );
  }
  if (Math.abs(rotDeg) > 0.01) {
    parts.push(`Rot. ${rotDeg}°`);
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function PartsDataTable({
  modelo,
  highlightedPecaId = null,
  onHighlightClear,
}: PartsDataTableProps) {
  const captionId = useId();
  const searchId = useId();
  const includeIgnoredId = useId();
  const addDialogTitleId = useId();
  const editDialogTitleId = useId();
  const deleteDialogTitleId = useId();

  const addRotuloId = useId();
  const addRotuloErrId = useId();
  const addCodExtId = useId();
  const addDimXId = useId();
  const addDimYId = useId();
  const addDimZId = useId();
  const addObsId = useId();

  const editRotuloId = useId();
  const editRotuloErrId = useId();
  const editCodExtId = useId();
  const editDimXId = useId();
  const editDimYId = useId();
  const editDimZId = useId();
  const editObsId = useId();
  const editSubconjuntoIdField = useId();
  const subconjuntoFilterSelectId = useId();
  const deleteSubconjuntoDialogTitleId = useId();
  const editAcabamentoId = useId();
  const editVeioId = useId();
  const editAnguloId = useId();
  const editTramaId = useId();
  const editEscalaUId = useId();
  const editEscalaVId = useId();
  const editRotacaoTexId = useId();
  const editObsVisualId = useId();

  const addDialogRef = useRef<HTMLDialogElement | null>(null);
  const editDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteSubconjuntoDialogRef = useRef<HTMLDialogElement | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const bulkToolbarRef = useRef<HTMLDivElement | null>(null);

  const [statusTab, setStatusTab] = useState<StatusFilterTab>("todas");
  const [includeIgnored, setIncludeIgnored] = useState(false); // Q1: default false
  const [search, setSearch] = useState("");
  const [subconjuntoFilterId, setSubconjuntoFilterId] = useState<string>("todos");

  const [selectedPecaIds, setSelectedPecaIds] = useState<string[]>([]);
  const [bulkStatusMsg, setBulkStatusMsg] = useState("");

  const [isBatchFinishOpen, setIsBatchFinishOpen] = useState(false);
  const [isSubconjuntoModalOpen, setIsSubconjuntoModalOpen] = useState(false);
  const [editingSubconjunto, setEditingSubconjunto] =
    useState<SubconjuntoResponse | null>(null);
  const [pendingDeleteSubconjunto, setPendingDeleteSubconjunto] =
    useState<SubconjuntoResponse | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [transitionRecoveryPeca, setTransitionRecoveryPeca] =
    useState<PecaResponse | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingPeca, setEditingPeca] = useState<PecaResponse | null>(null);
  const [pendingDeletePeca, setPendingDeletePeca] =
    useState<PecaResponse | null>(null);
  const lastAutoOpenedRef = useRef<string | null>(null);

  // Add Logical Part form state
  const [newRotulo, setNewRotulo] = useState("");
  const [newCodExt, setNewCodExt] = useState("");
  const [newDimX, setNewDimX] = useState("0");
  const [newDimY, setNewDimY] = useState("0");
  const [newDimZ, setNewDimZ] = useState("0");
  const [newVisivelPadrao, setNewVisivelPadrao] = useState(true);
  const [newObs, setNewObs] = useState("");
  const [newTouched, setNewTouched] = useState(false);
  const [addFormError, setAddFormError] = useState<string | null>(null);

  // Edit Part metadata state
  const [editRotulo, setEditRotulo] = useState("");
  const [editCodExt, setEditCodExt] = useState("");
  const [editDimX, setEditDimX] = useState("0");
  const [editDimY, setEditDimY] = useState("0");
  const [editDimZ, setEditDimZ] = useState("0");
  const [editVisivelPadrao, setEditVisivelPadrao] = useState(true);
  const [editObs, setEditObs] = useState("");
  const [editSubconjuntoId, setEditSubconjuntoId] = useState("");
  const [editMetaTouched, setEditMetaTouched] = useState(false);

  // Edit Part finish attributes state
  const [selectedAcabamentoId, setSelectedAcabamentoId] = useState("");
  const [sentidoVeio, setSentidoVeio] = useState<SentidoVeio>("comprimento");
  const [anguloVeioGraus, setAnguloVeioGraus] = useState("");
  const [sentidoTrama, setSentidoTrama] = useState<SentidoTrama>("padrao");
  const [escalaTexturaU, setEscalaTexturaU] = useState("1");
  const [escalaTexturaV, setEscalaTexturaV] = useState("1");
  const [escalaProporcional, setEscalaProporcional] = useState(true);
  const [rotacaoTexturaGraus, setRotacaoTexturaGraus] = useState("0");
  const [usarProjecaoPlanar, setUsarProjecaoPlanar] = useState(false);
  const [observacaoVisual, setObservacaoVisual] = useState("");

  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  // Filter query precedence (§3.2):
  // Ignoradas tab -> status=ignorada&incluir_ignoradas=true
  // Todas tab -> incluir_ignoradas=includeIgnored
  // Other tabs -> status=<value>
  const queryParams = useMemo(() => {
    if (statusTab === "ignorada") {
      return {
        status: "ignorada" as StatusConciliacao,
        incluir_ignoradas: true,
        search,
      };
    }
    if (statusTab === "todas") {
      return {
        incluir_ignoradas: includeIgnored,
        search,
      };
    }
    return {
      status: statusTab,
      search,
    };
  }, [statusTab, includeIgnored, search]);

  const pecasQuery = useModeloPecas(modelo.id, queryParams);
  const subconjuntosQuery = useModeloSubconjuntos(modelo.id);
  const highlightedPecaDetail = usePecaDetail(highlightedPecaId);
  const acabamentosQuery = useAcabamentosList({ limit: 500, offset: 0 });

  const createPecaMutation = useCreateModeloPeca();
  const updatePecaMutation = useUpdatePeca();
  const deletePecaMutation = useDeletePeca();
  const upsertAtributosMutation = useUpsertPecaAtributos();
  const deleteAtributosMutation = useDeletePecaAtributos();
  const deleteSubconjuntoMutation = useDeleteSubconjunto();
  const batchDeleteAtributosMutation = useBatchDeletePecaAtributos();

  const rawPecas = pecasQuery.data?.items ?? [];
  const subconjuntos = subconjuntosQuery.data?.items ?? [];
  const acabamentos = acabamentosQuery.data?.items ?? [];

  const pecas = useMemo(() => {
    if (subconjuntoFilterId === "todos") return rawPecas;
    if (subconjuntoFilterId === "__sem_subconjunto__") {
      return rawPecas.filter((p) => !p.subconjunto_id);
    }
    return rawPecas.filter((p) => p.subconjunto_id === subconjuntoFilterId);
  }, [rawPecas, subconjuntoFilterId]);

  // Reset table multi-selection when active model changes
  useEffect(() => {
    setSelectedPecaIds([]);
    setSubconjuntoFilterId("todos");
    setBulkStatusMsg("");
  }, [modelo.id]);

  // Sync header select-all checkbox indeterminate state
  const selectedSet = useMemo(() => new Set(selectedPecaIds), [selectedPecaIds]);
  const visibleSelectedCount = useMemo(
    () => pecas.filter((p) => selectedSet.has(p.id)).length,
    [pecas, selectedSet],
  );
  const allVisibleSelected =
    pecas.length > 0 && visibleSelectedCount === pecas.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < pecas.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  // Roving-tabindex fallback for toolbar ONLY when native focusgroup is unsupported
  useEffect(() => {
    const bar = bulkToolbarRef.current;
    if (!bar || selectedPecaIds.length === 0) return;
    if ("focusGroup" in HTMLElement.prototype) return;

    const items = Array.from(
      bar.querySelectorAll<HTMLElement>("button:not(:disabled)"),
    );
    if (items.length === 0) return;

    items.forEach((el, idx) => {
      el.tabIndex = idx === 0 ? 0 : -1;
    });

    const onFocusIn = (ev: FocusEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && items.includes(target)) {
        items.forEach((el) => {
          el.tabIndex = el === target ? 0 : -1;
        });
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      const rtl = getComputedStyle(bar).direction === "rtl";
      const steps: Record<string, number> = {
        ArrowRight: rtl ? -1 : 1,
        ArrowLeft: rtl ? 1 : -1,
      };
      let nextIdx: number | null = null;
      const currentIdx = items.indexOf(document.activeElement as HTMLElement);
      if (ev.key in steps && currentIdx !== -1) {
        nextIdx = (currentIdx + steps[ev.key] + items.length) % items.length;
      } else if (ev.key === "Home") {
        nextIdx = 0;
      } else if (ev.key === "End") {
        nextIdx = items.length - 1;
      }
      if (nextIdx !== null) {
        ev.preventDefault();
        items[nextIdx].focus();
      }
    };

    bar.addEventListener("focusin", onFocusIn);
    bar.addEventListener("keydown", onKeyDown);
    return () => {
      bar.removeEventListener("focusin", onFocusIn);
      bar.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedPecaIds.length, subconjuntos.length]);

  const selectedFinishObj: AcabamentoResponse | undefined = useMemo(
    () => acabamentos.find((a) => a.id === selectedAcabamentoId),
    [acabamentos, selectedAcabamentoId],
  );

  // Sync ?pecaId= / ?peca= deep-link from Screen 1 "Editar na Tabela"
  useEffect(() => {
    if (!highlightedPecaId) {
      lastAutoOpenedRef.current = null;
      return;
    }
    if (lastAutoOpenedRef.current === highlightedPecaId) {
      return;
    }
    const foundInList = pecas.find((p) => p.id === highlightedPecaId);
    const targetPeca = foundInList ?? highlightedPecaDetail.data ?? null;
    if (targetPeca && targetPeca.modelo_id === modelo.id) {
      lastAutoOpenedRef.current = highlightedPecaId;
      if (targetPeca.status_conciliacao === "ignorada" && !includeIgnored) {
        setIncludeIgnored(true);
      }
      setEditingPeca(targetPeca);
    }
  }, [highlightedPecaId, pecas, highlightedPecaDetail.data, modelo.id, includeIgnored]);

  // Populate Edit modal whenever editingPeca changes
  useEffect(() => {
    if (!editingPeca) return;
    setEditRotulo(editingPeca.rotulo_exibicao);
    setEditCodExt(editingPeca.codigo_peca_externo ?? "");
    setEditDimX(String(editingPeca.dim_x));
    setEditDimY(String(editingPeca.dim_y));
    setEditDimZ(String(editingPeca.dim_z));
    setEditVisivelPadrao(editingPeca.visivel_padrao);
    setEditObs(editingPeca.observacoes ?? "");
    setEditSubconjuntoId(editingPeca.subconjunto_id ?? "");
    setEditMetaTouched(false);

    if (editingPeca.atributos) {
      setSelectedAcabamentoId(editingPeca.atributos.acabamento_id);
      setSentidoVeio(editingPeca.atributos.sentido_veio ?? "comprimento");
      setAnguloVeioGraus(
        editingPeca.atributos.angulo_veio_graus !== null
          ? String(editingPeca.atributos.angulo_veio_graus)
          : "",
      );
      setSentidoTrama(editingPeca.atributos.sentido_trama ?? "padrao");
      const su = editingPeca.atributos.escala_textura_u ?? 1;
      const sv = editingPeca.atributos.escala_textura_v ?? 1;
      setEscalaTexturaU(String(su));
      setEscalaTexturaV(String(sv));
      setEscalaProporcional(Math.abs(su - sv) <= 0.0001);
      setRotacaoTexturaGraus(
        String(editingPeca.atributos.rotacao_textura_graus ?? 0),
      );
      setUsarProjecaoPlanar(
        Boolean(editingPeca.atributos.usar_projecao_planar),
      );
      setObservacaoVisual(editingPeca.atributos.observacao_visual ?? "");
    } else {
      setSelectedAcabamentoId("");
      setSentidoVeio("comprimento");
      setAnguloVeioGraus("");
      setSentidoTrama("padrao");
      setEscalaTexturaU("1");
      setEscalaTexturaV("1");
      setEscalaProporcional(true);
      setRotacaoTexturaGraus("0");
      setUsarProjecaoPlanar(false);
      setObservacaoVisual("");
    }
    setEditError(null);
    setEditSuccess(null);
  }, [editingPeca]);

  // Sync native <dialog> modals
  useEffect(() => {
    const dialog = addDialogRef.current;
    if (!dialog) return;
    if (isAddOpen && !dialog.open) dialog.showModal();
    else if (!isAddOpen && dialog.open) dialog.close();
  }, [isAddOpen]);

  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!dialog) return;
    if (editingPeca && !dialog.open) dialog.showModal();
    else if (!editingPeca && dialog.open) dialog.close();
  }, [editingPeca]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (pendingDeletePeca && !dialog.open) dialog.showModal();
    else if (!pendingDeletePeca && dialog.open) dialog.close();
  }, [pendingDeletePeca]);

  useEffect(() => {
    const dialog = deleteSubconjuntoDialogRef.current;
    if (!dialog) return;
    if (pendingDeleteSubconjunto && !dialog.open) dialog.showModal();
    else if (!pendingDeleteSubconjunto && dialog.open) dialog.close();
  }, [pendingDeleteSubconjunto]);

  const handleRowPatch = async (
    peca: PecaResponse,
    payload: PecaUpdateRequest,
  ) => {
    setActionError(null);
    setTransitionRecoveryPeca(null);
    try {
      const updated = await updatePecaMutation.mutateAsync({
        pecaId: peca.id,
        data: payload,
      });
      if (editingPeca?.id === updated.id) {
        setEditingPeca(updated);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
        if (err.error_code === "INVALID_STATE_TRANSITION") {
          setTransitionRecoveryPeca(peca);
        }
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : "Erro ao atualizar status da peça.",
        );
      }
    }
  };

  const handleCreateLogicalPart = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAddFormError(null);
    setNewTouched(true);

    const rotuloTrim = newRotulo.trim();
    if (!rotuloTrim) {
      return;
    }

    const dx = Number(newDimX);
    const dy = Number(newDimY);
    const dz = Number(newDimZ);
    if (
      !Number.isFinite(dx) ||
      dx < 0 ||
      !Number.isFinite(dy) ||
      dy < 0 ||
      !Number.isFinite(dz) ||
      dz < 0
    ) {
      setAddFormError("Dimensões devem ser números válidos maiores ou iguais a 0.");
      return;
    }

    try {
      await createPecaMutation.mutateAsync({
        modeloId: modelo.id,
        data: {
          rotulo_exibicao: rotuloTrim,
          node_name_3d: null,
          codigo_peca_externo: newCodExt.trim() || null,
          dim_x: dx,
          dim_y: dy,
          dim_z: dz,
          visivel_padrao: newVisivelPadrao,
          observacoes: newObs.trim() || null,
        },
      });
      setNewRotulo("");
      setNewCodExt("");
      setNewDimX("0");
      setNewDimY("0");
      setNewDimZ("0");
      setNewVisivelPadrao(true);
      setNewObs("");
      setNewTouched(false);
      setIsAddOpen(false);
    } catch (err) {
      setAddFormError(
        err instanceof Error ? err.message : "Erro ao criar peça lógica.",
      );
    }
  };

  const handleSavePartMetadata = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingPeca) return;
    setEditError(null);
    setEditSuccess(null);
    setEditMetaTouched(true);

    const rotuloTrim = editRotulo.trim();
    if (!rotuloTrim) {
      return;
    }

    const isLogical = editingPeca.node_name_3d === null;
    const payload: PecaUpdateRequest = {
      rotulo_exibicao: rotuloTrim,
      subconjunto_id: editSubconjuntoId || null,
      codigo_peca_externo: editCodExt.trim() || null,
      visivel_padrao: editVisivelPadrao,
      observacoes: editObs.trim() || null,
    };

    if (isLogical) {
      const dx = Number(editDimX);
      const dy = Number(editDimY);
      const dz = Number(editDimZ);
      if (
        !Number.isFinite(dx) ||
        dx < 0 ||
        !Number.isFinite(dy) ||
        dy < 0 ||
        !Number.isFinite(dz) ||
        dz < 0
      ) {
        setEditError("Dimensões devem ser números válidos maiores ou iguais a 0.");
        return;
      }
      payload.dim_x = dx;
      payload.dim_y = dy;
      payload.dim_z = dz;
    }

    try {
      const updated = await updatePecaMutation.mutateAsync({
        pecaId: editingPeca.id,
        data: payload,
      });
      setEditingPeca(updated);
      setEditSuccess(
        "Metadados salvos" +
          (editingPeca.status_conciliacao === "pendente_revisao" &&
          updated.status_conciliacao === "ativa"
            ? " (peça promovida para Ativa)."
            : "."),
      );
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Erro ao salvar metadados da peça.",
      );
    }
  };

  const handleSavePartFinish = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingPeca) return;
    setEditError(null);
    setEditSuccess(null);

    if (!selectedAcabamentoId) {
      setEditError("Selecione um acabamento do catálogo para vincular.");
      return;
    }

    const su = Number(escalaTexturaU || "1");
    const sv = Number(escalaTexturaV || "1");
    const rotTex = Number(rotacaoTexturaGraus || "0");
    if (!Number.isFinite(su) || su < 0.05 || su > 100 || !Number.isFinite(sv) || sv < 0.05 || sv > 100) {
      setEditError("Escala de textura (U/V) deve estar entre 0.05 e 100.");
      return;
    }
    if (!Number.isFinite(rotTex) || rotTex < -180 || rotTex > 180) {
      setEditError("Rotação de textura deve estar entre -180 e 180 graus.");
      return;
    }

    const cat =
      selectedFinishObj?.categoria ??
      editingPeca.atributos?.acabamento.categoria;
    const payload: PecaAtributosUpsertRequest = {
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
          setEditError("Ângulo do veio deve estar entre -180 e 180 graus.");
          return;
        }
        payload.angulo_veio_graus = angle;
      }
    } else if (cat === "tecido") {
      payload.sentido_trama = sentidoTrama;
    }

    try {
      const updated = await upsertAtributosMutation.mutateAsync({
        pecaId: editingPeca.id,
        data: payload,
      });
      setEditingPeca(updated);
      setEditSuccess("Acabamento e orientação visual vinculados à peça.");
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Erro ao vincular acabamento.",
      );
    }
  };

  const handleRemovePartFinish = async () => {
    if (!editingPeca) return;
    setEditError(null);
    setEditSuccess(null);
    try {
      const updated = await deleteAtributosMutation.mutateAsync(editingPeca.id);
      setEditingPeca(updated);
      setSelectedAcabamentoId("");
      setAnguloVeioGraus("");
      setObservacaoVisual("");
      setEditSuccess(
        "Acabamento removido. Peça restaurada para o material do .glb ou cinza padrão.",
      );
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Erro ao remover acabamento.",
      );
    }
  };

  const handleConfirmDeletePeca = async () => {
    if (!pendingDeletePeca) return;
    setActionError(null);
    try {
      await deletePecaMutation.mutateAsync(pendingDeletePeca.id);
      if (editingPeca?.id === pendingDeletePeca.id) {
        setEditingPeca(null);
      }
      setSelectedPecaIds((prev) => prev.filter((id) => id !== pendingDeletePeca.id));
      setPendingDeletePeca(null);
    } catch (err) {
      setPendingDeletePeca(null);
      setActionError(
        err instanceof Error ? err.message : "Erro ao excluir peça.",
      );
    }
  };

  const handleConfirmDeleteSubconjunto = async () => {
    if (!pendingDeleteSubconjunto) return;
    setActionError(null);
    try {
      await deleteSubconjuntoMutation.mutateAsync(pendingDeleteSubconjunto.id);
      if (subconjuntoFilterId === pendingDeleteSubconjunto.id) {
        setSubconjuntoFilterId("todos");
      }
      setBulkStatusMsg(
        `Subconjunto "${pendingDeleteSubconjunto.nome}" excluído. As peças foram mantidas desagrupadas.`,
      );
      setPendingDeleteSubconjunto(null);
    } catch (err) {
      setPendingDeleteSubconjunto(null);
      setActionError(
        err instanceof Error ? err.message : "Erro ao excluir subconjunto.",
      );
    }
  };

  const handleBatchRemoveAtributos = async () => {
    if (selectedPecaIds.length === 0) return;
    setActionError(null);
    try {
      const res = await batchDeleteAtributosMutation.mutateAsync({
        modeloId: modelo.id,
        data: { peca_ids: selectedPecaIds, subconjunto_ids: [] },
      });
      setBulkStatusMsg(
        `Acabamentos removidos de ${res.total_atualizadas} ${
          res.total_atualizadas === 1 ? "peça" : "peças"
        }.`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Erro ao remover acabamentos em lote.",
      );
    }
  };

  const toggleSelectPeca = (pecaId: string) => {
    setSelectedPecaIds((prev) =>
      prev.includes(pecaId) ? prev.filter((id) => id !== pecaId) : [...prev, pecaId],
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedPecaIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of pecas) next.delete(p.id);
      } else {
        for (const p of pecas) next.add(p.id);
      }
      return Array.from(next);
    });
  };

  const selectSubconjuntoMembers = (sub: SubconjuntoResponse) => {
    if (sub.peca_ids.length === 0) return;
    const allMembersSelected = sub.peca_ids.every((id) => selectedSet.has(id));
    setSelectedPecaIds((prev) => {
      const next = new Set(prev);
      if (allMembersSelected) {
        for (const id of sub.peca_ids) next.delete(id);
      } else {
        for (const id of sub.peca_ids) next.add(id);
      }
      return Array.from(next);
    });
  };

  const closeEditDialog = () => {
    setEditingPeca(null);
    onHighlightClear?.();
  };

  const activeCategory =
    selectedFinishObj?.categoria ??
    (editingPeca?.atributos?.acabamento_id === selectedAcabamentoId
      ? editingPeca?.atributos?.acabamento.categoria
      : undefined);

  return (
    <section
      aria-label="Peças do Modelo"
      className="rounded border border-outline-subtle bg-surface-card p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-medium text-ink-primary">
              Peças do Modelo
            </h2>
            <span className="rounded-xs border border-outline-subtle bg-surface-subtle px-2 py-0.5 font-mono text-xs tabular-nums text-ink-muted">
              {pecasQuery.data?.total ?? pecas.length}
            </span>
          </div>
          <p className="text-xs text-ink-subtle">
            Modelo{" "}
            <span className="font-mono font-medium text-ink-primary">
              {modelo.cod_modelo}
            </span>{" "}
            · Dimensões exibidas em{" "}
            <span className="font-mono font-medium text-ink-primary">
              {modelo.unidade_medida}
            </span>{" "}
            (armazenamento canônico em <span className="font-mono">mm</span>)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingSubconjunto(null);
              setIsSubconjuntoModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-4 text-sm font-medium text-brand-off-black transition-colors hover:bg-brand-off-white"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>Criar Subconjunto</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAddFormError(null);
              setIsAddOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded bg-brand-off-black px-4 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Adicionar Peça Lógica</span>
          </button>
        </div>
      </div>

      {/* Subconjuntos Bar */}
      <div className="mb-4 rounded border border-outline-subtle bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Subconjuntos ({subconjuntos.length})
            </span>
            <span className="text-[11px] text-ink-subtle">
              Agrupe peças (ex.: Tampo em 3 peças) para selecionar e aplicar materiais em conjunto.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor={subconjuntoFilterSelectId}
              className="text-[11px] font-medium text-ink-muted"
            >
              Subconjunto:
            </label>
            <select
              id={subconjuntoFilterSelectId}
              value={subconjuntoFilterId}
              onChange={(e) => setSubconjuntoFilterId(e.target.value)}
              className="h-8 rounded border border-outline-base bg-surface-card px-2.5 text-xs text-ink-primary"
            >
              <option value="todos">Todos</option>
              <option value="__sem_subconjunto__">Sem subconjunto</option>
              {subconjuntos.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nome} ({sub.total_pecas})
                </option>
              ))}
            </select>
          </div>
        </div>

        {subconjuntos.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {subconjuntos.map((sub) => {
              const allMembersSelected =
                sub.peca_ids.length > 0 &&
                sub.peca_ids.every((id) => selectedSet.has(id));
              return (
                <div
                  key={sub.id}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors ${
                    allMembersSelected
                      ? "border-brand-off-black bg-brand-off-white"
                      : "border-outline-subtle bg-surface-card"
                  }`}
                >
                  <button
                    type="button"
                    disabled={sub.peca_ids.length === 0}
                    aria-pressed={allMembersSelected}
                    onClick={() => selectSubconjuntoMembers(sub)}
                    title="Marcar ou desmarcar peças deste subconjunto"
                    className="inline-flex items-center gap-1.5 font-medium text-ink-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>{sub.nome}</span>
                    <span className="rounded-xs bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                      {sub.total_pecas} {sub.total_pecas === 1 ? "peça" : "peças"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSubconjunto(sub);
                      setIsSubconjuntoModalOpen(true);
                    }}
                    aria-label={`Editar subconjunto ${sub.nome}`}
                    className="rounded-xs p-0.5 text-ink-muted hover:text-ink-primary"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteSubconjunto(sub)}
                    aria-label={`Excluir subconjunto ${sub.nome}`}
                    className="rounded-xs p-0.5 text-ink-muted hover:text-error-text"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Permanent live region outside toolbar for batch status announcements */}
      <p
        role="status"
        className={
          bulkStatusMsg
            ? "mb-4 rounded border border-success-border bg-success-container px-4 py-2.5 text-xs text-success-text"
            : "sr-only"
        }
      >
        {bulkStatusMsg}
      </p>

      {/* Bulk Actions Toolbar when >= 1 part is selected */}
      {selectedPecaIds.length > 0 ? (
        <div
          ref={bulkToolbarRef}
          role="toolbar"
          aria-label="Ações em lote para peças selecionadas"
          {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
          className="mb-4 flex flex-wrap items-center gap-2 rounded border border-brand-off-black bg-brand-off-white px-4 py-2.5"
        >
          <span className="mr-1 font-mono text-xs font-medium tabular-nums text-ink-primary">
            {selectedPecaIds.length}{" "}
            {selectedPecaIds.length === 1 ? "peça selecionada" : "peças selecionadas"}
          </span>

          <div role="group" aria-label="Acabamentos em lote" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsBatchFinishOpen(true)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xs bg-brand-off-black px-3 text-xs font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Aplicar Acabamento em Lote</span>
            </button>

            <button
              type="button"
              disabled={batchDeleteAtributosMutation.isPending}
              onClick={() => {
                void handleBatchRemoveAtributos();
              }}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xs border border-error-border bg-error-container px-3 text-xs font-medium text-error-text hover:bg-error-text hover:text-white disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remover Acabamentos</span>
            </button>
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-outline-base"
          />

          <div role="group" aria-label="Subconjuntos em lote" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEditingSubconjunto(null);
                setIsSubconjuntoModalOpen(true);
              }}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xs border border-outline-strong bg-surface-card px-3 text-xs font-medium text-brand-off-black hover:bg-surface-subtle"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar Subconjunto</span>
            </button>
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-outline-base"
          />

          <div role="group" aria-label="Seleção" className="flex items-center">
            <button
              type="button"
              onClick={() => setSelectedPecaIds([])}
              className="inline-flex min-h-8 items-center rounded-xs px-2.5 text-xs font-medium text-ink-muted hover:text-ink-primary"
            >
              Limpar seleção
            </button>
          </div>
        </div>
      ) : null}

      {/* Filter Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Filtrar peças por status"
            className="flex flex-wrap gap-1.5"
          >
            {STATUS_TABS.map((tab) => {
              const active = statusTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusTab(tab.value)}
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

          <label
            htmlFor={includeIgnoredId}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xs border border-outline-subtle bg-surface px-3 py-1.5 text-xs text-ink-primary"
          >
            <input
              id={includeIgnoredId}
              type="checkbox"
              checked={includeIgnored}
              onChange={(e) => setIncludeIgnored(e.target.checked)}
              className="h-3.5 w-3.5 accent-brand-off-black"
            />
            <span>Incluir ignoradas</span>
          </label>
        </div>

        <div className="w-full sm:w-72">
          <label htmlFor={searchId} className="sr-only">
            Buscar peças do modelo
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar peça, nó 3D ou cód. externo..."
              className="h-9 w-full rounded border border-outline-base bg-surface-card pl-9 pr-3 text-xs text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Canonical Error Alert Banner (including 400 INVALID_STATE_TRANSITION recovery) */}
      {actionError ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded border border-error-border bg-error-container px-4 py-3 text-sm text-error-text"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">{actionError}</p>
              {transitionRecoveryPeca ? (
                <p className="mt-0.5 text-xs">
                  O nó 3D{" "}
                  <span className="font-mono">
                    {transitionRecoveryPeca.node_name_3d}
                  </span>{" "}
                  não está mais no arquivo .glb ativo. Você pode convertê-la em peça lógica ativa.
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {transitionRecoveryPeca ? (
              <button
                type="button"
                onClick={() => {
                  void handleRowPatch(transitionRecoveryPeca, {
                    node_name_3d: null,
                    status_conciliacao: "ativa",
                  });
                }}
                className="rounded-xs border border-error-border bg-surface-card px-3 py-1.5 text-xs font-medium text-error-text hover:bg-error-text hover:text-white"
              >
                Converter em Peça Lógica
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setTransitionRecoveryPeca(null);
              }}
              aria-label="Fechar alerta"
              className="rounded-xs p-1 hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {pecasQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((row) => (
            <div
              key={row}
              className="h-12 animate-pulse rounded border border-outline-subtle bg-surface-subtle"
            />
          ))}
        </div>
      ) : pecas.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-dashed border-outline-base bg-surface px-4 py-12 text-center">
          <Layers className="mb-2 h-8 w-8 text-ink-subtle" aria-hidden="true" />
          <p className="text-sm font-medium text-ink-primary">
            Nenhuma peça para os filtros atuais
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            Ajuste o filtro de status ou adicione uma peça lógica manualmente.
          </p>
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="table-wrapper max-h-[560px] rounded border border-outline-subtle"
        >
          <table className="w-full text-left text-sm">
            <caption id={captionId} className="sr-only">
              Peças do modelo {modelo.cod_modelo}
            </caption>
            <thead>
              <tr className="border-b border-outline-subtle bg-surface-subtle text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                <th scope="col" className="w-10 px-3 py-3 text-center">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="Selecionar todas as peças visíveis"
                    className="h-4 w-4 accent-brand-off-black"
                  />
                </th>
                <th scope="col" className="px-3 py-3">
                  Peça / Rótulo
                </th>
                <th scope="col" className="px-3 py-3">
                  Nó 3D
                </th>
                <th scope="col" className="px-3 py-3">
                  Cód. Externo
                </th>
                <th scope="col" className="px-3 py-3">
                  Medidas (L × A × P)
                </th>
                <th scope="col" className="px-3 py-3">
                  Acabamento / Cor
                </th>
                <th scope="col" className="px-3 py-3">
                  Veio / Trama
                </th>
                <th scope="col" className="px-3 py-3 text-center">
                  Visível
                </th>
                <th scope="col" className="px-3 py-3">
                  Status
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-subtle">
              {pecas.map((peca) => {
                const isHighlighted = peca.id === highlightedPecaId;
                const isRowSelected = selectedSet.has(peca.id);
                const badge = STATUS_BADGE[peca.status_conciliacao];
                const swatchColor =
                  peca.atributos?.acabamento.cor_hex ??
                  (peca.usa_cor_padrao_cinza ? "#9CA3AF" : null);

                return (
                  <tr
                    key={peca.id}
                    data-highlighted={isHighlighted ? "true" : "false"}
                    className={`transition-colors ${
                      isHighlighted
                        ? "bg-brand-off-white ring-1 ring-inset ring-outline-strong"
                        : isRowSelected
                          ? "bg-brand-off-white/70"
                          : "bg-surface-card hover:bg-brand-off-white/40"
                    }`}
                  >
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={isRowSelected}
                        onChange={() => toggleSelectPeca(peca.id)}
                        aria-label={`Selecionar peça ${peca.rotulo_exibicao}`}
                        className="h-4 w-4 accent-brand-off-black"
                      />
                    </td>
                    <th scope="row" className="px-3 py-3 font-normal">
                      <div className="font-medium text-ink-primary">
                        {peca.rotulo_exibicao}
                      </div>
                      {peca.subconjunto_nome ? (
                        <span className="mt-0.5 inline-block rounded-xs border border-outline-subtle bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          {peca.subconjunto_nome}
                        </span>
                      ) : null}
                      {peca.observacoes ? (
                        <div className="max-w-[200px] truncate text-[11px] text-ink-subtle">
                          {peca.observacoes}
                        </div>
                      ) : null}
                    </th>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-ink-muted">
                      {peca.node_name_3d ?? (
                        <span className="italic text-ink-subtle">Peça lógica</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-ink-muted">
                      {peca.codigo_peca_externo ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs tabular-nums text-ink-primary">
                      {formatDimension(peca.dim_x, modelo.unidade_medida)} ×{" "}
                      {formatDimension(peca.dim_y, modelo.unidade_medida)} ×{" "}
                      {formatDimension(peca.dim_z, modelo.unidade_medida)}{" "}
                      {modelo.unidade_medida}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex items-center gap-2 text-xs">
                        {swatchColor ? (
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-outline-base"
                            style={{ backgroundColor: swatchColor }}
                            aria-hidden="true"
                          />
                        ) : null}
                        {peca.atributos ? (
                          <div>
                            <div className="font-mono text-xs font-medium text-ink-primary">
                              {peca.atributos.acabamento.codigo_acabamento}
                            </div>
                            <div className="text-[11px] text-ink-subtle">
                              {peca.atributos.acabamento.descricao}
                            </div>
                          </div>
                        ) : peca.usa_cor_padrao_cinza ? (
                          <span className="text-xs text-ink-muted">
                            Cinza padrão (#9CA3AF)
                          </span>
                        ) : (
                          <span className="text-xs text-ink-muted">
                            Material do .glb
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-ink-muted">
                      {formatVeioTrama(peca)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-center">
                      {peca.visivel_padrao ? (
                        <Eye
                          className="mx-auto h-4 w-4 text-ink-primary"
                          aria-label="Visível por padrão"
                        />
                      ) : (
                        <EyeOff
                          className="mx-auto h-4 w-4 text-ink-subtle"
                          aria-label="Oculta por padrão"
                        />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={`inline-flex rounded-xs border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {peca.status_conciliacao === "pendente_revisao" ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleRowPatch(peca, {
                                status_conciliacao: "ativa",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-xs border border-success-border bg-success-container px-2 py-1 text-[11px] font-medium text-success-text hover:bg-success-text hover:text-white"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Aprovar (Ativa)</span>
                          </button>
                        ) : null}

                        {peca.status_conciliacao === "ausente_no_3d" ||
                        (peca.status_conciliacao === "ignorada" &&
                          peca.node_name_3d !== null) ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleRowPatch(peca, {
                                node_name_3d: null,
                                status_conciliacao: "ativa",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-xs border border-outline-strong bg-surface-card px-2 py-1 text-[11px] font-medium text-brand-off-black hover:bg-brand-off-black hover:text-brand-off-white"
                          >
                            <span>Converter em Peça Lógica</span>
                          </button>
                        ) : null}

                        {peca.status_conciliacao === "ignorada" ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleRowPatch(peca, {
                                status_conciliacao: "ativa",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-xs border border-outline-base bg-surface-card px-2 py-1 text-[11px] font-medium text-ink-primary hover:border-outline-strong"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Restaurar (Ativa)</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              void handleRowPatch(peca, {
                                status_conciliacao: "ignorada",
                              });
                            }}
                            className="rounded-xs border border-outline-subtle bg-surface-subtle px-2 py-1 text-[11px] font-medium text-ink-muted hover:border-outline-base hover:text-ink-primary"
                          >
                            Ignorar
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingPeca(peca)}
                          aria-label={`Editar peça ${peca.rotulo_exibicao}`}
                          className="inline-flex items-center gap-1 rounded-xs border border-outline-subtle bg-surface-card px-2 py-1 text-[11px] font-medium text-ink-primary hover:border-outline-strong"
                        >
                          <Edit3 className="h-3 w-3" aria-hidden="true" />
                          <span>Editar</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPendingDeletePeca(peca)}
                          aria-label={`Excluir peça ${peca.rotulo_exibicao}`}
                          className="inline-flex items-center gap-1 rounded-xs border border-outline-subtle bg-surface-card px-2 py-1 text-[11px] font-medium text-ink-muted hover:border-error-border hover:bg-error-container hover:text-error-text"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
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

      {/* Add Logical Part Native Modal <dialog> */}
      <dialog
        ref={addDialogRef}
        aria-labelledby={addDialogTitleId}
        onClose={() => {
          if (addDialogRef.current) {
            addDialogRef.current.returnValue = "";
          }
          setIsAddOpen(false);
        }}
        className="w-full max-w-lg rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="mb-4 flex items-center justify-between border-b border-outline-subtle pb-3">
          <h1 id={addDialogTitleId} className="text-xl font-medium text-ink-primary">
            Adicionar Peça Lógica
          </h1>
          <button
            type="button"
            onClick={() => setIsAddOpen(false)}
            aria-label="Fechar modal"
            className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {addFormError ? (
          <div
            role="alert"
            className="mb-4 rounded border border-error-border bg-error-container px-3 py-2 text-xs text-error-text"
          >
            {addFormError}
          </div>
        ) : null}

        <form
          noValidate
          onSubmit={(e) => {
            void handleCreateLogicalPart(e);
          }}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor={addRotuloId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Rótulo da Peça *
            </label>
            <input
              id={addRotuloId}
              type="text"
              required
              autoFocus
              maxLength={200}
              value={newRotulo}
              onChange={(e) => setNewRotulo(e.target.value)}
              onBlur={() => setNewTouched(true)}
              aria-invalid={newTouched && !newRotulo.trim() ? "true" : "false"}
              aria-describedby={
                newTouched && !newRotulo.trim() ? addRotuloErrId : undefined
              }
              placeholder="Ferragem Oculta / Kit Fixação"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                newTouched && !newRotulo.trim() ? "user-invalid-fallback" : ""
              }`}
            />
            {newTouched && !newRotulo.trim() ? (
              <p id={addRotuloErrId} className="mt-1 text-xs text-error-text">
                Informe o rótulo da peça lógica.
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={addCodExtId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Código Externo
            </label>
            <input
              id={addCodExtId}
              type="text"
              maxLength={100}
              value={newCodExt}
              onChange={(e) => setNewCodExt(e.target.value)}
              placeholder="KIT-FIX-01"
              className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor={addDimXId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Largura (mm)
              </label>
              <input
                id={addDimXId}
                type="number"
                min={0}
                max={99999999.9999}
                step="any"
                value={newDimX}
                onChange={(e) => setNewDimX(e.target.value)}
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary"
              />
            </div>
            <div>
              <label
                htmlFor={addDimYId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Altura (mm)
              </label>
              <input
                id={addDimYId}
                type="number"
                min={0}
                max={99999999.9999}
                step="any"
                value={newDimY}
                onChange={(e) => setNewDimY(e.target.value)}
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary"
              />
            </div>
            <div>
              <label
                htmlFor={addDimZId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Profund. (mm)
              </label>
              <input
                id={addDimZId}
                type="number"
                min={0}
                max={99999999.9999}
                step="any"
                value={newDimZ}
                onChange={(e) => setNewDimZ(e.target.value)}
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink-primary">
            <input
              type="checkbox"
              checked={newVisivelPadrao}
              onChange={(e) => setNewVisivelPadrao(e.target.checked)}
              className="h-4 w-4 accent-brand-off-black"
            />
            <span>Visível por padrão no visualizador</span>
          </label>

          <div>
            <label
              htmlFor={addObsId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Observações Técnicas
            </label>
            <textarea
              id={addObsId}
              rows={2}
              maxLength={2000}
              value={newObs}
              onChange={(e) => setNewObs(e.target.value)}
              className="w-full rounded border border-outline-base bg-surface-card px-3 py-2 text-sm text-ink-primary"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-outline-subtle pt-4">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={createPecaMutation.isPending}
              className="h-10 rounded bg-brand-off-black px-5 text-sm font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              {createPecaMutation.isPending ? "Criando..." : "Criar Peça Lógica"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Edit Part Metadata & Finish Native Modal <dialog> */}
      <dialog
        ref={editDialogRef}
        aria-labelledby={editDialogTitleId}
        onClose={() => {
          if (editDialogRef.current) {
            editDialogRef.current.returnValue = "";
          }
          closeEditDialog();
        }}
        className="w-full max-w-2xl rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-subtle pb-3">
          <div>
            <h1 id={editDialogTitleId} className="text-xl font-medium text-ink-primary">
              Editar Peça · {editingPeca?.rotulo_exibicao}
            </h1>
            <p className="mt-0.5 font-mono text-xs text-ink-subtle">
              {editingPeca?.node_name_3d
                ? `Nó 3D: ${editingPeca.node_name_3d}`
                : "Peça lógica (sem geometria 3D vinculada)"}
            </p>
          </div>
          <button
            type="button"
            onClick={closeEditDialog}
            aria-label="Fechar editor da peça"
            className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {editError ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded border border-error-border bg-error-container px-3 py-2.5 text-xs text-error-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{editError}</span>
          </div>
        ) : null}

        {editSuccess ? (
          <div
            role="status"
            className="mb-4 rounded border border-success-border bg-success-container px-3 py-2.5 text-xs text-success-text"
          >
            {editSuccess}
          </div>
        ) : null}

        {editingPeca ? (
          <div className="space-y-6">
            {/* Form 1: Metadata & Dimensions */}
            <form
              noValidate
              onSubmit={(e) => {
                void handleSavePartMetadata(e);
              }}
              className="space-y-4 rounded border border-outline-subtle bg-surface p-4"
            >
              <h2 className="text-sm font-medium uppercase tracking-wider text-ink-muted">
                Metadados e Dimensões
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={editRotuloId}
                    className="mb-1 block text-xs font-medium text-ink-primary"
                  >
                    Rótulo de Exibição *
                  </label>
                  <input
                    id={editRotuloId}
                    type="text"
                    required
                    maxLength={200}
                    value={editRotulo}
                    onChange={(e) => setEditRotulo(e.target.value)}
                    onBlur={() => setEditMetaTouched(true)}
                    aria-invalid={
                      editMetaTouched && !editRotulo.trim() ? "true" : "false"
                    }
                    aria-describedby={
                      editMetaTouched && !editRotulo.trim()
                        ? editRotuloErrId
                        : undefined
                    }
                    className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                      editMetaTouched && !editRotulo.trim()
                        ? "user-invalid-fallback"
                        : ""
                    }`}
                  />
                  {editMetaTouched && !editRotulo.trim() ? (
                    <p
                      id={editRotuloErrId}
                      className="mt-1 text-xs text-error-text"
                    >
                      Informe o rótulo da peça.
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={editCodExtId}
                    className="mb-1 block text-xs font-medium text-ink-primary"
                  >
                    Código Externo
                  </label>
                  <input
                    id={editCodExtId}
                    type="text"
                    maxLength={100}
                    value={editCodExt}
                    onChange={(e) => setEditCodExt(e.target.value)}
                    className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={editSubconjuntoIdField}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Subconjunto
                </label>
                <select
                  id={editSubconjuntoIdField}
                  value={editSubconjuntoId}
                  onChange={(e) => setEditSubconjuntoId(e.target.value)}
                  className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary"
                >
                  <option value="">— Sem subconjunto —</option>
                  {subconjuntos.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.nome} ({sub.total_pecas})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-medium text-ink-primary">
                    Dimensões (armazenamento canônico em mm)
                  </span>
                  {editingPeca.node_name_3d !== null ? (
                    <span className="text-[11px] text-ink-subtle">
                      Somente leitura (derivadas do .glb)
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor={editDimXId}
                      className="mb-0.5 block text-[11px] text-ink-muted"
                    >
                      Largura (mm)
                    </label>
                    <input
                      id={editDimXId}
                      type="number"
                      min={0}
                      max={99999999.9999}
                      step="any"
                      disabled={editingPeca.node_name_3d !== null}
                      value={editDimX}
                      onChange={(e) => setEditDimX(e.target.value)}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2.5 font-mono text-xs text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={editDimYId}
                      className="mb-0.5 block text-[11px] text-ink-muted"
                    >
                      Altura (mm)
                    </label>
                    <input
                      id={editDimYId}
                      type="number"
                      min={0}
                      max={99999999.9999}
                      step="any"
                      disabled={editingPeca.node_name_3d !== null}
                      value={editDimY}
                      onChange={(e) => setEditDimY(e.target.value)}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2.5 font-mono text-xs text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={editDimZId}
                      className="mb-0.5 block text-[11px] text-ink-muted"
                    >
                      Profund. (mm)
                    </label>
                    <input
                      id={editDimZId}
                      type="number"
                      min={0}
                      max={99999999.9999}
                      step="any"
                      disabled={editingPeca.node_name_3d !== null}
                      value={editDimZ}
                      onChange={(e) => setEditDimZ(e.target.value)}
                      className="h-9 w-full rounded border border-outline-base bg-surface-card px-2.5 font-mono text-xs text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                    />
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ink-primary">
                <input
                  type="checkbox"
                  checked={editVisivelPadrao}
                  onChange={(e) => setEditVisivelPadrao(e.target.checked)}
                  className="h-4 w-4 accent-brand-off-black"
                />
                <span>Visível por padrão no visualizador</span>
              </label>

              <div>
                <label
                  htmlFor={editObsId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Observações
                </label>
                <textarea
                  id={editObsId}
                  rows={2}
                  maxLength={2000}
                  value={editObs}
                  onChange={(e) => setEditObs(e.target.value)}
                  className="w-full rounded border border-outline-base bg-surface-card px-3 py-2 text-sm text-ink-primary"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={updatePecaMutation.isPending}
                  className="h-10 rounded bg-brand-off-black px-4 text-xs font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                >
                  {updatePecaMutation.isPending
                    ? "Salvando..."
                    : "Salvar Metadados"}
                </button>
              </div>
            </form>

            {/* Form 2: Finish Attributes */}
            <form
              noValidate
              onSubmit={(e) => {
                void handleSavePartFinish(e);
              }}
              className="space-y-4 rounded border border-outline-subtle bg-surface p-4"
            >
              <h2 className="text-sm font-medium uppercase tracking-wider text-ink-muted">
                Acabamento & Orientação Física
              </h2>

              <div>
                <label
                  htmlFor={editAcabamentoId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Acabamento do Catálogo
                </label>
                <div className="flex items-center gap-2">
                  <span
                    className="h-5 w-5 shrink-0 rounded-full border border-outline-base"
                    style={{
                      backgroundColor:
                        selectedFinishObj?.cor_hex ??
                        editingPeca.atributos?.acabamento.cor_hex ??
                        "#9CA3AF",
                    }}
                    aria-hidden="true"
                  />
                  <select
                    id={editAcabamentoId}
                    value={selectedAcabamentoId}
                    onChange={(e) => setSelectedAcabamentoId(e.target.value)}
                    className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary"
                  >
                    <option value="">
                      — Sem acabamento vinculado (Cinza padrão / .glb) —
                    </option>
                    {acabamentos.map((acab) => (
                      <option key={acab.id} value={acab.id}>
                        {acab.codigo_acabamento} · {acab.descricao} (
                        {CATEGORY_LABELS[acab.categoria]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeCategory === "madeira" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={editVeioId}
                      className="mb-1 block text-xs font-medium text-ink-primary"
                    >
                      Sentido do Veio *
                    </label>
                    <select
                      id={editVeioId}
                      value={sentidoVeio}
                      onChange={(e) => {
                        const next = e.target.value as SentidoVeio;
                        setSentidoVeio(next);
                        if (next === "nao_aplica") {
                          setAnguloVeioGraus("");
                        }
                      }}
                      className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary"
                    >
                      <option value="comprimento">Comprimento</option>
                      <option value="largura">Largura</option>
                      <option value="nao_aplica">Não aplica</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={editAnguloId}
                      className="mb-1 block text-xs font-medium text-ink-primary"
                    >
                      Ângulo do Veio (graus, -180..180)
                    </label>
                    <input
                      id={editAnguloId}
                      type="number"
                      min={-180}
                      max={180}
                      step="1"
                      disabled={sentidoVeio === "nao_aplica"}
                      value={anguloVeioGraus}
                      onChange={(e) => setAnguloVeioGraus(e.target.value)}
                      placeholder="0"
                      className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                    />
                  </div>
                </div>
              ) : null}

              {activeCategory === "tecido" ? (
                <div>
                  <label
                    htmlFor={editTramaId}
                    className="mb-1 block text-xs font-medium text-ink-primary"
                  >
                    Sentido da Trama *
                  </label>
                  <select
                    id={editTramaId}
                    value={sentidoTrama}
                    onChange={(e) =>
                      setSentidoTrama(e.target.value as SentidoTrama)
                    }
                    className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary"
                  >
                    <option value="padrao">Padrão (0°)</option>
                    <option value="rotacionado_90">Rotacionado 90°</option>
                  </select>
                </div>
              ) : null}

              {activeCategory === "laca" ||
              activeCategory === "pintura_eletrostatica" ? (
                <p className="text-xs text-ink-subtle">
                  A categoria{" "}
                  <span className="font-medium text-ink-primary">
                    {CATEGORY_LABELS[activeCategory]}
                  </span>{" "}
                  não utiliza orientação de veio ou trama.
                </p>
              ) : null}

              {selectedAcabamentoId ? (
                <div className="space-y-3 rounded border border-outline-subtle bg-surface-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                      Escala & Rotação do Material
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
                      <span>Escala proporcional (U = V)</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label
                        htmlFor={editEscalaUId}
                        className="mb-1 block text-[11px] text-ink-muted"
                      >
                        Escala U (0.05..100)
                      </label>
                      <input
                        id={editEscalaUId}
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
                        htmlFor={editEscalaVId}
                        className="mb-1 block text-[11px] text-ink-muted"
                      >
                        Escala V (0.05..100)
                      </label>
                      <input
                        id={editEscalaVId}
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
                        htmlFor={editRotacaoTexId}
                        className="mb-1 block text-[11px] text-ink-muted"
                      >
                        Rotação (° -180..180)
                      </label>
                      <input
                        id={editRotacaoTexId}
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

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-primary">
                    <input
                      type="checkbox"
                      checked={usarProjecaoPlanar}
                      onChange={(e) => setUsarProjecaoPlanar(e.target.checked)}
                      className="h-3.5 w-3.5 accent-brand-off-black"
                    />
                    <span>Usar projeção planar métrica (sobrescrever UVs do .glb)</span>
                  </label>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor={editObsVisualId}
                  className="mb-1 block text-xs font-medium text-ink-primary"
                >
                  Observação Visual (opcional, máx. 255 caracteres)
                </label>
                <input
                  id={editObsVisualId}
                  type="text"
                  maxLength={255}
                  value={observacaoVisual}
                  onChange={(e) => setObservacaoVisual(e.target.value)}
                  placeholder="Ex.: Seleção de lâmina contínua na borda frontal"
                  className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {editingPeca.atributos ? (
                  <button
                    type="button"
                    disabled={deleteAtributosMutation.isPending}
                    onClick={() => {
                      void handleRemovePartFinish();
                    }}
                    className="h-10 rounded border border-error-border bg-error-container px-4 text-xs font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Remover Acabamento
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditDialog}
                    className="h-10 rounded bg-brand-off-white px-4 text-xs font-medium text-brand-off-black hover:bg-brand-linho"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      upsertAtributosMutation.isPending || !selectedAcabamentoId
                    }
                    className="h-10 rounded bg-brand-off-black px-4 text-xs font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
                  >
                    {upsertAtributosMutation.isPending
                      ? "Salvando..."
                      : "Salvar Acabamento"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : null}
      </dialog>

      {/* Delete Part Confirmation Native Modal <dialog> */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteDialogTitleId}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setPendingDeletePeca(null);
        }}
        className="w-full max-w-md rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-error-text"
            aria-hidden="true"
          />
          <div className="space-y-2">
            <h1
              id={deleteDialogTitleId}
              className="text-lg font-medium text-ink-primary"
            >
              Excluir peça da tabela?
            </h1>
            <p className="text-sm text-ink-muted">
              A peça{" "}
              <strong className="text-ink-primary">
                {pendingDeletePeca?.rotulo_exibicao}
              </strong>{" "}
              será removida permanentemente deste modelo.
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setPendingDeletePeca(null)}
            className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deletePecaMutation.isPending}
            onClick={() => {
              void handleConfirmDeletePeca();
            }}
            className="h-10 rounded border border-error-border bg-error-container px-4 text-sm font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {deletePecaMutation.isPending
              ? "Excluindo..."
              : "Confirmar Exclusão"}
          </button>
        </div>
      </dialog>

      {/* Delete Subconjunto Confirmation Native Modal <dialog> */}
      <dialog
        ref={deleteSubconjuntoDialogRef}
        aria-labelledby={deleteSubconjuntoDialogTitleId}
        onClose={() => {
          if (deleteSubconjuntoDialogRef.current) {
            deleteSubconjuntoDialogRef.current.returnValue = "";
          }
          setPendingDeleteSubconjunto(null);
        }}
        className="w-full max-w-md rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-error-text"
            aria-hidden="true"
          />
          <div className="space-y-2">
            <h1
              id={deleteSubconjuntoDialogTitleId}
              className="text-lg font-medium text-ink-primary"
            >
              Excluir subconjunto?
            </h1>
            <p className="text-sm text-ink-muted">
              O subconjunto{" "}
              <strong className="text-ink-primary">
                {pendingDeleteSubconjunto?.nome}
              </strong>{" "}
              será removido. As peças vinculadas permanecerão no modelo sem
              agrupamento.
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setPendingDeleteSubconjunto(null)}
            className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleteSubconjuntoMutation.isPending}
            onClick={() => {
              void handleConfirmDeleteSubconjunto();
            }}
            className="h-10 rounded border border-error-border bg-error-container px-4 text-sm font-medium text-error-text hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {deleteSubconjuntoMutation.isPending
              ? "Excluindo..."
              : "Excluir Subconjunto"}
          </button>
        </div>
      </dialog>

      <SubconjuntoModal
        isOpen={isSubconjuntoModalOpen}
        modeloId={modelo.id}
        pecas={rawPecas}
        editingSubconjunto={editingSubconjunto}
        initialSelectedPecaIds={editingSubconjunto ? [] : selectedPecaIds}
        onClose={() => {
          setIsSubconjuntoModalOpen(false);
          setEditingSubconjunto(null);
        }}
        onSaved={(sub) => {
          setBulkStatusMsg(
            `Subconjunto "${sub.nome}" salvo com ${sub.total_pecas} ${
              sub.total_pecas === 1 ? "peça" : "peças"
            }.`,
          );
        }}
      />

      <BatchFinishModal
        isOpen={isBatchFinishOpen}
        lockedModelo={modelo}
        initialPecaIds={selectedPecaIds}
        onClose={() => setIsBatchFinishOpen(false)}
        onBatchApplied={(res) => {
          setBulkStatusMsg(
            `Acabamento aplicado em ${res.total_atualizadas} ${
              res.total_atualizadas === 1 ? "peça" : "peças"
            }.`,
          );
        }}
      />
    </section>
  );
}
