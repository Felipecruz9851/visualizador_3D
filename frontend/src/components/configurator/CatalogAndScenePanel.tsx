import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Box,
  Check,
  Compass,
  Copy,
  Layers,
  Lock,
  PenTool,
  Pencil,
  Plus,
  Search,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { ModeloResponse, ParedeSegmento, SalaModo } from "../../api/types";
import { useConfiguratorStore } from "../../store/useConfiguratorStore";
import { formatDimension } from "../../three/boundsCalculator";
import { createCustomWallFromAngle } from "../../three/configurator/roomPresets";
import {
  formatMetersForInput,
  parseAngleDeg,
  parseMeasurementToMeters,
  updateWallByLengthAndAngle,
} from "../../three/configurator/wallDrawEngine";

export interface CatalogAndScenePanelProps {
  modelos: ModeloResponse[];
  modelosById: ReadonlyMap<string, ModeloResponse>;
}

type LeftTab = "produtos" | "cena" | "ambiente";

const ROOM_PRESETS: Array<{ value: SalaModo; label: string; hint: string }> = [
  { value: "livre", label: "Estúdio Livre", hint: "Piso aberto sem paredes" },
  { value: "retangular", label: "Sala Retangular", hint: "4 paredes 90°" },
  { value: "em_l", label: "Sala em L", hint: "6 paredes com canto interno" },
  {
    value: "chanfrada",
    label: "Chanfrada 45°",
    hint: "Inclui parede inclinada em 45°",
  },
  {
    value: "personalizada",
    label: "Personalizada",
    hint: "Desenhe linhas na vista superior ou insira medidas",
  },
];

