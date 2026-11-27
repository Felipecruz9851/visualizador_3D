import { useState } from "react";
import { Check, Copy, ExternalLink, Eye, EyeOff, Focus } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  BrilhoLaca,
  CategoriaAcabamento,
  PecaResponse,
  SentidoTrama,
  SentidoVeio,
  StatusConciliacao,
  TexturaPintura,
} from "../../api/types";
import { isPecaVisivelNaCena, useViewerStore } from "../../store/useViewerStore";
import { formatDimension } from "../../three/boundsCalculator";
import { FALLBACK_GRAY_HEX } from "../../three/materialResolver";

export interface PartInspectorPanelProps {
  modeloId: string | null;
  selectedPeca: PecaResponse | null;
  subconjuntoMemberCount?: number;
}

const STATUS_META: Record<
  StatusConciliacao,
  { label: string; className: string }
> = {
  ativa: {
    label: "Ativa",
    className: "bg-success-container text-success-text border-success-border",
  },
  pendente_revisao: {
    label: "Pendente Revisão",
    className: "bg-warning-container text-warning-text border-warning-border",
  },
  ausente_no_3d: {
    label: "Ausente no 3D",
    className: "bg-error-container text-error-text border-error-border",
  },
  ignorada: {
    label: "Ignorada",
    className: "bg-surface-subtle text-ink-muted border-outline-subtle",
  },
};

const CATEGORIA_LABELS: Record<CategoriaAcabamento, string> = {
  madeira: "Madeira",
  laca: "Laca",
  pintura_eletrostatica: "Pintura Eletrostática",
  tecido: "Tecido",
};

const SENTIDO_VEIO_LABELS: Record<SentidoVeio, string> = {
  comprimento: "Comprimento",
  largura: "Largura",
  nao_aplica: "Não aplica",
};

const SENTIDO_TRAMA_LABELS: Record<SentidoTrama, string> = {
  padrao: "Padrão",
  rotacionado_90: "Rotacionado 90°",
};

const BRILHO_LABELS: Record<BrilhoLaca, string> = {
  fosco: "Fosco",
  acetinado: "Acetinado",
  brilho: "Brilho",
};

const TEXTURA_LABELS: Record<TexturaPintura, string> = {
  lisa: "Lisa",
  microtexturizada: "Microtexturizada",
};

