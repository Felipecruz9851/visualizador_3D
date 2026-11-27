import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { AlertCircle, AlertTriangle, FileUp, Upload } from "lucide-react";
import { ApiError } from "../../api/client";
import type {
  ModeloComPecasResponse,
  ModeloConciliacaoResponse,
  ModeloCreateInput,
  ModeloResponse,
  ModeloUpdateRequest,
  UnidadeMedida,
} from "../../api/types";

const MAX_GLB_SIZE_BYTES = 104_857_600; // 100 MB (spec.md Q5)
const COD_MODELO_PATTERN = "^[A-Za-z0-9._-]+$";

const UNIT_OPTIONS: Array<{ value: UnidadeMedida; label: string; hint: string }> = [
  { value: "mm", label: "mm", hint: "Canônico (×1)" },
  { value: "cm", label: "cm", hint: "Visual (÷10)" },
  { value: "m", label: "m", hint: "Visual (÷1000)" },
];

export interface ModelUploadFormProps {
  mode: "create" | "edit";
  modelo?: ModeloResponse | null;
  isSubmittingMetadata?: boolean;
  isReplacingGlb?: boolean;
  onCreateModelo: (
    input: ModeloCreateInput,
  ) => Promise<ModeloComPecasResponse>;
  onUpdateModelo: (
    modeloId: string,
    data: ModeloUpdateRequest,
  ) => Promise<ModeloResponse>;
  onReplaceGlb: (
    modeloId: string,
    arquivoGlb: File,
  ) => Promise<ModeloConciliacaoResponse>;
  onCancelCreate?: () => void;
}

function validateGlbFile(file: File | null): string | null {
  if (!file) {
    return "Selecione um arquivo .glb válido para continuar.";
  }
  if (!file.name.toLowerCase().endsWith(".glb")) {
    return "Formato inválido: apenas arquivos binários .glb são aceitos.";
  }
  if (file.size === 0) {
    return "O arquivo .glb selecionado está vazio (0 bytes).";
  }
  if (file.size > MAX_GLB_SIZE_BYTES) {
    return "O arquivo .glb excede o limite máximo permitido de 100 MB.";
  }
  return null;
}

