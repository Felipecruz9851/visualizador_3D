import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, FilePlus2, Save, Trash2, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import {
  useAmbienteDetail,
  useAmbientesList,
  useCreateAmbiente,
  useDeleteAmbiente,
  useSaveAmbienteCena,
} from "../api/ambientes";
import { useModelosList } from "../api/modelos";
import type {
  AmbienteItemUpsertInput,
  ModeloResponse,
  UnidadeMedida,
} from "../api/types";
import { CatalogAndScenePanel } from "../components/configurator/CatalogAndScenePanel";
import { InstanceInspectorPanel } from "../components/configurator/InstanceInspectorPanel";
import { useConfiguratorStore } from "../store/useConfiguratorStore";
import { ConfiguratorViewport3D } from "../three/configurator/ConfiguratorViewport3D";

const DISPLAY_UNITS: UnidadeMedida[] = ["mm", "cm", "m"];

export function ConfiguratorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlAmbienteId = searchParams.get("ambienteId");

  const modelosQuery = useModelosList({ limit: 200 });
  const modelos = modelosQuery.data?.items ?? [];
  const modelosById = useMemo(() => {
    const map = new Map<string, ModeloResponse>();
    for (const m of modelos) {
      map.set(m.id, m);
    }
    return map;
  }, [modelos]);

  const ambientesQuery = useAmbientesList({ limit: 100 });
  const ambientes = ambientesQuery.data?.items ?? [];

  const activeAmbienteId = useConfiguratorStore((s) => s.activeAmbienteId);
  const ambienteNome = useConfiguratorStore((s) => s.ambienteNome);
  const ambienteDescricao = useConfiguratorStore((s) => s.ambienteDescricao);
  const instances = useConfiguratorStore((s) => s.instances);
  const salaConfig = useConfiguratorStore((s) => s.salaConfig);
  const snapConfig = useConfiguratorStore((s) => s.snapConfig);
  const displayUnit = useConfiguratorStore((s) => s.displayUnit);
  const isDirty = useConfiguratorStore((s) => s.isDirty);

  const loadFromAmbienteDetail = useConfiguratorStore(
    (s) => s.loadFromAmbienteDetail,
  );
  const resetNewScene = useConfiguratorStore((s) => s.resetNewScene);
  const markCleanSaved = useConfiguratorStore((s) => s.markCleanSaved);
  const setDisplayUnit = useConfiguratorStore((s) => s.setDisplayUnit);
  const setAmbienteMeta = useConfiguratorStore((s) => s.setAmbienteMeta);

  const ambienteDetailQuery = useAmbienteDetail(urlAmbienteId);
  const createAmbienteMutation = useCreateAmbiente();
  const saveCenaMutation = useSaveAmbienteCena();
  const deleteAmbienteMutation = useDeleteAmbiente();

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveDialogRef = useRef<HTMLDialogElement | null>(null);
  const saveDialogTitleId = useId();
  const loadedAmbienteKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!urlAmbienteId || !ambienteDetailQuery.data?.ambiente) return;
    const detail = ambienteDetailQuery.data;
    const key = `${detail.ambiente.id}:${detail.ambiente.updated_at}`;
    if (loadedAmbienteKeyRef.current !== key) {
      loadedAmbienteKeyRef.current = key;
      loadFromAmbienteDetail(detail);
    }
  }, [urlAmbienteId, ambienteDetailQuery.data, loadFromAmbienteDetail]);

  useEffect(() => {
    const dialog = saveDialogRef.current;
    if (!dialog) return;
    if (saveDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!saveDialogOpen && dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [saveDialogOpen]);

  const buildPayloadItems = (): AmbienteItemUpsertInput[] =>
    instances.map((inst, idx) => ({
      modelo_id: inst.modeloId,
      rotulo: inst.rotulo,
      pos_x: inst.posX,
      pos_y: inst.posY,
      pos_z: inst.posZ,
      rot_y_graus: inst.rotYDeg,
      travado: inst.travado,
      ordem_exibicao: idx,
    }));

  const handleSaveCurrent = async () => {
    setFeedback(null);
    setErrorMsg(null);
    if (!activeAmbienteId) {
      setDraftName(ambienteNome || "Novo Ambiente 3D");
      setDraftDescription(ambienteDescricao ?? "");
      setSaveDialogOpen(true);
      return;
    }

    try {
      const saved = await saveCenaMutation.mutateAsync({
        ambienteId: activeAmbienteId,
        data: {
          unidade_exibicao: displayUnit,
          sala_config: salaConfig,
          snap_config: snapConfig,
          itens: buildPayloadItems(),
        },
      });
      loadedAmbienteKeyRef.current = `${saved.ambiente.id}:${saved.ambiente.updated_at}`;
      markCleanSaved(
        saved.ambiente.id,
        saved.ambiente.nome,
        saved.ambiente.descricao,
      );
      setFeedback("Ambiente salvo com sucesso.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao salvar ambiente.",
      );
    }
  };

  const handleCreateFromDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = draftName.trim();
    if (!cleanedName) return;

    setFeedback(null);
    setErrorMsg(null);
    try {
      const created = await createAmbienteMutation.mutateAsync({
        nome: cleanedName,
        descricao: draftDescription.trim() || null,
        unidade_exibicao: displayUnit,
        sala_config: salaConfig,
        snap_config: snapConfig,
        itens: buildPayloadItems(),
      });
      loadedAmbienteKeyRef.current = `${created.ambiente.id}:${created.ambiente.updated_at}`;
      markCleanSaved(
        created.ambiente.id,
        created.ambiente.nome,
        created.ambiente.descricao,
      );
      setAmbienteMeta(created.ambiente.nome, created.ambiente.descricao);
      const next = new URLSearchParams(searchParams);
      next.set("ambienteId", created.ambiente.id);
      setSearchParams(next, { replace: true });
      setSaveDialogOpen(false);
      setFeedback("Ambiente criado e salvo.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao criar ambiente.",
      );
    }
  };

  const handleSelectAmbiente = (nextId: string) => {
    setFeedback(null);
    setErrorMsg(null);
    if (!nextId) {
      loadedAmbienteKeyRef.current = null;
      resetNewScene();
      const next = new URLSearchParams(searchParams);
      next.delete("ambienteId");
      setSearchParams(next);
      return;
    }
    loadedAmbienteKeyRef.current = null;
    const next = new URLSearchParams(searchParams);
    next.set("ambienteId", nextId);
    setSearchParams(next);
  };

  const handleDeleteCurrent = async () => {
    if (!activeAmbienteId) return;
    setFeedback(null);
    setErrorMsg(null);
    try {
      await deleteAmbienteMutation.mutateAsync(activeAmbienteId);
      loadedAmbienteKeyRef.current = null;
      resetNewScene();
      const next = new URLSearchParams(searchParams);
      next.delete("ambienteId");
      setSearchParams(next, { replace: true });
      setFeedback("Ambiente excluído.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao excluir ambiente.",
      );
    }
  };

  const isMutating =
    createAmbienteMutation.isPending ||
    saveCenaMutation.isPending ||
    deleteAmbienteMutation.isPending;

  return (
    <main className="flex flex-col flex-1 min-h-0 lg:overflow-hidden bg-brand-off-white">
      {/* Workspace Strip */}
      <div className="shrink-0 bg-surface-card border-b border-outline-subtle">
        <div className="w-full px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-subtle block">
                Exibição & Montagem
              </span>
              <h1 className="font-serif text-xl text-ink-primary leading-tight">
                Configurador 3D Interativo
              </h1>
            </div>

            <div className="flex items-center gap-2 border-l border-outline-subtle pl-3">
              <label
                htmlFor="configurator-ambiente-select"
                className="text-xs font-medium text-ink-muted"
              >
                Ambiente:
              </label>
              <select
                id="configurator-ambiente-select"
                value={activeAmbienteId ?? ""}
                onChange={(e) => handleSelectAmbiente(e.target.value)}
                className="h-9 min-w-[200px] max-w-[300px] px-3 rounded border border-outline-base bg-surface-card text-sm text-ink-primary"
              >
                <option value="">(Composição não salva)</option>
                {ambientes.map((amb) => (
                  <option key={amb.id} value={amb.id}>
                    {amb.nome} ({amb.total_itens})
                  </option>
                ))}
              </select>

              {isDirty && (
                <span className="px-2 py-0.5 rounded-xs bg-warning-container border border-warning-border text-[11px] font-medium text-warning-text">
                  Alterações não salvas
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {feedback && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-success-container border border-success-border text-xs font-medium text-success-text">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{feedback}</span>
              </span>
            )}
            {errorMsg && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-error-container border border-error-border text-xs font-medium text-error-text">
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </span>
            )}

            <div
              role="group"
              aria-label="Unidade de exibição no configurador"
              className="inline-flex rounded border border-outline-base bg-surface-subtle p-0.5 mr-1"
            >
              {DISPLAY_UNITS.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  aria-pressed={displayUnit === unit}
                  onClick={() => setDisplayUnit(unit)}
                  className={`h-7 px-2.5 rounded-xs font-mono text-xs font-medium transition-colors ${
                    displayUnit === unit
                      ? "bg-brand-off-black text-brand-off-white"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleSelectAmbiente("")}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle"
            >
              <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Novo</span>
            </button>

            <button
              type="button"
              disabled={isMutating}
              onClick={handleSaveCurrent}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded bg-brand-off-black text-brand-off-white text-xs font-medium hover:bg-brand-eucalipto hover:text-brand-off-black disabled:opacity-40 transition-colors"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{activeAmbienteId ? "Salvar" : "Salvar Como"}</span>
            </button>

            {activeAmbienteId && (
              <>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => {
                    setDraftName(`${ambienteNome} (Cópia)`);
                    setDraftDescription(ambienteDescricao ?? "");
                    setSaveDialogOpen(true);
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle"
                >
                  <span>Salvar Como</span>
                </button>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={handleDeleteCurrent}
                  aria-label="Excluir ambiente salvo"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xs border border-error-border bg-error-container text-error-text hover:opacity-90"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Strict 3-Column Layout */}
      <div
        data-testid="configurator-3col-grid"
        className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
      >
        <CatalogAndScenePanel modelos={modelos} modelosById={modelosById} />
        <ConfiguratorViewport3D modelosById={modelosById} />
        <InstanceInspectorPanel modelosById={modelosById} />
      </div>

      {/* Native <dialog> for naming/saving environment */}
      <dialog
        ref={saveDialogRef}
        aria-labelledby={saveDialogTitleId}
        onClose={() => {
          if (saveDialogRef.current) {
            saveDialogRef.current.returnValue = "";
          }
          setSaveDialogOpen(false);
        }}
        className="w-full max-w-md rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <div className="flex items-center justify-between border-b border-outline-subtle pb-3 mb-4">
          <h1 id={saveDialogTitleId} className="text-lg font-medium text-ink-primary">
            Salvar Ambiente 3D
          </h1>
          <button
            type="button"
            onClick={() => setSaveDialogOpen(false)}
            aria-label="Fechar janela de salvar ambiente"
            className="rounded-xs p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleCreateFromDialog} className="space-y-4">
          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-primary">Nome do Ambiente</span>
            <input
              type="text"
              required
              autoFocus
              maxLength={200}
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Ex.: Living Modular Chanfrado"
              className="w-full h-9 px-3 rounded border border-outline-base bg-surface text-sm text-ink-primary"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-primary">Descrição (opcional)</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              className="w-full p-2.5 rounded border border-outline-base bg-surface text-xs text-ink-primary"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSaveDialogOpen(false)}
              className="h-9 px-4 rounded-xs border border-outline-base text-xs font-medium text-ink-muted hover:text-ink-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!draftName.trim() || createAmbienteMutation.isPending}
              className="h-9 px-4 rounded bg-brand-off-black text-brand-off-white text-xs font-medium hover:bg-brand-eucalipto hover:text-brand-off-black disabled:opacity-40"
            >
              {createAmbienteMutation.isPending ? "Salvando..." : "Confirmar"}
            </button>
          </div>
        </form>
      </dialog>
    </main>
  );
}

export default ConfiguratorPage;
