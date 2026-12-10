import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Layers,
  Lock,
  Trash2,
  Upload,
} from "lucide-react";
import { ApiError, resolveApiUrl } from "../../api/client";
import type {
  AcabamentoCreateRequest,
  AcabamentoResponse,
  AcabamentoUpdateRequest,
  BrilhoLaca,
  CategoriaAcabamento,
  ParametrosVisuais,
  TexturaPintura,
} from "../../api/types";
import { CATEGORY_LABELS } from "./FinishCatalogTable";

const HEX_PATTERN = "^#[0-9A-Fa-f]{6}$";
const CODIGO_PATTERN = "^[A-Za-z0-9._-]+$";

export interface FinishEditorPanelProps {
  finish: AcabamentoResponse | null;
  isSaving?: boolean;
  isDeleting?: boolean;
  isUploadingUsdz?: boolean;
  isDeletingUsdz?: boolean;
  externalError?: string | null;
  onCreate: (payload: AcabamentoCreateRequest) => Promise<AcabamentoResponse>;
  onUpdate: (
    acabamentoId: string,
    payload: AcabamentoUpdateRequest,
  ) => Promise<AcabamentoResponse>;
  onUploadUsdz?: (
    acabamentoId: string,
    file: File,
    atualizarCorHex: boolean,
  ) => Promise<AcabamentoResponse>;
  onDeleteUsdz?: (acabamentoId: string) => Promise<AcabamentoResponse>;
  onRequestDelete: (finish: AcabamentoResponse) => void;
  onResetToCreate: () => void;
  onApplyFinishBatch?: (finish: AcabamentoResponse) => void;
}

const MAP_CHANNEL_LABELS: Record<string, string> = {
  map: "Albedo",
  normalMap: "Normal",
  roughnessMap: "Roughness",
  metalnessMap: "Metalness",
  aoMap: "AO",
  clearcoatMap: "Clearcoat",
  clearcoatRoughnessMap: "Coat Rough.",
  emissiveMap: "Emissive",
  alphaMap: "Alpha",
};