export function ModelUploadForm({
  mode,
  modelo = null,
  isSubmittingMetadata = false,
  isReplacingGlb = false,
  onCreateModelo,
  onUpdateModelo,
  onReplaceGlb,
  onCancelCreate,
}: ModelUploadFormProps) {
  const isEditMode = mode === "edit" && modelo !== null;

  const codModeloId = useId();
  const codModeloErrorId = useId();
  const nomeId = useId();
  const codigoExtId = useId();
  const descricaoId = useId();
  const glbFileInputId = useId();
  const unitGuardTitleId = useId();

  const unitGuardDialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [codModelo, setCodModelo] = useState("");
  const [nome, setNome] = useState("");
  const [unidadeMedida, setUnidadeMedida] = useState<UnidadeMedida>("mm");
  const [codigoProdutoExterno, setCodigoProdutoExterno] = useState("");
  const [descricao, setDescricao] = useState("");
  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [pendingUnitConfirmPayload, setPendingUnitConfirmPayload] =
    useState<ModeloUpdateRequest | null>(null);

  const modeloId = modelo?.id ?? null;

  useEffect(() => {
    if (isEditMode && modelo) {
      setCodModelo(modelo.cod_modelo);
      setNome(modelo.nome ?? "");
      setUnidadeMedida(modelo.unidade_medida);
      setCodigoProdutoExterno(modelo.codigo_produto_externo ?? "");
      setDescricao(modelo.descricao ?? "");
    } else {
      setCodModelo("");
      setNome("");
      setUnidadeMedida("mm");
      setCodigoProdutoExterno("");
      setDescricao("");
    }
    setTouchedFields({});
    setFieldErrors({});
    setApiError(null);
    setSuccessNotice(null);
    setPendingUnitConfirmPayload(null);
  }, [
    isEditMode,
    modeloId,
    modelo?.cod_modelo,
    modelo?.nome,
    modelo?.unidade_medida,
    modelo?.codigo_produto_externo,
    modelo?.descricao,
  ]);

  useEffect(() => {
    setGlbFile(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [isEditMode, modeloId]);

  useEffect(() => {
    const dialog = unitGuardDialogRef.current;
    if (!dialog) return;
    if (pendingUnitConfirmPayload && !dialog.open) {
      dialog.showModal();
    } else if (!pendingUnitConfirmPayload && dialog.open) {
      dialog.close();
    }
  }, [pendingUnitConfirmPayload]);

  const validateCodModeloValue = (val: string): string | null => {
    const trimmed = val.trim();
    if (!trimmed) {
      return "Informe o código do modelo (ex.: MOD-204).";
    }
    if (trimmed.length > 64) {
      return "O código do modelo deve ter no máximo 64 caracteres.";
    }
    if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) {
      return "Use apenas letras, números, ponto (.), traço (-) ou sublinhado (_).";
    }
    return null;
  };

  const applyApiError = (err: unknown) => {
    if (err instanceof ApiError) {
      setApiError(err.message);
      const mapped: Record<string, string> = {};
      for (const detail of err.details) {
        if (detail.field && detail.reason) {
          mapped[detail.field] = detail.reason;
        }
      }
      if (err.error_code === "DUPLICATE_COD_MODELO") {
        mapped.cod_modelo = err.message;
      }
      if (Object.keys(mapped).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
        setTouchedFields((prev) => ({ ...prev, cod_modelo: true }));
      }
      return;
    }
    setApiError(
      err instanceof Error ? err.message : "Erro inesperado ao comunicar com a API.",
    );
  };

  const handleFileSelection = (file: File | null) => {
    setApiError(null);
    setSuccessNotice(null);
    if (!file) {
      setGlbFile(null);
      setFileError(null);
      return;
    }
    const validationError = validateGlbFile(file);
    if (validationError) {
      setGlbFile(null);
      setFileError(validationError);
      return;
    }
    setGlbFile(file);
    setFileError(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    handleFileSelection(dropped);
  };

  const executeUpdateMetadata = async (payload: ModeloUpdateRequest) => {
    if (!modelo) return;
    setApiError(null);
    setSuccessNotice(null);
    try {
      await onUpdateModelo(modelo.id, payload);
      setSuccessNotice("Metadados do modelo atualizados com sucesso.");
      setPendingUnitConfirmPayload(null);
    } catch (err) {
      setPendingUnitConfirmPayload(null);
      applyApiError(err);
    }
  };

  const handleSubmitMetadataOrCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setApiError(null);
    setSuccessNotice(null);

    const codErr = validateCodModeloValue(codModelo);
    setTouchedFields((prev) => ({ ...prev, cod_modelo: true }));
    if (codErr) {
      setFieldErrors((prev) => ({ ...prev, cod_modelo: codErr }));
      const el = document.getElementById(codModeloId);
      el?.focus();
      return;
    }

    if (!isEditMode) {
      const glbErr = validateGlbFile(glbFile);
      if (glbErr || !glbFile) {
        setFileError(glbErr ?? "Selecione um arquivo .glb.");
        return;
      }
      try {
        await onCreateModelo({
          cod_modelo: codModelo.trim(),
          unidade_medida: unidadeMedida,
          nome: nome.trim() || null,
          descricao: descricao.trim() || null,
          codigo_produto_externo: codigoProdutoExterno.trim() || null,
          arquivo_glb: glbFile,
        });
        setCodModelo("");
        setNome("");
        setUnidadeMedida("mm");
        setCodigoProdutoExterno("");
        setDescricao("");
        setGlbFile(null);
        setTouchedFields({});
        setFieldErrors({});
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      } catch (err) {
        applyApiError(err);
      }
      return;
    }

    if (!modelo) return;
    const payload: ModeloUpdateRequest = {
      cod_modelo: codModelo.trim(),
      nome: nome.trim() || null,
      descricao: descricao.trim() || null,
      codigo_produto_externo: codigoProdutoExterno.trim() || null,
      unidade_medida: unidadeMedida,
    };

    if (unidadeMedida !== modelo.unidade_medida) {
      setPendingUnitConfirmPayload(payload);
      return;
    }

    await executeUpdateMetadata(payload);
  };

  const handleReplaceGlbClick = async () => {
    if (!modelo) return;
    setApiError(null);
    setSuccessNotice(null);
    const glbErr = validateGlbFile(glbFile);
    if (glbErr || !glbFile) {
      setFileError(glbErr ?? "Selecione o novo arquivo .glb para conciliar.");
      return;
    }
    try {
      await onReplaceGlb(modelo.id, glbFile);
      setGlbFile(null);
      setFileError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      applyApiError(err);
    }
  };

  const codModeloErrMsg =
    fieldErrors.cod_modelo ??
    (touchedFields.cod_modelo ? validateCodModeloValue(codModelo) : null);
  const showCodError = Boolean(codModeloErrMsg);
  const unitChangedInEdit = isEditMode && modelo && unidadeMedida !== modelo.unidade_medida;

  return (
    <section
      aria-label={isEditMode ? "Edição e Conciliação de Modelo" : "Cadastro de Modelo 3D"}
      className="rounded border border-outline-subtle bg-surface-card p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-2 border-b border-outline-subtle pb-4">
        <div>
          <h2 className="text-2xl font-medium text-ink-primary">
            {isEditMode
              ? `Editar Modelo · ${modelo.cod_modelo}`
              : "Cadastrar Modelo 3D (.glb)"}
          </h2>
          <p className="mt-0.5 text-xs text-ink-subtle">
            {isEditMode
              ? "Atualize os metadados ou substitua o .glb em modo não-destrutivo."
              : "Upload de arquivo glTF 2.0 binário (máx. 100 MB) com varredura automática das peças."}
          </p>
        </div>
        {isEditMode && modelo ? (
          <span className="rounded-xs border border-outline-subtle bg-surface-subtle px-2 py-1 font-mono text-xs tabular-nums text-ink-muted">
            v{modelo.glb_versao} · sha256:{modelo.glb_sha256.slice(0, 8)}
          </span>
        ) : null}
      </div>

      {apiError ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded border border-error-border bg-error-container px-4 py-3 text-sm text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{apiError}</span>
        </div>
      ) : null}

      {successNotice ? (
        <div
          role="status"
          className="mb-4 rounded border border-success-border bg-success-container px-4 py-2.5 text-sm text-success-text"
        >
          {successNotice}
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmitMetadataOrCreate(e);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={codModeloId}
              className="mb-1 block text-xs font-medium tracking-wide text-ink-primary"
            >
              Código do Modelo *
            </label>
            <input
              id={codModeloId}
              name="cod_modelo"
              type="text"
              required
              minLength={1}
              maxLength={64}
              pattern={COD_MODELO_PATTERN}
              value={codModelo}
              onChange={(e) => {
                setCodModelo(e.target.value);
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.cod_modelo;
                  return next;
                });
              }}
              onBlur={() =>
                setTouchedFields((prev) => ({ ...prev, cod_modelo: true }))
              }
              aria-invalid={showCodError ? "true" : "false"}
              aria-describedby={showCodError ? codModeloErrorId : undefined}
              placeholder="MOD-204"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none ${
                showCodError ? "user-invalid-fallback" : ""
              }`}
            />
            {showCodError ? (
              <p
                id={codModeloErrorId}
                className="mt-1 flex items-center gap-1 text-xs text-error-text"
              >
                <span role="img" aria-label="Erro">
                  !
                </span>
                <span>{codModeloErrMsg}</span>
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={nomeId}
              className="mb-1 block text-xs font-medium tracking-wide text-ink-primary"
            >
              Nome do Modelo
            </label>
            <input
              id={nomeId}
              name="nome"
              type="text"
              maxLength={200}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Mesa de Jantar Studio"
              className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-xs font-medium tracking-wide text-ink-primary">
              Unidade de Exibição
            </span>
            <div
              role="group"
              aria-label="Unidade de medida visual"
              className="grid grid-cols-3 gap-1.5 rounded border border-outline-base bg-surface-subtle p-1"
            >
              {UNIT_OPTIONS.map((opt) => {
                const active = unidadeMedida === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUnidadeMedida(opt.value)}
                    className={`rounded-xs px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                      active
                        ? "bg-brand-off-black text-brand-off-white"
                        : "text-ink-muted hover:bg-surface-card hover:text-ink-primary"
                    }`}
                  >
                    <span className="font-mono">{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] text-ink-subtle">
              Armazenamento canônico em <span className="font-mono">mm</span>; alternar altera apenas a conversão visual.
            </p>
          </div>

          <div>
            <label
              htmlFor={codigoExtId}
              className="mb-1 block text-xs font-medium tracking-wide text-ink-primary"
            >
              Código de Produto Externo
            </label>
            <input
              id={codigoExtId}
              name="codigo_produto_externo"
              type="text"
              maxLength={100}
              value={codigoProdutoExterno}
              onChange={(e) => setCodigoProdutoExterno(e.target.value)}
              placeholder="ERP-8841"
              className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
            />
          </div>
        </div>

        {unitChangedInEdit ? (
          <div
            role="note"
            className="flex items-start gap-2 rounded border border-warning-border bg-warning-container px-3 py-2.5 text-xs text-warning-text"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Conversão puramente visual:</strong> as dimensões persistidas permanecem em{" "}
              <span className="font-mono">mm</span>; mudar para{" "}
              <span className="font-mono">{unidadeMedida}</span> aplica apenas fator visual (
              <span className="font-mono">mm ×1</span>,{" "}
              <span className="font-mono">cm ÷10</span>,{" "}
              <span className="font-mono">m ÷1000</span>) sem alterar geometria nem valores salvos.
            </span>
          </div>
        ) : null}

        <div>
          <label
            htmlFor={descricaoId}
            className="mb-1 block text-xs font-medium tracking-wide text-ink-primary"
          >
            Descrição Técnica
          </label>
          <textarea
            id={descricaoId}
            name="descricao"
            rows={2}
            maxLength={2000}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Notas gerais do modelo ou linha..."
            className="w-full rounded border border-outline-base bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-subtle focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none"
          />
        </div>

        {/* .glb file dropzone */}
        <div>
          <label
            htmlFor={glbFileInputId}
            className="mb-1 block text-xs font-medium tracking-wide text-ink-primary"
          >
            {isEditMode
              ? "Novo Arquivo .glb para Conciliação (máx. 100 MB)"
              : "Arquivo .glb * (máx. 100 MB)"}
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-lg border border-dashed p-4 transition-colors ${
              isDragging
                ? "border-outline-strong bg-brand-off-white"
                : fileError
                  ? "border-error-border bg-error-container/40"
                  : "border-outline-base bg-surface"
            }`}
          >
            <div className="flex flex-col items-center justify-center gap-2 text-center sm:flex-row sm:justify-between sm:text-left">
              <div className="flex items-center gap-3">
                <FileUp
                  className="h-6 w-6 shrink-0 text-ink-muted"
                  aria-hidden="true"
                />
                <div className="text-xs">
                  {glbFile ? (
                    <>
                      <p className="font-mono font-medium text-ink-primary">
                        {glbFile.name}
                      </p>
                      <p className="text-ink-subtle tabular-nums">
                        {(glbFile.size / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium text-ink-primary">
                        Arraste um arquivo .glb ou selecione do computador
                      </p>
                      <p className="text-ink-subtle">
                        {isEditMode
                          ? `Atual: ${modelo?.glb_nome_original} (v${modelo?.glb_versao})`
                          : "Formato glTF 2.0 binário (.glb), sem compressão Draco."}
                      </p>
                    </>
                  )}
                </div>
              </div>

              <label
                htmlFor={glbFileInputId}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xs border border-outline-strong bg-surface-card px-3 text-xs font-medium text-brand-off-black transition-colors hover:bg-brand-off-black hover:text-brand-off-white"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Selecionar .glb</span>
              </label>
              <input
                ref={fileInputRef}
                id={glbFileInputId}
                type="file"
                accept=".glb"
                onChange={(e) => {
                  const selected = e.target.files?.[0] ?? null;
                  handleFileSelection(selected);
                }}
                className="sr-only"
              />
            </div>
          </div>
          {fileError ? (
            <p
              role="alert"
              className="mt-1 flex items-center gap-1 text-xs text-error-text"
            >
              <span role="img" aria-label="Erro">
                !
              </span>
              <span>{fileError}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-subtle pt-4">
          {!isEditMode && onCancelCreate ? (
            <button
              type="button"
              onClick={onCancelCreate}
              className="h-11 rounded bg-brand-off-white px-5 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
            >
              Cancelar
            </button>
          ) : null}

          {isEditMode ? (
            <>
              <button
                type="submit"
                disabled={isSubmittingMetadata || isReplacingGlb}
                className="h-11 rounded bg-brand-off-white px-5 text-sm font-medium text-brand-off-black transition-colors hover:bg-brand-linho disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {isSubmittingMetadata ? "Salvando..." : "Salvar Metadados"}
              </button>
              <button
                type="button"
                disabled={isReplacingGlb || isSubmittingMetadata || !glbFile}
                onClick={() => {
                  void handleReplaceGlbClick();
                }}
                className="h-11 rounded bg-brand-off-black px-5 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {isReplacingGlb ? "Substituindo..." : "Substituir GLB"}
              </button>
            </>
          ) : (
            <button
              type="submit"
              disabled={isSubmittingMetadata}
              className="h-11 rounded bg-brand-off-black px-6 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              {isSubmittingMetadata ? "Cadastrando..." : "Cadastrar Modelo"}
            </button>
          )}
        </div>
      </form>

      <dialog
        ref={unitGuardDialogRef}
        aria-labelledby={unitGuardTitleId}
        onClose={() => {
          if (unitGuardDialogRef.current) {
            unitGuardDialogRef.current.returnValue = "";
          }
          setPendingUnitConfirmPayload(null);
        }}
        className="w-full max-w-md rounded border border-outline-subtle bg-surface-card p-6 text-ink-primary shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]"
      >
        <h1 id={unitGuardTitleId} className="text-lg font-medium text-ink-primary">
          Confirmar alteração da unidade visual?
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          As dimensões cadastradas em banco permanecem na unidade canônica{" "}
          <span className="font-mono font-medium text-ink-primary">mm</span>.
          Alterar para{" "}
          <span className="font-mono font-medium text-ink-primary">
            {pendingUnitConfirmPayload?.unidade_medida}
          </span>{" "}
          modifica <strong>apenas a exibição visual convertida</strong> na interface,
          sem recalcular valores salvos nem escalar vértices do arquivo{" "}
          <span className="font-mono">.glb</span>.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setPendingUnitConfirmPayload(null)}
            className="h-10 rounded bg-brand-off-white px-4 text-sm font-medium text-brand-off-black hover:bg-brand-linho"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isSubmittingMetadata}
            onClick={() => {
              if (pendingUnitConfirmPayload) {
                void executeUpdateMetadata(pendingUnitConfirmPayload);
              }
            }}
            className="h-10 rounded bg-brand-off-black px-4 text-sm font-medium text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
          >
            Confirmar Unidade Visual
          </button>
        </div>
      </dialog>
    </section>
  );
}