export function PartInspectorPanel({
  modeloId,
  selectedPeca,
  subconjuntoMemberCount,
}: PartInspectorPanelProps) {
  const [copiedNode, setCopiedNode] = useState(false);

  const displayUnit = useViewerStore((s) => s.displayUnit);
  const hiddenPecaIds = useViewerStore((s) => s.hiddenPecaIds);
  const isolatedPecaId = useViewerStore((s) => s.isolatedPecaId);
  const showIgnored = useViewerStore((s) => s.showIgnored);

  const toggleHidePeca = useViewerStore((s) => s.toggleHidePeca);
  const showPeca = useViewerStore((s) => s.showPeca);
  const isolatePeca = useViewerStore((s) => s.isolatePeca);

  if (!selectedPeca) {
    return (
      <aside
        aria-label="Painel de Inspeção da Peça"
        className="bg-surface-card border-l border-outline-subtle p-6 flex flex-col justify-center items-center text-center min-h-[240px] lg:min-h-0 h-full overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
      >
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
          Inspeção da Peça
        </p>
        <h2 className="mt-2 font-serif text-2xl text-ink-primary">
          Nenhuma peça selecionada
        </h2>
        <p className="mt-2 text-xs text-ink-subtle max-w-[240px] leading-relaxed">
          Clique diretamente sobre uma peça na cena 3D ou selecione um item na
          lista lateral para consultar medidas e acabamentos.
        </p>
      </aside>
    );
  }

  const isLogical = selectedPeca.node_name_3d === null;
  const statusMeta = STATUS_META[selectedPeca.status_conciliacao];
  const isVisible = isPecaVisivelNaCena(selectedPeca, {
    showIgnored,
    isolatedPecaId,
    hiddenPecaIds,
  });
  const isIsolated = isolatedPecaId === selectedPeca.id;

  const handleCopyNodeName = async () => {
    if (!selectedPeca.node_name_3d) {
      return;
    }
    try {
      await navigator.clipboard?.writeText(selectedPeca.node_name_3d);
      setCopiedNode(true);
      setTimeout(() => setCopiedNode(false), 1500);
    } catch {
      // Clipboard API unavailable in non-secure contexts
    }
  };

  const editLink = modeloId
    ? `/modelos?modeloId=${encodeURIComponent(modeloId)}&pecaId=${encodeURIComponent(selectedPeca.id)}`
    : "/modelos";

  const atributos = selectedPeca.atributos;

  return (
    <aside
      aria-label="Painel de Inspeção da Peça"
      className="bg-surface-card border-l border-outline-subtle flex flex-col min-h-0 h-full overflow-hidden"
    >
      <div
        data-testid="inspector-scroll"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5 [scrollbar-gutter:stable]"
      >
        {/* Header + Status Pill */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
            Inspeção da Peça
          </span>
          <span
            className={`px-2 py-0.5 rounded-xs border text-[11px] font-medium ${statusMeta.className}`}
          >
            {statusMeta.label}
          </span>
        </div>

        {/* Title */}
        <div>
          <h2 className="font-serif text-[28px] leading-tight text-ink-primary break-words">
            {selectedPeca.rotulo_exibicao}
          </h2>
          {!isLogical && !isVisible && (
            <div className="mt-2 flex items-center justify-between gap-2 px-3 py-2 rounded bg-surface-subtle border border-outline-subtle text-xs text-ink-muted">
              <span>Peça oculta na cena</span>
              <button
                type="button"
                onClick={() => showPeca(selectedPeca.id)}
                className="font-medium text-brand-off-black hover:underline"
              >
                Exibir
              </button>
            </div>
          )}
        </div>

        {/* Identification Metadata */}
        <div className="rounded border border-outline-subtle bg-surface-subtle/60 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-ink-muted">
              Nó 3D
            </span>
            {isLogical ? (
              <span className="text-xs font-medium text-ink-primary">
                Peça Lógica
              </span>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono text-xs text-ink-primary truncate">
                  {selectedPeca.node_name_3d}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyNodeName()}
                  aria-label="Copiar nome do nó 3D"
                  className="text-ink-muted hover:text-ink-primary shrink-0"
                >
                  {copiedNode ? (
                    <Check className="w-3.5 h-3.5 text-success-text" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}
          </div>

          {isLogical && (
            <p className="text-[11px] text-ink-subtle">
              Peça lógica (sem geometria 3D vinculada)
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-subtle">
            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-ink-muted">
              Cód. Externo
            </span>
            <span className="font-mono text-xs text-ink-primary">
              {selectedPeca.codigo_peca_externo ?? "—"}
            </span>
          </div>

          {selectedPeca.subconjunto_nome ? (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-subtle">
              <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-ink-muted">
                Subconjunto
              </span>
              <span className="text-xs font-medium text-ink-primary">
                {selectedPeca.subconjunto_nome}
                {typeof subconjuntoMemberCount === "number" &&
                subconjuntoMemberCount > 0
                  ? ` (${subconjuntoMemberCount} ${
                      subconjuntoMemberCount === 1 ? "peça" : "peças"
                    })`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>

        {/* Part Dimensions (FR-012, FR-013 — purely visual conversion from canonical mm) */}
        <section aria-labelledby="inspector-dimensions-heading">
          <div className="flex items-center justify-between mb-2">
            <h3
              id="inspector-dimensions-heading"
              className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted"
            >
              Medidas da Peça
            </h3>
            <span className="font-mono text-[11px] text-ink-subtle">
              {displayUnit}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "LARGURA", value: selectedPeca.dim_x, testId: "dim-x" },
              { label: "ALTURA", value: selectedPeca.dim_y, testId: "dim-y" },
              { label: "PROFUND.", value: selectedPeca.dim_z, testId: "dim-z" },
            ].map((dim) => (
              <div
                key={dim.label}
                className="rounded border border-outline-subtle bg-surface-card p-2.5 text-center"
              >
                <div className="text-[10px] font-medium uppercase tracking-[0.04em] text-ink-muted">
                  {dim.label}
                </div>
                <div
                  data-testid={`inspector-${dim.testId}`}
                  className="mt-1 font-mono text-[13px] font-medium text-ink-primary tabular-nums"
                >
                  {formatDimension(dim.value, displayUnit)} {displayUnit}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Finish & Material Card (FR-008, FR-010) */}
        <section aria-labelledby="inspector-finish-heading">
          <h3
            id="inspector-finish-heading"
            className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted mb-2"
          >
            Acabamento & Material
          </h3>

          {atributos ? (
            <div className="rounded border border-outline-subtle bg-surface-card p-3.5 space-y-3">
              <div className="flex items-start gap-3">
                <span
                  data-testid="inspector-finish-swatch"
                  className="w-5 h-5 rounded-full shrink-0 border border-outline-base mt-0.5"
                  style={{ backgroundColor: atributos.acabamento.cor_hex }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink-muted">
                      {CATEGORIA_LABELS[atributos.acabamento.categoria]}
                    </span>
                    <span className="font-mono text-[11px] text-ink-subtle">
                      {atributos.acabamento.cor_hex}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-ink-primary mt-0.5">
                    {atributos.acabamento.codigo_acabamento}
                  </p>
                  <p className="text-sm text-ink-primary mt-0.5">
                    {atributos.acabamento.descricao}
                  </p>
                </div>
              </div>

              <div className="pt-2.5 border-t border-outline-subtle space-y-1.5 text-xs">
                {atributos.acabamento.categoria === "madeira" && (
                  <>
                    {atributos.acabamento.codigo_lamina && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Lâmina</span>
                        <span className="font-mono text-ink-primary">
                          {atributos.acabamento.codigo_lamina}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-muted">Sentido do Veio</span>
                      <span className="font-medium text-ink-primary">
                        {atributos.sentido_veio
                          ? SENTIDO_VEIO_LABELS[atributos.sentido_veio]
                          : "Comprimento"}
                        {atributos.angulo_veio_graus !== null &&
                        atributos.sentido_veio !== "nao_aplica"
                          ? ` (${atributos.angulo_veio_graus}°)`
                          : ""}
                      </span>
                    </div>
                  </>
                )}

                {atributos.acabamento.categoria === "tecido" && (
                  <>
                    {atributos.acabamento.codigo_tecido && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Cód. Tecido</span>
                        <span className="font-mono text-ink-primary">
                          {atributos.acabamento.codigo_tecido}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-muted">Sentido da Trama</span>
                      <span className="font-medium text-ink-primary">
                        {atributos.sentido_trama
                          ? SENTIDO_TRAMA_LABELS[atributos.sentido_trama]
                          : "Padrão"}
                      </span>
                    </div>
                  </>
                )}

                {atributos.acabamento.categoria === "laca" && (
                  <>
                    {atributos.acabamento.cor_codigo && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Cód. Cor</span>
                        <span className="font-mono text-ink-primary">
                          {atributos.acabamento.cor_codigo}
                        </span>
                      </div>
                    )}
                    {atributos.acabamento.brilho && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Brilho</span>
                        <span className="font-medium text-ink-primary">
                          {BRILHO_LABELS[atributos.acabamento.brilho]}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {atributos.acabamento.categoria === "pintura_eletrostatica" && (
                  <>
                    {atributos.acabamento.cor_codigo && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Cód. Cor</span>
                        <span className="font-mono text-ink-primary">
                          {atributos.acabamento.cor_codigo}
                        </span>
                      </div>
                    )}
                    {atributos.acabamento.textura && (
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-muted">Textura</span>
                        <span className="font-medium text-ink-primary">
                          {TEXTURA_LABELS[atributos.acabamento.textura]}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {atributos.observacao_visual && (
                <div className="pt-2 border-t border-outline-subtle text-xs text-ink-muted">
                  <span className="font-medium text-ink-primary">Obs. visual: </span>
                  {atributos.observacao_visual}
                </div>
              )}
            </div>
          ) : selectedPeca.tem_material_glb ? (
            <div className="rounded border border-outline-subtle bg-surface-subtle/60 p-3.5 flex items-center gap-3">
              <span
                data-testid="inspector-finish-swatch"
                className="w-5 h-5 rounded-full shrink-0 border border-outline-base bg-[#D6D3D1]"
              />
              <span className="text-xs text-ink-primary">
                Material original do arquivo .glb
              </span>
            </div>
          ) : (
            <div className="rounded border border-outline-subtle bg-surface-subtle/60 p-3.5 flex items-center gap-3">
              <span
                data-testid="inspector-finish-swatch"
                className="w-5 h-5 rounded-full shrink-0 border border-outline-base"
                style={{ backgroundColor: FALLBACK_GRAY_HEX }}
              />
              <div>
                <p className="text-xs font-medium text-ink-primary">
                  Sem material — Cor cinza padrão (#9CA3AF)
                </p>
                <p className="text-[11px] text-ink-subtle mt-0.5">
                  Nenhum material no .glb nem acabamento vinculado.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Observações */}
        {selectedPeca.observacoes && (
          <section aria-labelledby="inspector-notes-heading">
            <h3
              id="inspector-notes-heading"
              className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted mb-1.5"
            >
              Observações Técnicas
            </h3>
            <p className="text-xs text-ink-primary leading-relaxed rounded border border-outline-subtle bg-surface-subtle/40 p-3">
              {selectedPeca.observacoes}
            </p>
          </section>
        )}
      </div>

      {/* Footer Actions */}
      <div className="shrink-0 p-4 border-t border-outline-subtle space-y-2 bg-surface-card">
        {!isLogical && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => toggleHidePeca(selectedPeca.id)}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xs border border-outline-strong text-xs font-medium text-brand-off-black hover:bg-brand-off-white transition-colors"
            >
              {isVisible ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ocultar na Cena</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Exibir na Cena</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-pressed={isIsolated}
              onClick={() => isolatePeca(selectedPeca.id)}
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xs border text-xs font-medium transition-colors ${
                isIsolated
                  ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                  : "border-outline-strong text-brand-off-black hover:bg-brand-off-white"
              }`}
            >
              <Focus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isIsolated ? "Sair do Isolamento" : "Isolar Peça"}</span>
            </button>
          </div>
        )}

        <Link
          to={editLink}
          className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded bg-brand-off-black text-brand-off-white text-sm font-medium transition-colors duration-[300ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black"
        >
          <span>Editar na Tabela</span>
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </aside>
  );
}

export default PartInspectorPanel;
