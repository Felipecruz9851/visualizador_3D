import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Copy,
  Lock,
  Magnet,
  Palette,
  RotateCcw,
  Trash2,
  Unlock,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAcabamentosList } from "../../api/acabamentos";
import { useModeloDetail } from "../../api/modelos";
import { useModeloSubconjuntos } from "../../api/pecas";
import type { ModeloResponse } from "../../api/types";
import {
  resolveModelLocalFootprint,
  useConfiguratorStore,
} from "../../store/useConfiguratorStore";
import {
  convertFromMm,
  formatDimension,
  UNIT_CONVERSION_FACTORS,
} from "../../three/boundsCalculator";
import {
  filterAllowedAcabamentos,
  groupPecasForConfigurator,
  UNGROUPED_PARTS_GROUP_KEY,
} from "../../three/configurator/finishFilter";
import { computePolygonMetrics } from "../../three/configurator/polygon2d";

export interface InstanceInspectorPanelProps {
  modelosById: ReadonlyMap<string, ModeloResponse>;
}

const QUICK_ROTATION_DELTAS = [-45, -15, 15, 45] as const;

export function InstanceInspectorPanel({
  modelosById,
}: InstanceInspectorPanelProps) {
  const instances = useConfiguratorStore((s) => s.instances);
  const selectedInstanceId = useConfiguratorStore((s) => s.selectedInstanceId);
  const modelMetricsById = useConfiguratorStore((s) => s.modelMetricsById);
  const displayUnit = useConfiguratorStore((s) => s.displayUnit);
  const collidingIds = useConfiguratorStore((s) => s.collidingIds);
  const activeSnapResult = useConfiguratorStore((s) => s.activeSnapResult);

  const updateInstanceTransform = useConfiguratorStore(
    (s) => s.updateInstanceTransform,
  );
  const updateInstanceMeta = useConfiguratorStore((s) => s.updateInstanceMeta);
  const duplicateInstance = useConfiguratorStore((s) => s.duplicateInstance);
  const removeInstance = useConfiguratorStore((s) => s.removeInstance);
  const recomputeCollisions = useConfiguratorStore((s) => s.recomputeCollisions);
  const setInstanceGroupMaterial = useConfiguratorStore(
    (s) => s.setInstanceGroupMaterial,
  );
  const resetInstanceMaterials = useConfiguratorStore(
    (s) => s.resetInstanceMaterials,
  );

  const selected = instances.find((i) => i.id === selectedInstanceId) ?? null;
  const modelo = selected ? modelosById.get(selected.modeloId) : undefined;
  const metrics = selected ? modelMetricsById[selected.modeloId] : undefined;

  const selectedDetailQuery = useModeloDetail(selected?.modeloId ?? null, false);
  const subconjuntosQuery = useModeloSubconjuntos(
    selected?.modeloId ?? null,
    Boolean(selected),
  );
  const acabamentosQuery = useAcabamentosList({ limit: 200 });

  const sortedAcabamentos = useMemo(
    () =>
      [...(acabamentosQuery.data?.items ?? [])].sort((a, b) =>
        `${a.categoria}:${a.codigo_acabamento}`.localeCompare(
          `${b.categoria}:${b.codigo_acabamento}`,
        ),
      ),
    [acabamentosQuery.data?.items],
  );

  const acabamentosById = useMemo(
    () => new Map(sortedAcabamentos.map((acab) => [acab.id, acab])),
    [sortedAcabamentos],
  );

  const materialGroups = useMemo(() => {
    const pecas = selectedDetailQuery.data?.pecas ?? [];
    const subconjuntos = subconjuntosQuery.data?.items ?? [];
    return groupPecasForConfigurator(pecas, subconjuntos);
  }, [selectedDetailQuery.data?.pecas, subconjuntosQuery.data?.items]);

  if (!selected || !modelo) {
    return (
      <aside
        aria-label="Inspetor do Produto Selecionado"
        className="flex flex-col min-h-0 h-full bg-surface-card border-l border-outline-subtle p-6 justify-center text-center"
      >
        <p className="font-serif text-xl text-ink-primary">
          Nenhum produto selecionado
        </p>
        <p className="mt-2 text-xs text-ink-muted leading-relaxed">
          Clique em um produto na cena 3D ou na aba Cena para ajustar sua
          posição, rotação e consultar os planos de snap.
        </p>
      </aside>
    );
  }

  const footprint = resolveModelLocalFootprint(modelo, metrics);
  const polyMetrics = computePolygonMetrics(
    footprint.vertices,
    footprint.disabledEdges,
  );
  const isColliding = collidingIds.includes(selected.id);

  // Convert meters -> displayUnit for position inputs
  const metersToDisplay = (m: number) =>
    Number(convertFromMm(m * 1000, displayUnit).toFixed(2));
  const displayToMeters = (val: number) =>
    val / (1000 * UNIT_CONVERSION_FACTORS[displayUnit]);

  return (
    <aside
      aria-label="Inspetor do Produto Selecionado"
      className="flex flex-col min-h-0 h-full bg-surface-card border-l border-outline-subtle overflow-y-auto overscroll-contain lider-scroll-light"
    >
      <div className="p-4 border-b border-outline-subtle space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="font-mono text-[11px] text-ink-subtle block truncate">
              {modelo.cod_modelo}
            </span>
            <h2 className="text-sm font-semibold text-ink-primary truncate">
              {modelo.nome || modelo.cod_modelo}
            </h2>
          </div>

          <button
            type="button"
            aria-pressed={selected.travado}
            onClick={() =>
              updateInstanceMeta(selected.id, { travado: !selected.travado })
            }
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-xs border text-xs font-medium transition-colors ${
              selected.travado
                ? "bg-brand-off-black text-brand-off-white border-brand-off-black"
                : "border-outline-base text-ink-muted hover:text-ink-primary"
            }`}
          >
            {selected.travado ? (
              <>
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Travado</span>
              </>
            ) : (
              <>
                <Unlock className="w-3 h-3" aria-hidden="true" />
                <span>Livre</span>
              </>
            )}
          </button>
        </div>

        <label className="block space-y-1 text-xs">
          <span className="text-ink-muted">Rótulo na composição</span>
          <input
            type="text"
            value={selected.rotulo ?? ""}
            onChange={(e) =>
              updateInstanceMeta(selected.id, {
                rotulo: e.target.value || null,
              })
            }
            className="w-full h-8 px-2.5 rounded border border-outline-base bg-surface text-xs text-ink-primary focus:border-brand-off-black focus:outline-none"
          />
        </label>

        {isColliding && (
          <div className="flex items-center gap-2 rounded border border-error-border bg-error-container px-2.5 py-2 text-xs text-error-text">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Este produto está sobreposto a outro item ou parede.</span>
          </div>
        )}

        {activeSnapResult?.snapped && (
          <div className="flex items-center gap-2 rounded border border-outline-subtle bg-surface-subtle px-2.5 py-2 text-xs text-brand-secondary-medium">
            <Magnet className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Acoplado ao plano {(activeSnapResult.planeAngleDeg ?? 0).toFixed(1)}°
              {activeSnapResult.rotationAdjusted
                ? " (rotação ajustada)"
                : ""}
            </span>
          </div>
        )}
      </div>

      {/* Position & Rotation */}
      <div className="p-4 border-b border-outline-subtle space-y-4 text-xs">
        <div className="space-y-2">
          <span className="font-semibold uppercase tracking-wider text-[10px] text-ink-muted">
            Posição no Piso ({displayUnit})
          </span>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-ink-muted">X ({displayUnit})</span>
              <input
                type="number"
                disabled={selected.travado}
                value={metersToDisplay(selected.posX)}
                onChange={(e) => {
                  const meters = displayToMeters(Number(e.target.value) || 0);
                  updateInstanceTransform(
                    selected.id,
                    { posX: Number(meters.toFixed(4)) },
                    { recordHistory: true },
                  );
                  recomputeCollisions(modelosById);
                }}
                className="w-full h-8 px-2 rounded border border-outline-base bg-surface font-mono disabled:bg-surface-muted"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted">Z ({displayUnit})</span>
              <input
                type="number"
                disabled={selected.travado}
                value={metersToDisplay(selected.posZ)}
                onChange={(e) => {
                  const meters = displayToMeters(Number(e.target.value) || 0);
                  updateInstanceTransform(
                    selected.id,
                    { posZ: Number(meters.toFixed(4)) },
                    { recordHistory: true },
                  );
                  recomputeCollisions(modelosById);
                }}
                className="w-full h-8 px-2 rounded border border-outline-base bg-surface font-mono disabled:bg-surface-muted"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-[10px] text-ink-muted">
              Rotação Horizontal (Yaw)
            </span>
            <span className="font-mono font-semibold text-ink-primary tabular-nums">
              {selected.rotYDeg.toFixed(1)}°
            </span>
          </div>

          <input
            type="range"
            aria-label="Rotação horizontal do produto"
            disabled={selected.travado}
            min={0}
            max={359}
            step={1}
            value={Math.round(selected.rotYDeg)}
            onChange={(e) => {
              updateInstanceTransform(selected.id, {
                rotYDeg: Number(e.target.value),
              });
              recomputeCollisions(modelosById);
            }}
            className="w-full accent-brand-secondary-medium"
          />

          <div className="flex flex-wrap items-center gap-1">
            {QUICK_ROTATION_DELTAS.map((delta) => (
              <button
                key={delta}
                type="button"
                disabled={selected.travado}
                onClick={() => {
                  updateInstanceTransform(
                    selected.id,
                    { rotYDeg: selected.rotYDeg + delta },
                    { recordHistory: true },
                  );
                  recomputeCollisions(modelosById);
                }}
                className="flex-1 h-7 rounded-xs border border-outline-base bg-surface font-mono text-[11px] text-ink-primary hover:bg-surface-subtle disabled:opacity-40"
              >
                {delta > 0 ? `+${delta}°` : `${delta}°`}
              </button>
            ))}
            <button
              type="button"
              disabled={selected.travado}
              onClick={() => {
                updateInstanceTransform(
                  selected.id,
                  { rotYDeg: 0 },
                  { recordHistory: true },
                );
                recomputeCollisions(modelosById);
              }}
              title="Zerar rotação"
              className="inline-flex items-center justify-center w-8 h-7 rounded-xs border border-outline-base bg-surface text-ink-muted hover:text-ink-primary disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Session Material Switching by Subconjunto */}
      <div className="p-4 border-b border-outline-subtle space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[10px] text-ink-muted">
            <Palette className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Materiais na Sessão</span>
          </span>
          {Object.keys(selected.materialOverrides ?? {}).length > 0 ? (
            <button
              type="button"
              onClick={() => resetInstanceMaterials(selected.id)}
              className="text-[11px] font-medium text-brand-off-black hover:underline"
            >
              Restaurar padrão
            </button>
          ) : null}
        </div>

        <p className="text-[11px] text-ink-subtle leading-snug">
          Troca temporária apenas nesta sessão do configurador, preservando
          escala e rotação UV de cada peça.
        </p>

        {selectedDetailQuery.isLoading ? (
          <p className="text-[11px] text-ink-subtle">
            Carregando grupos de peças...
          </p>
        ) : materialGroups.length === 0 ? (
          <p className="rounded border border-outline-subtle bg-surface p-2.5 text-[11px] text-ink-subtle">
            Nenhuma peça geométrica ativa encontrada neste modelo.
          </p>
        ) : (
          <div className="space-y-2.5">
            {materialGroups.map((group) => {
              const overrideId = selected.materialOverrides?.[group.key] ?? "";
              const overrideAcab = overrideId
                ? acabamentosById.get(overrideId)
                : undefined;
              const { allowed, resolution } = filterAllowedAcabamentos(
                sortedAcabamentos,
                modelo.regras_acabamento,
                group.subconjunto?.regras_acabamento,
              );
              const isOutOfPolicyOverride =
                Boolean(overrideAcab) &&
                !allowed.some((item) => item.id === overrideAcab?.id);
              const sourceLabel =
                resolution.source === "subconjunto"
                  ? "Regra do subconjunto"
                  : resolution.source === "modelo"
                    ? "Regra do modelo"
                    : "Todos liberados";

              return (
                <div
                  key={group.key}
                  className="rounded border border-outline-subtle bg-surface p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-ink-primary truncate">
                        {group.nome}
                      </p>
                      <p className="text-[10px] text-ink-subtle">
                        {group.pecas.length}{" "}
                        {group.pecas.length === 1 ? "peça" : "peças"} ·{" "}
                        {sourceLabel}
                      </p>
                    </div>
                    {overrideId ? (
                      <button
                        type="button"
                        onClick={() =>
                          setInstanceGroupMaterial(selected.id, group.key, null)
                        }
                        className="shrink-0 text-[10px] font-medium text-ink-muted hover:text-ink-primary underline"
                      >
                        Padrão
                      </button>
                    ) : null}
                  </div>

                  {group.key === UNGROUPED_PARTS_GROUP_KEY ? (
                    <p className="text-[10px] text-ink-subtle leading-snug">
                      Aplica o acabamento selecionado a todas as peças sem
                      subconjunto mantendo escala e rotação individuais.
                    </p>
                  ) : null}

                  <div className="flex items-center gap-2">
                    {overrideAcab ? (
                      <span
                        className="h-5 w-5 shrink-0 rounded-xs border border-outline-base"
                        style={{ backgroundColor: overrideAcab.cor_hex }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <select
                      aria-label={`Acabamento para ${group.nome}`}
                      value={overrideId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setInstanceGroupMaterial(
                          selected.id,
                          group.key,
                          val ? val : null,
                        );
                      }}
                      className="h-8 w-full min-w-0 rounded border border-outline-base bg-surface-card px-2 text-xs text-ink-primary focus:border-brand-off-black focus:outline-none"
                    >
                      <option value="">Padrão do modelo</option>
                      {isOutOfPolicyOverride && overrideAcab ? (
                        <option value={overrideAcab.id}>
                          {overrideAcab.codigo_acabamento} —{" "}
                          {overrideAcab.descricao} (fora da regra atual)
                        </option>
                      ) : null}
                      {allowed.map((acab) => (
                        <option key={acab.id} value={acab.id}>
                          {acab.codigo_acabamento} — {acab.descricao} (
                          {acab.categoria})
                        </option>
                      ))}
                    </select>
                  </div>

                  {sortedAcabamentos.length > 0 && allowed.length === 0 ? (
                    <p className="text-[10px] text-error-text">
                      Nenhum acabamento liberado pelas regras configuradas.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Contour & Cadastro Link (Strict separation between Exhibition & Cadastro) */}
      <div className="p-4 border-b border-outline-subtle space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold uppercase tracking-wider text-[10px] text-ink-muted">
            Contorno Envoltório
          </span>
          <span className="font-mono text-[11px] text-ink-primary">
            {modelo.contorno_poligono
              ? `Polígono · ${polyMetrics.vertexCount} lados`
              : "Box Automática"}
          </span>
        </div>

        <div className="rounded border border-outline-subtle bg-surface p-2.5 space-y-1 text-[11px] text-ink-muted">
          <div className="flex justify-between">
            <span>Faces com snap ativo:</span>
            <span className="font-mono text-ink-primary">
              {polyMetrics.edges.filter((e) => e.snapEnabled).length} /{" "}
              {polyMetrics.vertexCount}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Dimensões base:</span>
            <span className="font-mono text-ink-primary">
              {formatDimension((metrics?.widthM ?? 1) * 1000, displayUnit)} ×{" "}
              {formatDimension((metrics?.depthM ?? 1) * 1000, displayUnit)}{" "}
              {displayUnit}
            </span>
          </div>
        </div>

        <Link
          to={`/contornos?modeloId=${modelo.id}`}
          className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-xs border border-brand-secondary-medium text-xs font-medium text-brand-secondary-medium hover:bg-brand-secondary-medium hover:text-white transition-colors"
        >
          <span>Configurar contorno no Cadastro</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Instance Actions */}
      <div className="p-4 mt-auto grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            duplicateInstance(selected.id);
            recomputeCollisions(modelosById);
          }}
          className="inline-flex items-center justify-center gap-1.5 h-9 rounded-xs border border-outline-base bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle"
        >
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Duplicar</span>
        </button>
        <button
          type="button"
          onClick={() => {
            removeInstance(selected.id);
            recomputeCollisions(modelosById);
          }}
          className="inline-flex items-center justify-center gap-1.5 h-9 rounded-xs border border-error-border bg-error-container text-xs font-medium text-error-text hover:opacity-90"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Remover</span>
        </button>
      </div>
    </aside>
  );
}