export function CatalogAndScenePanel({
  modelos,
  modelosById,
}: CatalogAndScenePanelProps) {
  const [activeTab, setActiveTab] = useState<LeftTab>("produtos");
  const [searchTerm, setSearchTerm] = useState("");
  const [customStartX, setCustomStartX] = useState("0");
  const [customStartZ, setCustomStartZ] = useState("-2");
  const [customLength, setCustomLength] = useState("2.5");
  const [customAngleDeg, setCustomAngleDeg] = useState("45");
  const [editingWallId, setEditingWallId] = useState<string | null>(null);
  const [editLengthText, setEditLengthText] = useState("");
  const [editAngleText, setEditAngleText] = useState("");
  const [editHeightText, setEditHeightText] = useState("");
  const [editThicknessCmText, setEditThicknessCmText] = useState("");
  const [editWallError, setEditWallError] = useState<string | null>(null);

  const instances = useConfiguratorStore((s) => s.instances);
  const selectedInstanceId = useConfiguratorStore((s) => s.selectedInstanceId);
  const collidingIds = useConfiguratorStore((s) => s.collidingIds);
  const salaConfig = useConfiguratorStore((s) => s.salaConfig);
  const wallDrawMode = useConfiguratorStore((s) => s.wallDrawMode);
  const displayUnit = useConfiguratorStore((s) => s.displayUnit);

  const addInstance = useConfiguratorStore((s) => s.addInstance);
  const selectInstance = useConfiguratorStore((s) => s.selectInstance);
  const duplicateInstance = useConfiguratorStore((s) => s.duplicateInstance);
  const removeInstance = useConfiguratorStore((s) => s.removeInstance);
  const updateInstanceMeta = useConfiguratorStore((s) => s.updateInstanceMeta);
  const recomputeCollisions = useConfiguratorStore((s) => s.recomputeCollisions);
  const setSalaModo = useConfiguratorStore((s) => s.setSalaModo);
  const setSalaDimensions = useConfiguratorStore((s) => s.setSalaDimensions);
  const setMostrarParedes = useConfiguratorStore((s) => s.setMostrarParedes);
  const addCustomWall = useConfiguratorStore((s) => s.addCustomWall);
  const updateCustomWall = useConfiguratorStore((s) => s.updateCustomWall);
  const clearAllWalls = useConfiguratorStore((s) => s.clearAllWalls);
  const toggleWallSnap = useConfiguratorStore((s) => s.toggleWallSnap);
  const removeCustomWall = useConfiguratorStore((s) => s.removeCustomWall);
  const enterWallDrawMode = useConfiguratorStore((s) => s.enterWallDrawMode);
  const exitWallDrawMode = useConfiguratorStore((s) => s.exitWallDrawMode);

  const filteredModelos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return modelos;
    return modelos.filter(
      (m) =>
        m.cod_modelo.toLowerCase().includes(q) ||
        (m.nome ?? "").toLowerCase().includes(q),
    );
  }, [modelos, searchTerm]);

  const collidingSet = useMemo(() => new Set(collidingIds), [collidingIds]);

  const handleAddCustomWall = () => {
    const wall = createCustomWallFromAngle(
      Number(customStartX) || 0,
      Number(customStartZ) || 0,
      Number(customLength) || 2,
      Number(customAngleDeg) || 0,
      salaConfig.altura_parede_m,
    );
    addCustomWall(wall);
    recomputeCollisions(modelosById);
  };

  const handleStartEditWall = (wall: ParedeSegmento) => {
    const len = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    const ang =
      ((Math.atan2(wall.z2 - wall.z1, wall.x2 - wall.x1) * 180) / Math.PI +
        360) %
      360;
    setEditingWallId(wall.id);
    setEditLengthText(formatMetersForInput(len, displayUnit));
    setEditAngleText(Number(ang.toFixed(1)).toString());
    setEditHeightText(Number(wall.altura_m.toFixed(2)).toString());
    setEditThicknessCmText(Math.round(wall.espessura_m * 100).toString());
    setEditWallError(null);
  };

  const handleSaveEditWall = (wall: ParedeSegmento) => {
    const lenM = parseMeasurementToMeters(editLengthText, displayUnit);
    const angDeg = parseAngleDeg(editAngleText);
    const heightM = Number(editHeightText.trim().replace(",", "."));
    const thickCm = Number(editThicknessCmText.trim().replace(",", "."));

    if (lenM === null || lenM < 0.1) {
      setEditWallError(
        `Comprimento mínimo: ${formatDimension(100, displayUnit)} ${displayUnit}.`,
      );
      return;
    }
    if (angDeg === null) {
      setEditWallError("Ângulo inválido.");
      return;
    }

    const updatedGeometry = updateWallByLengthAndAngle(wall, lenM, angDeg);
    if (!updatedGeometry) {
      setEditWallError("Segmento fora dos limites permitidos.");
      return;
    }

    updateCustomWall(wall.id, {
      x2: updatedGeometry.x2,
      z2: updatedGeometry.z2,
      altura_m:
        Number.isFinite(heightM) && heightM >= 0.5 ? heightM : wall.altura_m,
      espessura_m:
        Number.isFinite(thickCm) && thickCm >= 5 ? thickCm / 100 : wall.espessura_m,
    });
    recomputeCollisions(modelosById);
    setEditingWallId(null);
    setEditWallError(null);
  };

  return (
    <aside
      aria-label="Catálogo, Cena e Ambiente"
      className="flex flex-col min-h-0 h-full bg-surface-card border-r border-outline-subtle"
    >
      {/* Tabs */}
      <div className="shrink-0 grid grid-cols-3 border-b border-outline-subtle bg-surface">
        <button
          type="button"
          onClick={() => setActiveTab("produtos")}
          aria-pressed={activeTab === "produtos"}
          className={`h-10 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "produtos"
              ? "border-brand-off-black text-ink-primary bg-surface-card"
              : "border-transparent text-ink-muted hover:text-ink-primary"
          }`}
        >
          Produtos ({modelos.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("cena")}
          aria-pressed={activeTab === "cena"}
          className={`h-10 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "cena"
              ? "border-brand-off-black text-ink-primary bg-surface-card"
              : "border-transparent text-ink-muted hover:text-ink-primary"
          }`}
        >
          Cena ({instances.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ambiente")}
          aria-pressed={activeTab === "ambiente"}
          className={`h-10 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "ambiente"
              ? "border-brand-off-black text-ink-primary bg-surface-card"
              : "border-transparent text-ink-muted hover:text-ink-primary"
          }`}
        >
          Ambiente
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain lider-scroll-light p-3.5 space-y-3">
        {activeTab === "produtos" && (
          <>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-ink-subtle absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar modelo por código ou nome..."
                aria-label="Buscar modelo para adicionar ao ambiente"
                className="w-full h-8 pl-8 pr-2.5 rounded border border-outline-base bg-surface text-xs text-ink-primary placeholder:text-ink-subtle focus:border-brand-off-black focus:outline-none"
              />
            </div>

            {filteredModelos.length === 0 ? (
              <div className="rounded border border-dashed border-outline-base p-4 text-center text-xs text-ink-muted">
                Nenhum modelo encontrado.
                <div className="mt-2">
                  <Link
                    to="/modelos?novo=1"
                    className="font-medium text-brand-secondary-medium underline"
                  >
                    Cadastrar modelo (.glb)
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="space-y-2">
                {filteredModelos.map((modelo) => {
                  const hasPoly = Boolean(modelo.contorno_poligono);
                  return (
                    <li
                      key={modelo.id}
                      className="rounded border border-outline-subtle bg-surface p-2.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-ink-subtle truncate">
                            {modelo.cod_modelo}
                          </div>
                          <div className="text-xs font-medium text-ink-primary truncate">
                            {modelo.nome || modelo.cod_modelo}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded-xs text-[10px] font-mono ${
                            hasPoly
                              ? "bg-success-container text-success-text border border-success-border"
                              : "bg-surface-subtle text-ink-muted border border-outline-subtle"
                          }`}
                        >
                          {hasPoly
                            ? `Polígono (${modelo.contorno_poligono!.vertices.length})`
                            : "Box Auto"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            addInstance(modelo, modelosById);
                            recomputeCollisions(modelosById);
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-xs bg-brand-off-black text-brand-off-white text-xs font-medium hover:bg-brand-eucalipto hover:text-brand-off-black transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Adicionar</span>
                        </button>
                        <Link
                          to={`/contornos?modeloId=${modelo.id}`}
                          title="Configurar contorno no Cadastro"
                          className="inline-flex items-center justify-center w-7 h-7 rounded-xs border border-outline-base bg-surface-card text-ink-muted hover:text-ink-primary"
                        >
                          <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {activeTab === "cena" && (
          <>
            {instances.length === 0 ? (
              <div className="rounded border border-dashed border-outline-base p-5 text-center text-xs text-ink-muted">
                Nenhum produto posicionado neste ambiente ainda.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {instances.map((inst) => {
                  const modelo = modelosById.get(inst.modeloId);
                  const isSelected = selectedInstanceId === inst.id;
                  const isColliding = collidingSet.has(inst.id);
                  return (
                    <li
                      key={inst.id}
                      className={`rounded border p-2 transition-colors ${
                        isSelected
                          ? "border-brand-off-black bg-brand-off-white"
                          : "border-outline-subtle bg-surface hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => selectInstance(inst.id)}
                          className="flex-1 text-left min-w-0"
                        >
                          <div className="flex items-center gap-1.5">
                            <Box
                              className="w-3.5 h-3.5 text-ink-subtle shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-xs font-medium text-ink-primary truncate">
                              {inst.rotulo ||
                                modelo?.nome ||
                                modelo?.cod_modelo ||
                                "Produto"}
                            </span>
                            {isColliding && (
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-error-text shrink-0"
                                aria-label="Em sobreposição"
                              />
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-ink-muted pl-5 tabular-nums">
                            X: {inst.posX.toFixed(2)}m · Z: {inst.posZ.toFixed(2)}m ·{" "}
                            {Math.round(inst.rotYDeg)}°
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            aria-label={inst.travado ? "Destravar item" : "Travar item"}
                            onClick={() =>
                              updateInstanceMeta(inst.id, {
                                travado: !inst.travado,
                              })
                            }
                            className="p-1 rounded-xs text-ink-muted hover:text-ink-primary"
                          >
                            {inst.travado ? (
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label="Duplicar item"
                            onClick={() => {
                              duplicateInstance(inst.id);
                              recomputeCollisions(modelosById);
                            }}
                            className="p-1 rounded-xs text-ink-muted hover:text-ink-primary"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label="Remover item"
                            onClick={() => {
                              removeInstance(inst.id);
                              recomputeCollisions(modelosById);
                            }}
                            className="p-1 rounded-xs text-ink-muted hover:text-error-text"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {activeTab === "ambiente" && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <span className="font-semibold uppercase tracking-wider text-[10px] text-ink-muted">
                Formato da Sala / Paredes
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {ROOM_PRESETS.map((preset) => {
                  const active = salaConfig.modo === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSalaModo(preset.value);
                        recomputeCollisions(modelosById);
                      }}
                      className={`text-left rounded border px-2.5 py-2 transition-colors ${
                        active
                          ? "border-brand-off-black bg-brand-off-white"
                          : "border-outline-subtle bg-surface hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="font-medium text-ink-primary">
                        {preset.label}
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        {preset.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {salaConfig.modo !== "livre" && (
              <>
                <label className="flex items-center justify-between gap-2 rounded border border-outline-subtle bg-surface px-2.5 py-2 cursor-pointer">
                  <span className="font-medium text-ink-primary inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Exibir paredes e ativar snap</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={salaConfig.mostrar_paredes}
                    onChange={(e) => {
                      setMostrarParedes(e.target.checked);
                      recomputeCollisions(modelosById);
                    }}
                  />
                </label>

                <div className="rounded border border-outline-subtle bg-surface p-2.5 space-y-2">
                  <div className="font-medium text-ink-primary">
                    Vista Superior — Desenho de Paredes
                  </div>
                  <p className="text-[11px] text-ink-subtle leading-snug">
                    Snap ponto a ponto, snap de ângulo e inserção direta de medidas na vista de topo.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      aria-pressed={wallDrawMode}
                      onClick={() =>
                        wallDrawMode ? exitWallDrawMode() : enterWallDrawMode()
                      }
                      className={`w-full inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-xs text-xs font-medium transition-colors ${
                        wallDrawMode
                          ? "bg-brand-secondary-medium text-white"
                          : "bg-brand-off-black text-brand-off-white hover:bg-brand-eucalipto hover:text-brand-off-black"
                      }`}
                    >
                      <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {wallDrawMode
                          ? "Concluir Desenho na Vista Superior"
                          : "Desenhar Linhas (Vista Superior)"}
                      </span>
                    </button>
                    {salaConfig.paredes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearAllWalls();
                          setEditingWallId(null);
                          recomputeCollisions(modelosById);
                        }}
                        className="w-full h-7 px-2.5 rounded-xs border border-outline-base bg-surface-card text-[11px] font-medium text-ink-muted hover:text-error-text"
                      >
                        Limpar Paredes
                      </button>
                    )}
                  </div>
                </div>

                {salaConfig.modo !== "personalizada" && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-ink-muted">Larg. (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        min={1.5}
                        max={30}
                        value={salaConfig.largura_m}
                        onChange={(e) => {
                          setSalaDimensions(
                            Number(e.target.value) || 6,
                            salaConfig.profundidade_m,
                            salaConfig.altura_parede_m,
                          );
                          recomputeCollisions(modelosById);
                        }}
                        className="w-full h-8 px-2 rounded border border-outline-base bg-surface font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-ink-muted">Prof. (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        min={1.5}
                        max={30}
                        value={salaConfig.profundidade_m}
                        onChange={(e) => {
                          setSalaDimensions(
                            salaConfig.largura_m,
                            Number(e.target.value) || 5,
                            salaConfig.altura_parede_m,
                          );
                          recomputeCollisions(modelosById);
                        }}
                        className="w-full h-8 px-2 rounded border border-outline-base bg-surface font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-ink-muted">Alt. (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.5}
                        max={8}
                        value={salaConfig.altura_parede_m}
                        onChange={(e) =>
                          setSalaDimensions(
                            salaConfig.largura_m,
                            salaConfig.profundidade_m,
                            Number(e.target.value) || 2.8,
                          )
                        }
                        className="w-full h-8 px-2 rounded border border-outline-base bg-surface font-mono"
                      />
                    </label>
                  </div>
                )}

                {salaConfig.modo === "personalizada" && (
                  <div className="rounded border border-outline-subtle bg-surface p-2.5 space-y-2">
                    <div className="font-medium text-ink-primary">
                      Adicionar Parede Angulada (Coordenadas)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-ink-muted">Início X (m)</span>
                        <input
                          type="number"
                          step={0.25}
                          value={customStartX}
                          onChange={(e) => setCustomStartX(e.target.value)}
                          className="w-full h-7 px-2 rounded border border-outline-base bg-surface-card font-mono"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-ink-muted">Início Z (m)</span>
                        <input
                          type="number"
                          step={0.25}
                          value={customStartZ}
                          onChange={(e) => setCustomStartZ(e.target.value)}
                          className="w-full h-7 px-2 rounded border border-outline-base bg-surface-card font-mono"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-ink-muted">Compr. (m)</span>
                        <input
                          type="number"
                          step={0.25}
                          min={0.3}
                          value={customLength}
                          onChange={(e) => setCustomLength(e.target.value)}
                          className="w-full h-7 px-2 rounded border border-outline-base bg-surface-card font-mono"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-ink-muted">Ângulo (°)</span>
                        <input
                          type="number"
                          step={5}
                          value={customAngleDeg}
                          onChange={(e) => setCustomAngleDeg(e.target.value)}
                          className="w-full h-7 px-2 rounded border border-outline-base bg-surface-card font-mono"
                        />
                      </label>
                    </div>
                    <label className="block space-y-0.5">
                      <span className="text-[10px] text-ink-muted">Altura padrão (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.5}
                        max={12}
                        value={salaConfig.altura_parede_m}
                        onChange={(e) =>
                          setSalaDimensions(
                            salaConfig.largura_m,
                            salaConfig.profundidade_m,
                            Number(e.target.value) || 2.8,
                          )
                        }
                        className="w-full h-7 px-2 rounded border border-outline-base bg-surface-card font-mono"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleAddCustomWall}
                      className="w-full h-8 rounded-xs bg-brand-secondary-medium text-white text-xs font-medium hover:opacity-90"
                    >
                      + Inserir Parede
                    </button>
                  </div>
                )}

                {salaConfig.paredes.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      Segmentos ({salaConfig.paredes.length})
                    </span>
                    {salaConfig.paredes.map((w, idx) => {
                      const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
                      const ang =
                        ((Math.atan2(w.z2 - w.z1, w.x2 - w.x1) * 180) /
                          Math.PI +
                          360) %
                        360;
                      const isEditing = editingWallId === w.id;
                      return (
                        <div
                          key={w.id}
                          className="rounded border border-outline-subtle bg-surface px-2 py-1.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="font-mono text-[11px] text-ink-primary truncate">
                              #{idx + 1} · {formatDimension(len * 1000, displayUnit)}{" "}
                              {displayUnit} · {ang.toFixed(0)}°
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-pressed={w.snap_habilitado}
                                onClick={() => toggleWallSnap(w.id)}
                                className={`h-6 px-2 rounded-xs text-[10px] font-medium border ${
                                  w.snap_habilitado
                                    ? "bg-brand-secondary-medium text-white border-brand-secondary-medium"
                                    : "bg-surface-card text-ink-muted border-outline-base"
                                }`}
                              >
                                {w.snap_habilitado ? "Snap" : "Off"}
                              </button>
                              <button
                                type="button"
                                aria-label="Editar medidas da parede"
                                onClick={() =>
                                  isEditing
                                    ? setEditingWallId(null)
                                    : handleStartEditWall(w)
                                }
                                className="p-1 text-ink-muted hover:text-ink-primary"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Remover parede"
                                onClick={() => {
                                  if (isEditing) setEditingWallId(null);
                                  removeCustomWall(w.id);
                                  recomputeCollisions(modelosById);
                                }}
                                className="p-1 text-ink-muted hover:text-error-text"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div className="pt-1.5 border-t border-outline-subtle space-y-1.5">
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-ink-muted">
                                    Compr. ({displayUnit})
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Comprimento da parede #${idx + 1} (${displayUnit})`}
                                    value={editLengthText}
                                    onChange={(e) => {
                                      setEditLengthText(e.target.value);
                                      setEditWallError(null);
                                    }}
                                    className="w-full h-7 px-1.5 rounded border border-outline-base bg-surface-card font-mono text-[11px]"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-ink-muted">
                                    Ângulo (°)
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Ângulo da parede #${idx + 1} (°)`}
                                    value={editAngleText}
                                    onChange={(e) => {
                                      setEditAngleText(e.target.value);
                                      setEditWallError(null);
                                    }}
                                    className="w-full h-7 px-1.5 rounded border border-outline-base bg-surface-card font-mono text-[11px]"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-ink-muted">
                                    Alt. (m)
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Altura da parede #${idx + 1} (m)`}
                                    value={editHeightText}
                                    onChange={(e) => setEditHeightText(e.target.value)}
                                    className="w-full h-7 px-1.5 rounded border border-outline-base bg-surface-card font-mono text-[11px]"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-ink-muted">
                                    Esp. (cm)
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Espessura da parede #${idx + 1} (cm)`}
                                    value={editThicknessCmText}
                                    onChange={(e) =>
                                      setEditThicknessCmText(e.target.value)
                                    }
                                    className="w-full h-7 px-1.5 rounded border border-outline-base bg-surface-card font-mono text-[11px]"
                                  />
                                </label>
                              </div>
                              {editWallError && (
                                <p className="text-[10px] text-error-text font-medium">
                                  {editWallError}
                                </p>
                              )}
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingWallId(null);
                                    setEditWallError(null);
                                  }}
                                  className="inline-flex items-center gap-1 h-6 px-2 rounded-xs border border-outline-base bg-surface-card text-[10px] text-ink-muted hover:text-ink-primary"
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                  <span>Cancelar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditWall(w)}
                                  className="inline-flex items-center gap-1 h-6 px-2 rounded-xs bg-brand-secondary-medium text-white text-[10px] font-medium"
                                >
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                  <span>Salvar Medida</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
