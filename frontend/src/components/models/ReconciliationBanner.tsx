import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ConciliacaoResumo } from "../../api/types";

export interface ReconciliationBannerProps {
  conciliacao: ConciliacaoResumo | null;
  codModelo?: string;
  onDismiss?: () => void;
}

export function ReconciliationBanner({
  conciliacao,
  codModelo,
  onDismiss,
}: ReconciliationBannerProps) {
  if (!conciliacao) {
    return null;
  }

  const isIdempotent = conciliacao.idempotente;
  const containerClasses = isIdempotent
    ? "bg-warning-container border-warning-border text-warning-text"
    : "bg-success-container border-success-border text-success-text";

  const shortHash = conciliacao.glb_sha256.slice(0, 8);

  return (
    <section
      role="status"
      aria-live="polite"
      className={`rounded border p-4 ${containerClasses}`}
      data-testid="reconciliation-banner"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          {isIdempotent ? (
            <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0"
              aria-hidden="true"
            />
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-medium">
                {isIdempotent
                  ? "Arquivo idêntico (SHA-256) — nenhuma alteração aplicada"
                  : `Conciliação concluída · v${conciliacao.versao_anterior} → v${conciliacao.versao_nova}`}
              </h3>
              {codModelo ? (
                <span className="rounded-xs border border-current/25 px-2 py-0.5 font-mono text-xs tabular-nums">
                  {codModelo}
                </span>
              ) : null}
              <span className="rounded-xs border border-current/25 px-2 py-0.5 font-mono text-[11px] tabular-nums">
                v{conciliacao.versao_nova} · sha256:{shortHash}
              </span>
            </div>

            <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Mantidas:</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.mantidas}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Novas (pendente revisão):</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.novas_pendente_revisao}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Ausentes no 3D:</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.ausentes_no_3d}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Reaparecidas (pendente revisão):</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.reaparecidas_pendente_revisao}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Ignoradas preservadas:</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.ignoradas_preservadas}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="opacity-85">Lógicas preservadas:</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {conciliacao.logicas_preservadas}
                </dd>
              </div>
            </dl>

            {conciliacao.ausentes_no_3d > 0 ||
            conciliacao.novas_pendente_revisao > 0 ||
            conciliacao.reaparecidas_pendente_revisao > 0 ? (
              <p className="flex items-center gap-1.5 text-xs opacity-90">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Revise as peças pendentes ou ausentes no 3D na tabela abaixo para aprovar ou converter em peça lógica.
                </span>
              </p>
            ) : null}
          </div>
        </div>

        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fechar resumo da conciliação"
            className="rounded-xs p-1 opacity-75 transition-opacity hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </section>
  );
}