export function FinishEditorPanel({
  finish,
  isSaving = false,
  isDeleting = false,
  isUploadingUsdz = false,
  isDeletingUsdz = false,
  externalError = null,
  onCreate,
  onUpdate,
  onUploadUsdz,
  onDeleteUsdz,
  onRequestDelete,
  onResetToCreate,
  onApplyFinishBatch,
}: FinishEditorPanelProps) {
  const isEditMode = finish !== null;
  const usdzInputRef = useRef<HTMLInputElement | null>(null);

  const categoriaId = useId();
  const codigoId = useId();
  const codigoErrorId = useId();
  const descricaoId = useId();
  const descricaoErrorId = useId();
  const corHexId = useId();
  const corHexErrorId = useId();
  const codigoLaminaId = useId();
  const corCodigoId = useId();
  const brilhoId = useId();
  const texturaId = useId();
  const codigoTecidoId = useId();
  const roughnessId = useId();
  const metalnessId = useId();
  const grainContrastId = useId();
  const rotacaoPadraoId = useId();
  const rotacaoPadraoHelpId = useId();
  const rotacaoPadraoErrorId = useId();
  const usdzFileId = useId();
  const usdzAutoColorId = useId();

  const [categoria, setCategoria] = useState<CategoriaAcabamento>("madeira");
  const [codigoAcabamento, setCodigoAcabamento] = useState("");
  const [descricao, setDescricao] = useState("");
  const [corHex, setCorHex] = useState("#9CA3AF");
  const [codigoLamina, setCodigoLamina] = useState("");
  const [corCodigo, setCorCodigo] = useState("");
  const [brilho, setBrilho] = useState<BrilhoLaca>("acetinado");
  const [textura, setTextura] = useState<TexturaPintura>("lisa");
  const [codigoTecido, setCodigoTecido] = useState("");
  const [roughness, setRoughness] = useState("");
  const [metalness, setMetalness] = useState("");
  const [grainContrast, setGrainContrast] = useState("");
  const [rotacaoPadraoGraus, setRotacaoPadraoGraus] = useState("0");
  const [usdzFile, setUsdzFile] = useState<File | null>(null);
  const [atualizarCorHexFromUsdz, setAtualizarCorHexFromUsdz] = useState(true);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (finish) {
      setCategoria(finish.categoria);
      setCodigoAcabamento(finish.codigo_acabamento);
      setDescricao(finish.descricao);
      setCorHex(finish.cor_hex);
      setCodigoLamina(finish.codigo_lamina ?? "");
      setCorCodigo(finish.cor_codigo ?? "");
      setBrilho(finish.brilho ?? "acetinado");
      setTextura(finish.textura ?? "lisa");
      setCodigoTecido(finish.codigo_tecido ?? "");
      setRoughness(
        finish.parametros_visuais?.roughness !== undefined
          ? String(finish.parametros_visuais.roughness)
          : "",
      );
      setMetalness(
        finish.parametros_visuais?.metalness !== undefined
          ? String(finish.parametros_visuais.metalness)
          : "",
      );
      setGrainContrast(
        finish.parametros_visuais?.grain_contrast !== undefined
          ? String(finish.parametros_visuais.grain_contrast)
          : "",
      );
      setRotacaoPadraoGraus(
        finish.rotacao_padrao_graus !== undefined
          ? String(finish.rotacao_padrao_graus)
          : "0",
      );
    } else {
      setCategoria("madeira");
      setCodigoAcabamento("");
      setDescricao("");
      setCorHex("#8C6239");
      setCodigoLamina("");
      setCorCodigo("");
      setBrilho("acetinado");
      setTextura("lisa");
      setCodigoTecido("");
      setRoughness("");
      setMetalness("");
      setGrainContrast("");
      setRotacaoPadraoGraus("0");
    }
    setTouched({});
    setFieldErrors({});
    setApiError(null);
    setSuccessMsg(null);
    setUsdzFile(null);
    if (usdzInputRef.current) {
      usdzInputRef.current.value = "";
    }
  }, [finish]);

  const buildParametrosVisuais = (): ParametrosVisuais | null => {
    const out: ParametrosVisuais = {};
    if (roughness.trim() !== "" && Number.isFinite(Number(roughness))) {
      out.roughness = Number(roughness);
    }
    if (metalness.trim() !== "" && Number.isFinite(Number(metalness))) {
      out.metalness = Number(metalness);
    }
    if (grainContrast.trim() !== "" && Number.isFinite(Number(grainContrast))) {
      out.grain_contrast = Number(grainContrast);
    }
    return Object.keys(out).length > 0 ? out : null;
  };

  const validateFields = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    const codTrim = codigoAcabamento.trim();
    if (!codTrim) {
      errors.codigo_acabamento = "Informe o código do acabamento.";
    } else if (!/^[A-Za-z0-9._-]+$/.test(codTrim)) {
      errors.codigo_acabamento =
        "Use apenas letras, números, ponto (.), traço (-) ou sublinhado (_).";
    }

    if (!descricao.trim()) {
      errors.descricao = "Informe a descrição do acabamento.";
    }

    if (!/^#[0-9A-Fa-f]{6}$/.test(corHex.trim())) {
      errors.cor_hex = "Informe uma cor hexadecimal válida no formato #RRGGBB.";
    }

    if (categoria === "madeira" && !codigoLamina.trim()) {
      errors.codigo_lamina = "Informe o código da lâmina de madeira.";
    }
    if (
      (categoria === "laca" || categoria === "pintura_eletrostatica") &&
      !corCodigo.trim()
    ) {
      errors.cor_codigo = "Informe o código da cor.";
    }
    if (categoria === "tecido" && !codigoTecido.trim()) {
      errors.codigo_tecido = "Informe o código do tecido.";
    }

    const rotTrim = rotacaoPadraoGraus.trim();
    if (rotTrim !== "") {
      const parsedRot = Number(rotTrim);
      if (!Number.isFinite(parsedRot) || parsedRot < -180 || parsedRot > 180) {
        errors.rotacao_padrao_graus =
          "Informe um ângulo válido entre -180° e 180°.";
      }
    }

    return errors;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setApiError(null);
    setSuccessMsg(null);

    const validationErrors = validateFields();
    setTouched({
      codigo_acabamento: true,
      descricao: true,
      cor_hex: true,
      codigo_lamina: true,
      cor_codigo: true,
      codigo_tecido: true,
      rotacao_padrao_graus: true,
    });
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }

    const rotTrim = rotacaoPadraoGraus.trim();
    const rotacaoPadraoValue = rotTrim === "" ? 0 : Number(rotTrim);

    const base = {
      codigo_acabamento: codigoAcabamento.trim(),
      descricao: descricao.trim(),
      cor_hex: corHex.trim().toUpperCase(),
      parametros_visuais: buildParametrosVisuais(),
      rotacao_padrao_graus: rotacaoPadraoValue,
    };

    try {
      if (!isEditMode) {
        let createPayload: AcabamentoCreateRequest;
        switch (categoria) {
          case "madeira":
            createPayload = {
              ...base,
              categoria: "madeira",
              codigo_lamina: codigoLamina.trim(),
            };
            break;
          case "laca":
            createPayload = {
              ...base,
              categoria: "laca",
              cor_codigo: corCodigo.trim(),
              brilho,
            };
            break;
          case "pintura_eletrostatica":
            createPayload = {
              ...base,
              categoria: "pintura_eletrostatica",
              cor_codigo: corCodigo.trim(),
              textura,
            };
            break;
          case "tecido":
            createPayload = {
              ...base,
              categoria: "tecido",
              codigo_tecido: codigoTecido.trim(),
            };
            break;
        }
        const created = await onCreate(createPayload);
        if (usdzFile && onUploadUsdz) {
          await onUploadUsdz(created.id, usdzFile, atualizarCorHexFromUsdz);
          setSuccessMsg("Acabamento e material .usdz cadastrados no catálogo.");
        } else {
          setSuccessMsg("Acabamento cadastrado no catálogo.");
        }
        setCodigoAcabamento("");
        setDescricao("");
        setCodigoLamina("");
        setCorCodigo("");
        setCodigoTecido("");
        setRotacaoPadraoGraus("0");
        setUsdzFile(null);
        if (usdzInputRef.current) {
          usdzInputRef.current.value = "";
        }
        setTouched({});
        setFieldErrors({});
      } else if (finish) {
        const updatePayload: AcabamentoUpdateRequest = {
          ...base,
          ...(finish.categoria === "madeira"
            ? { codigo_lamina: codigoLamina.trim() }
            : {}),
          ...(finish.categoria === "laca"
            ? { cor_codigo: corCodigo.trim(), brilho }
            : {}),
          ...(finish.categoria === "pintura_eletrostatica"
            ? { cor_codigo: corCodigo.trim(), textura }
            : {}),
          ...(finish.categoria === "tecido"
            ? { codigo_tecido: codigoTecido.trim() }
            : {}),
        };
        await onUpdate(finish.id, updatePayload);
        if (usdzFile && onUploadUsdz) {
          await onUploadUsdz(finish.id, usdzFile, atualizarCorHexFromUsdz);
          setUsdzFile(null);
          if (usdzInputRef.current) {
            usdzInputRef.current.value = "";
          }
          setSuccessMsg("Acabamento e material .usdz atualizados com sucesso.");
        } else {
          setSuccessMsg("Acabamento atualizado com sucesso.");
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setApiError(err.message);
        const nextFieldErrors: Record<string, string> = {};
        for (const d of err.details) {
          if (d.field && d.reason) {
            nextFieldErrors[d.field] = d.reason;
          }
        }
        if (err.error_code === "DUPLICATE_CODIGO_ACABAMENTO") {
          nextFieldErrors.codigo_acabamento = err.message;
        }
        if (Object.keys(nextFieldErrors).length > 0) {
          setFieldErrors((prev) => ({ ...prev, ...nextFieldErrors }));
        }
      } else {
        setApiError(
          err instanceof Error
            ? err.message
            : "Erro inesperado ao salvar acabamento.",
        );
      }
    }
  };

  const shownError = externalError ?? apiError;
  const isInUse = Boolean(finish && finish.pecas_vinculadas_count > 0);
  const currentErrors = validateFields();
  const codigoErr =
    fieldErrors.codigo_acabamento ??
    (touched.codigo_acabamento ? currentErrors.codigo_acabamento : undefined);
  const descricaoErr =
    fieldErrors.descricao ??
    (touched.descricao ? currentErrors.descricao : undefined);
  const corHexErr =
    fieldErrors.cor_hex ?? (touched.cor_hex ? currentErrors.cor_hex : undefined);
  const rotacaoPadraoErr =
    fieldErrors.rotacao_padrao_graus ??
    (touched.rotacao_padrao_graus
      ? currentErrors.rotacao_padrao_graus
      : undefined);
  const parsedPreviewRot = Number(rotacaoPadraoGraus.trim());
  const previewRotDeg =
    Number.isFinite(parsedPreviewRot) &&
    parsedPreviewRot >= -180 &&
    parsedPreviewRot <= 180
      ? parsedPreviewRot
      : 0;

  return (
    <aside
      aria-label="Editor de Superfície e Acabamento"
      className="rounded border border-outline-subtle bg-surface-card p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-outline-subtle pb-4">
        <div>
          <h2 className="text-2xl font-medium text-ink-primary">
            {isEditMode ? "Editar Acabamento" : "Novo Acabamento"}
          </h2>
          <p className="text-xs text-ink-subtle">
            {isEditMode
              ? `Editando ${finish.codigo_acabamento} (${CATEGORY_LABELS[finish.categoria]})`
              : "Preencha os atributos padronizados por categoria."}
          </p>
        </div>
        {isEditMode ? (
          <button
            type="button"
            onClick={onResetToCreate}
            className="rounded-xs border border-outline-base px-2.5 py-1 text-xs font-medium text-ink-primary hover:bg-brand-off-white"
          >
            + Novo
          </button>
        ) : null}
      </div>

      {shownError ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded border border-error-border bg-error-container px-3 py-2.5 text-xs text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{shownError}</span>
        </div>
      ) : null}

      {successMsg ? (
        <div
          role="status"
          className="mb-4 rounded border border-success-border bg-success-container px-3 py-2.5 text-xs text-success-text"
        >
          {successMsg}
        </div>
      ) : null}

      {isInUse && finish ? (
        <div
          role="note"
          className="mb-4 flex items-start gap-2 rounded border border-warning-border bg-warning-container px-3 py-2.5 text-xs text-warning-text"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Material vinculado a{" "}
            <strong className="font-mono tabular-nums">
              {finish.pecas_vinculadas_count}
            </strong>{" "}
            {finish.pecas_vinculadas_count === 1 ? "peça" : "peças"} em modelos ativos.
            Exclusão bloqueada.
          </span>
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        className="space-y-4"
      >
        <div>
          <label
            htmlFor={categoriaId}
            className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink-primary"
          >
            <span>Categoria *</span>
            {isEditMode ? (
              <Lock
                className="h-3.5 w-3.5 text-ink-subtle"
                aria-hidden="true"
              />
            ) : null}
          </label>
          <select
            id={categoriaId}
            name="categoria"
            value={categoria}
            disabled={isEditMode}
            onChange={(e) =>
              setCategoria(e.target.value as CategoriaAcabamento)
            }
            className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
          >
            <option value="madeira">Madeira</option>
            <option value="laca">Laca</option>
            <option value="pintura_eletrostatica">Pintura Eletrostática</option>
            <option value="tecido">Tecido</option>
          </select>
          {isEditMode ? (
            <p className="mt-1 text-[11px] text-ink-subtle">
              A categoria é imutável após o cadastro para preservar a integridade dos vínculos.
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={codigoId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Código do Acabamento *
            </label>
            <input
              id={codigoId}
              name="codigo_acabamento"
              type="text"
              required
              minLength={1}
              maxLength={64}
              pattern={CODIGO_PATTERN}
              value={codigoAcabamento}
              onChange={(e) => {
                setCodigoAcabamento(e.target.value);
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.codigo_acabamento;
                  return next;
                });
              }}
              onBlur={() =>
                setTouched((prev) => ({ ...prev, codigo_acabamento: true }))
              }
              aria-invalid={codigoErr ? "true" : "false"}
              aria-describedby={codigoErr ? codigoErrorId : undefined}
              placeholder="MAD-CARV-01"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                codigoErr ? "user-invalid-fallback" : ""
              }`}
            />
            {codigoErr ? (
              <p id={codigoErrorId} className="mt-1 text-xs text-error-text">
                {codigoErr}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={corHexId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Cor Hexadecimal *
            </label>
            <div className="flex items-center gap-2">
              <span
                className="h-8 w-8 shrink-0 rounded-full border border-outline-base"
                style={{
                  backgroundColor: /^#[0-9A-Fa-f]{6}$/.test(corHex)
                    ? corHex
                    : "#9CA3AF",
                }}
                aria-hidden="true"
              />
              <input
                type="color"
                aria-label="Seletor visual de cor"
                value={/^#[0-9A-Fa-f]{6}$/.test(corHex) ? corHex : "#9CA3AF"}
                onChange={(e) => setCorHex(e.target.value.toUpperCase())}
                className="h-10 w-10 cursor-pointer rounded border border-outline-base bg-surface-card p-1"
              />
              <input
                id={corHexId}
                name="cor_hex"
                type="text"
                required
                pattern={HEX_PATTERN}
                value={corHex}
                onChange={(e) => setCorHex(e.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, cor_hex: true }))
                }
                aria-invalid={corHexErr ? "true" : "false"}
                aria-describedby={corHexErr ? corHexErrorId : undefined}
                placeholder="#8C6239"
                className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                  corHexErr ? "user-invalid-fallback" : ""
                }`}
              />
            </div>
            {corHexErr ? (
              <p id={corHexErrorId} className="mt-1 text-xs text-error-text">
                {corHexErr}
              </p>
            ) : null}
          </div>
        </div>

        <div>
          <label
            htmlFor={descricaoId}
            className="mb-1 block text-xs font-medium text-ink-primary"
          >
            Descrição *
          </label>
          <input
            id={descricaoId}
            name="descricao"
            type="text"
            required
            minLength={1}
            maxLength={255}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            onBlur={() => setTouched((prev) => ({ ...prev, descricao: true }))}
            aria-invalid={descricaoErr ? "true" : "false"}
            aria-describedby={descricaoErr ? descricaoErrorId : undefined}
            placeholder="Carvalho Natural Fosco"
            className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
              descricaoErr ? "user-invalid-fallback" : ""
            }`}
          />
          {descricaoErr ? (
            <p id={descricaoErrorId} className="mt-1 text-xs text-error-text">
              {descricaoErr}
            </p>
          ) : null}
        </div>

        {/* Discriminated category fields (FR-007) */}
        {categoria === "madeira" ? (
          <div>
            <label
              htmlFor={codigoLaminaId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Código da Lâmina *
            </label>
            <input
              id={codigoLaminaId}
              name="codigo_lamina"
              type="text"
              required
              minLength={1}
              maxLength={64}
              value={codigoLamina}
              onChange={(e) => setCodigoLamina(e.target.value)}
              onBlur={() =>
                setTouched((prev) => ({ ...prev, codigo_lamina: true }))
              }
              aria-invalid={
                touched.codigo_lamina && !codigoLamina.trim() ? "true" : "false"
              }
              placeholder="LAM-CARV-NAT"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                touched.codigo_lamina && !codigoLamina.trim()
                  ? "user-invalid-fallback"
                  : ""
              }`}
            />
            {touched.codigo_lamina && !codigoLamina.trim() ? (
              <p className="mt-1 text-xs text-error-text">
                Informe o código da lâmina de madeira.
              </p>
            ) : null}
          </div>
        ) : null}

        {categoria === "laca" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={corCodigoId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Código da Cor *
              </label>
              <input
                id={corCodigoId}
                name="cor_codigo"
                type="text"
                required
                minLength={1}
                maxLength={64}
                value={corCodigo}
                onChange={(e) => setCorCodigo(e.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, cor_codigo: true }))
                }
                aria-invalid={
                  touched.cor_codigo && !corCodigo.trim() ? "true" : "false"
                }
                placeholder="LACA-FENDI-04"
                className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                  touched.cor_codigo && !corCodigo.trim()
                    ? "user-invalid-fallback"
                    : ""
                }`}
              />
            </div>
            <div>
              <label
                htmlFor={brilhoId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Brilho *
              </label>
              <select
                id={brilhoId}
                name="brilho"
                value={brilho}
                onChange={(e) => setBrilho(e.target.value as BrilhoLaca)}
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none"
              >
                <option value="fosco">Fosco</option>
                <option value="acetinado">Acetinado</option>
                <option value="brilho">Brilho</option>
              </select>
            </div>
          </div>
        ) : null}

        {categoria === "pintura_eletrostatica" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={corCodigoId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Código da Cor *
              </label>
              <input
                id={corCodigoId}
                name="cor_codigo"
                type="text"
                required
                minLength={1}
                maxLength={64}
                value={corCodigo}
                onChange={(e) => setCorCodigo(e.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, cor_codigo: true }))
                }
                aria-invalid={
                  touched.cor_codigo && !corCodigo.trim() ? "true" : "false"
                }
                placeholder="RAL-9005"
                className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                  touched.cor_codigo && !corCodigo.trim()
                    ? "user-invalid-fallback"
                    : ""
                }`}
              />
            </div>
            <div>
              <label
                htmlFor={texturaId}
                className="mb-1 block text-xs font-medium text-ink-primary"
              >
                Textura *
              </label>
              <select
                id={texturaId}
                name="textura"
                value={textura}
                onChange={(e) => setTextura(e.target.value as TexturaPintura)}
                className="h-10 w-full rounded border border-outline-base bg-surface-card px-3 text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none"
              >
                <option value="lisa">Lisa</option>
                <option value="microtexturizada">Microtexturizada</option>
              </select>
            </div>
          </div>
        ) : null}

        {categoria === "tecido" ? (
          <div>
            <label
              htmlFor={codigoTecidoId}
              className="mb-1 block text-xs font-medium text-ink-primary"
            >
              Código do Tecido *
            </label>
            <input
              id={codigoTecidoId}
              name="codigo_tecido"
              type="text"
              required
              minLength={1}
              maxLength={64}
              value={codigoTecido}
              onChange={(e) => setCodigoTecido(e.target.value)}
              onBlur={() =>
                setTouched((prev) => ({ ...prev, codigo_tecido: true }))
              }
              aria-invalid={
                touched.codigo_tecido && !codigoTecido.trim() ? "true" : "false"
              }
              placeholder="LINHO-CRU-210"
              className={`h-10 w-full rounded border border-outline-base bg-surface-card px-3 font-mono text-sm text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                touched.codigo_tecido && !codigoTecido.trim()
                  ? "user-invalid-fallback"
                  : ""
              }`}
            />
          </div>
        ) : null}

        {/* Optional PBR visual parameters */}
        <fieldset className="rounded border border-outline-subtle bg-surface p-3">
          <legend className="px-1 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Parâmetros Visuais PBR (Opcional)
          </legend>
          <div className="mt-1 grid grid-cols-3 gap-2">
            <div>
              <label
                htmlFor={roughnessId}
                className="mb-1 block text-[11px] text-ink-muted"
              >
                Roughness (0..1)
              </label>
              <input
                id={roughnessId}
                type="number"
                min={0}
                max={1}
                step="0.05"
                value={roughness}
                onChange={(e) => setRoughness(e.target.value)}
                placeholder="0.72"
                className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary"
              />
            </div>
            <div>
              <label
                htmlFor={metalnessId}
                className="mb-1 block text-[11px] text-ink-muted"
              >
                Metalness (0..1)
              </label>
              <input
                id={metalnessId}
                type="number"
                min={0}
                max={1}
                step="0.05"
                value={metalness}
                onChange={(e) => setMetalness(e.target.value)}
                placeholder="0.05"
                className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary"
              />
            </div>
            <div>
              <label
                htmlFor={grainContrastId}
                className="mb-1 block text-[11px] text-ink-muted"
              >
                Contraste Veio (0..1)
              </label>
              <input
                id={grainContrastId}
                type="number"
                min={0}
                max={1}
                step="0.05"
                value={grainContrast}
                onChange={(e) => setGrainContrast(e.target.value)}
                placeholder="0.35"
                className="h-9 w-full rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary"
              />
            </div>
          </div>

          <div className="mt-3 border-t border-outline-subtle pt-3">
            <label
              htmlFor={rotacaoPadraoId}
              className="mb-1 block text-[11px] font-medium text-ink-primary"
            >
              Rotação Padrão (°)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                id={rotacaoPadraoId}
                name="rotacao_padrao_graus"
                type="number"
                min={-180}
                max={180}
                step="1"
                value={rotacaoPadraoGraus}
                onChange={(e) => {
                  setRotacaoPadraoGraus(e.target.value);
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.rotacao_padrao_graus;
                    return next;
                  });
                }}
                onBlur={() =>
                  setTouched((prev) => ({
                    ...prev,
                    rotacao_padrao_graus: true,
                  }))
                }
                aria-invalid={rotacaoPadraoErr ? "true" : "false"}
                aria-describedby={
                  rotacaoPadraoErr
                    ? `${rotacaoPadraoHelpId} ${rotacaoPadraoErrorId}`
                    : rotacaoPadraoHelpId
                }
                placeholder="0"
                className={`h-9 w-24 rounded border border-outline-base bg-surface-card px-2 font-mono text-xs text-ink-primary focus:border-[1.5px] focus:border-outline-strong focus:outline-none ${
                  rotacaoPadraoErr ? "user-invalid-fallback" : ""
                }`}
              />
              {[-90, 0, 90, 180].map((preset) => {
                const isActive = previewRotDeg === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setRotacaoPadraoGraus(String(preset));
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.rotacao_padrao_graus;
                        return next;
                      });
                    }}
                    className={`h-9 flex-1 rounded-xs border px-2 font-mono text-[11px] transition-colors ${
                      isActive
                        ? "border-brand-off-black bg-brand-off-black text-brand-off-white"
                        : "border-outline-subtle bg-surface-card text-ink-muted hover:border-outline-strong hover:text-ink-primary"
                    }`}
                  >
                    {preset}°
                  </button>
                );
              })}
            </div>
            <p
              id={rotacaoPadraoHelpId}
              className="mt-1 text-[11px] text-ink-subtle"
            >
              Compensa a orientação nativa da textura do material (-180° a 180°); soma-se ao ajuste individual de cada peça.
            </p>
            {rotacaoPadraoErr ? (
              <p
                id={rotacaoPadraoErrorId}
                className="mt-1 text-xs text-error-text"
              >
                {rotacaoPadraoErr}
              </p>
            ) : null}
          </div>
        </fieldset>

        {/* USDZ Material Package Upload & Preview */}
        <fieldset className="rounded border border-outline-subtle bg-surface p-3 space-y-2.5">
          <legend className="px-1 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Material PBR (.usdz) — Opcional
          </legend>

          {isEditMode && finish?.possui_material_usdz ? (
            <div className="rounded border border-outline-subtle bg-surface-card p-2.5 space-y-2">
              <div className="flex items-start gap-2.5">
                {finish.material_preview_url ? (
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded border border-outline-base">
                    <img
                      src={resolveApiUrl(finish.material_preview_url)}
                      alt={`Prévia de ${finish.codigo_acabamento}`}
                      style={{ transform: `rotate(${previewRotDeg}deg)` }}
                      className="h-full w-full object-cover transition-transform duration-200"
                    />
                  </span>
                ) : (
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-outline-base bg-surface-subtle"
                    aria-hidden="true"
                  >
                    <Box className="h-5 w-5 text-ink-muted" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="truncate font-mono text-xs font-medium text-ink-primary">
                      {finish.material_usdz_nome_original ?? "material.usdz"}
                    </span>
                    <span className="rounded-xs border border-outline-subtle bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                      v{finish.material_usdz_versao ?? 1} ·{" "}
                      {finish.material_pbr?.shader_type ?? "USDZ"}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {Object.keys(finish.material_pbr?.maps ?? {}).map(
                      (channel) => (
                        <span
                          key={channel}
                          className="rounded-xs border border-outline-subtle bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted"
                        >
                          {MAP_CHANNEL_LABELS[channel] ?? channel}
                        </span>
                      ),
                    )}
                    {Object.keys(finish.material_pbr?.maps ?? {}).length ===
                    0 ? (
                      <span className="text-[11px] text-ink-subtle">
                        Parâmetros PBR escalares (sem mapas de imagem)
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {finish.material_pbr?.warnings &&
              finish.material_pbr.warnings.length > 0 ? (
                <div className="rounded border border-warning-border bg-warning-container px-2.5 py-1.5 text-[11px] text-warning-text">
                  {finish.material_pbr.warnings.join(" ")}
                </div>
              ) : null}

              {onDeleteUsdz ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isDeletingUsdz || isUploadingUsdz}
                    onClick={() => {
                      setApiError(null);
                      setSuccessMsg(null);
                      void onDeleteUsdz(finish.id)
                        .then(() =>
                          setSuccessMsg("Material .usdz removido do acabamento."),
                        )
                        .catch((err) =>
                          setApiError(
                            err instanceof Error
                              ? err.message
                              : "Erro ao remover arquivo .usdz.",
                          ),
                        );
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-xs border border-error-border bg-error-container px-2.5 text-[11px] font-medium text-error-text hover:bg-error-text hover:text-white disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {isDeletingUsdz ? "Removendo..." : "Remover .usdz"}
                    </span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <label
              htmlFor={usdzFileId}
              className="mb-1 block text-[11px] font-medium text-ink-primary"
            >
              {isEditMode && finish?.possui_material_usdz
                ? "Substituir arquivo .usdz"
                : "Anexar arquivo .usdz"}
            </label>
            <input
              ref={usdzInputRef}
              id={usdzFileId}
              type="file"
              accept=".usdz"
              onChange={(e) => {
                const picked = e.target.files?.[0] ?? null;
                setUsdzFile(picked);
              }}
              className="block w-full text-xs text-ink-primary file:mr-3 file:rounded-xs file:border file:border-outline-base file:bg-surface-card file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink-primary hover:file:bg-brand-off-white"
            />
            {usdzFile ? (
              <p className="mt-1 font-mono text-[11px] text-ink-muted">
                Selecionado: {usdzFile.name} (
                {(usdzFile.size / 1024).toFixed(1)} KB)
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={usdzAutoColorId}
              className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-ink-primary"
            >
              <input
                id={usdzAutoColorId}
                type="checkbox"
                checked={atualizarCorHexFromUsdz}
                onChange={(e) => setAtualizarCorHexFromUsdz(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand-off-black"
              />
              <span>Extrair cor base (#hex) do USDZ</span>
            </label>

            {isEditMode && finish && usdzFile && onUploadUsdz ? (
              <button
                type="button"
                disabled={isUploadingUsdz}
                onClick={() => {
                  setApiError(null);
                  setSuccessMsg(null);
                  void onUploadUsdz(
                    finish.id,
                    usdzFile,
                    atualizarCorHexFromUsdz,
                  )
                    .then(() => {
                      setUsdzFile(null);
                      if (usdzInputRef.current) {
                        usdzInputRef.current.value = "";
                      }
                      setSuccessMsg("Pacote .usdz enviado e processado.");
                    })
                    .catch((err) =>
                      setApiError(
                        err instanceof Error
                          ? err.message
                          : "Erro ao processar arquivo .usdz.",
                      ),
                    );
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-xs border border-outline-strong bg-surface-card px-3 text-[11px] font-medium text-brand-off-black hover:bg-brand-off-black hover:text-brand-off-white disabled:opacity-50"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>
                  {isUploadingUsdz ? "Processando..." : "Enviar .usdz agora"}
                </span>
              </button>
            ) : null}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-subtle pt-4">
          {isEditMode && finish ? (
            <button
              type="button"
              disabled={isInUse || isDeleting}
              onClick={() => onRequestDelete(finish)}
              className="inline-flex h-10 items-center gap-1.5 rounded border border-error-border bg-error-container px-4 text-xs font-medium text-error-text transition-colors hover:bg-error-text hover:text-white disabled:cursor-not-allowed disabled:border-outline-subtle disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isDeleting ? "Excluindo..." : "Excluir Acabamento"}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {isEditMode && finish && onApplyFinishBatch ? (
              <button
                type="button"
                onClick={() => onApplyFinishBatch(finish)}
                className="inline-flex h-11 items-center gap-1.5 rounded border border-outline-strong bg-surface-card px-4 text-xs font-medium text-brand-off-black transition-colors hover:bg-brand-off-white"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Aplicar em Lote</span>
              </button>
            ) : null}

            <button
              type="submit"
              disabled={isSaving || isUploadingUsdz}
              className="h-11 rounded bg-brand-off-black px-6 text-sm font-medium text-brand-off-white transition-colors duration-[400ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
            >
              {isSaving || isUploadingUsdz
                ? "Salvando..."
                : isEditMode
                  ? "Salvar Alterações"
                  : "Cadastrar Acabamento"}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}
