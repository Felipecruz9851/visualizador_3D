import type {
  AcabamentoSummary,
  CategoriaAcabamento,
  PecaAtributosResponse,
  PecaResponse,
  RegrasAcabamento,
  SubconjuntoResponse,
} from "../../api/types";

export const UNGROUPED_PARTS_GROUP_KEY = "__sem_subconjunto__";

export type EffectiveRuleSource = "subconjunto" | "modelo" | "livre";

export interface EffectiveRuleResolution {
  rule: RegrasAcabamento | null;
  source: EffectiveRuleSource;
}

export interface ConfiguratorMaterialGroup {
  key: string;
  nome: string;
  subconjunto: SubconjuntoResponse | null;
  pecas: PecaResponse[];
}

function dedupe<T>(items: ReadonlyArray<T>): T[] {
  return Array.from(new Set(items));
}

export function isRuleEmpty(rule: RegrasAcabamento | null | undefined): boolean {
  if (!rule) return true;
  return (
    rule.categorias_permitidas.length === 0 &&
    rule.acabamentos_permitidos_ids.length === 0 &&
    rule.categorias_banidas.length === 0 &&
    rule.acabamentos_banidos_ids.length === 0
  );
}

export function normalizeFinishRule(
  rule: RegrasAcabamento | null | undefined,
): RegrasAcabamento | null {
  if (!rule) return null;
  const normalized: RegrasAcabamento = {
    categorias_permitidas: dedupe(rule.categorias_permitidas),
    acabamentos_permitidos_ids: dedupe(rule.acabamentos_permitidos_ids),
    categorias_banidas: dedupe(rule.categorias_banidas),
    acabamentos_banidos_ids: dedupe(rule.acabamentos_banidos_ids),
  };
  return isRuleEmpty(normalized) ? null : normalized;
}

/**
 * Resolves effective finish rule: non-empty subconjunto rule overrides modelo rule;
 * otherwise inherits modelo rule; if both empty, all finishes are allowed.
 */
export function resolveEffectiveFinishRule(
  modeloRule: RegrasAcabamento | null | undefined,
  subconjuntoRule: RegrasAcabamento | null | undefined,
): EffectiveRuleResolution {
  const normSub = normalizeFinishRule(subconjuntoRule);
  if (normSub) {
    return { rule: normSub, source: "subconjunto" };
  }
  const normMod = normalizeFinishRule(modeloRule);
  if (normMod) {
    return { rule: normMod, source: "modelo" };
  }
  return { rule: null, source: "livre" };
}

/**
 * Evaluates whether an acabamento is allowed by a rule following strict specificity precedence:
 * 1. Explicit banned ID -> false
 * 2. Explicit allowed ID -> true
 * 3. Banned category -> false
 * 4. If allow-list (categories or IDs) is non-empty -> category must be in categorias_permitidas
 * 5. Otherwise -> true
 */
export function isAcabamentoAllowedByRule(
  acabamento: Pick<AcabamentoSummary, "id" | "categoria">,
  rule: RegrasAcabamento | null | undefined,
): boolean {
  if (!rule || isRuleEmpty(rule)) {
    return true;
  }

  if (rule.acabamentos_banidos_ids.includes(acabamento.id)) {
    return false;
  }
  if (rule.acabamentos_permitidos_ids.includes(acabamento.id)) {
    return true;
  }
  if (rule.categorias_banidas.includes(acabamento.categoria)) {
    return false;
  }

  const hasAllowList =
    rule.categorias_permitidas.length > 0 ||
    rule.acabamentos_permitidos_ids.length > 0;
  if (hasAllowList) {
    return rule.categorias_permitidas.includes(acabamento.categoria);
  }

  return true;
}

export function filterAllowedAcabamentos<T extends Pick<AcabamentoSummary, "id" | "categoria">>(
  allAcabamentos: ReadonlyArray<T>,
  modeloRule: RegrasAcabamento | null | undefined,
  subconjuntoRule: RegrasAcabamento | null | undefined,
): { allowed: T[]; resolution: EffectiveRuleResolution } {
  const resolution = resolveEffectiveFinishRule(modeloRule, subconjuntoRule);
  const allowed = allAcabamentos.filter((acab) =>
    isAcabamentoAllowedByRule(acab, resolution.rule),
  );
  return { allowed, resolution };
}

/**
 * Groups geometric active parts into Subconjunto groups plus a single consolidated group
 * for all parts outside any subconjunto (`__sem_subconjunto__`).
 */
export function groupPecasForConfigurator(
  pecas: ReadonlyArray<PecaResponse>,
  subconjuntos: ReadonlyArray<SubconjuntoResponse>,
): ConfiguratorMaterialGroup[] {
  const geometricPecas = pecas.filter(
    (p) =>
      p.node_name_3d !== null &&
      p.status_conciliacao !== "ignorada" &&
      p.status_conciliacao !== "ausente_no_3d",
  );

  const subById = new Map<string, SubconjuntoResponse>();
  for (const sub of subconjuntos) {
    subById.set(sub.id, sub);
  }

  const pecasBySubId = new Map<string, PecaResponse[]>();
  const ungroupedPecas: PecaResponse[] = [];

  for (const peca of geometricPecas) {
    if (peca.subconjunto_id) {
      const bucket = pecasBySubId.get(peca.subconjunto_id);
      if (bucket) {
        bucket.push(peca);
      } else {
        pecasBySubId.set(peca.subconjunto_id, [peca]);
      }
    } else {
      ungroupedPecas.push(peca);
    }
  }

  const groups: ConfiguratorMaterialGroup[] = [];
  const orderedSubs = [...subconjuntos].sort(
    (a, b) => a.ordem_exibicao - b.ordem_exibicao || a.nome.localeCompare(b.nome),
  );

  for (const sub of orderedSubs) {
    const members = pecasBySubId.get(sub.id);
    if (members && members.length > 0) {
      groups.push({
        key: sub.id,
        nome: sub.nome,
        subconjunto: sub,
        pecas: members,
      });
      pecasBySubId.delete(sub.id);
    }
  }

  // Fallback for any subconjunto_id present on parts before subconjuntos list loaded
  for (const [subId, members] of pecasBySubId.entries()) {
    groups.push({
      key: subId,
      nome: members[0]?.subconjunto_nome ?? "Subconjunto",
      subconjunto: subById.get(subId) ?? null,
      pecas: members,
    });
  }

  if (ungroupedPecas.length > 0) {
    groups.push({
      key: UNGROUPED_PARTS_GROUP_KEY,
      nome:
        groups.length > 0
          ? "Demais Peças (Sem Subconjunto)"
          : "Todas as Peças",
      subconjunto: null,
      pecas: ungroupedPecas,
    });
  }

  return groups;
}

/**
 * Applies session-level group finish overrides onto cloned PecaResponse objects
 * while strictly preserving each part's existing UV scale, rotation, planar projection,
 * and grain/weave orientation settings.
 */
export function buildEffectivePecasWithOverrides(
  pecas: ReadonlyArray<PecaResponse>,
  materialOverrides: Readonly<Record<string, string>>,
  acabamentosById: ReadonlyMap<string, AcabamentoSummary>,
): PecaResponse[] {
  if (!materialOverrides || Object.keys(materialOverrides).length === 0) {
    return [...pecas];
  }

  return pecas.map((peca) => {
    if (
      peca.node_name_3d === null ||
      peca.status_conciliacao === "ignorada" ||
      peca.status_conciliacao === "ausente_no_3d"
    ) {
      return peca;
    }

    const groupKey = peca.subconjunto_id ?? UNGROUPED_PARTS_GROUP_KEY;
    const overrideAcabId = materialOverrides[groupKey];
    if (!overrideAcabId) {
      return peca;
    }

    const nextAcabamento = acabamentosById.get(overrideAcabId);
    if (!nextAcabamento) {
      return peca;
    }

    const prev = peca.atributos;
    const cat: CategoriaAcabamento = nextAcabamento.categoria;

    const nextAttrs: PecaAtributosResponse = {
      id: prev?.id ?? `session-${peca.id}`,
      peca_id: peca.id,
      acabamento_id: nextAcabamento.id,
      acabamento: nextAcabamento,
      sentido_veio:
        cat === "madeira"
          ? (prev?.sentido_veio ?? "comprimento")
          : (prev?.sentido_veio ?? null),
      angulo_veio_graus: prev?.angulo_veio_graus ?? null,
      sentido_trama:
        cat === "tecido"
          ? (prev?.sentido_trama ?? "padrao")
          : (prev?.sentido_trama ?? null),
      escala_textura_u: prev?.escala_textura_u ?? 1.0,
      escala_textura_v: prev?.escala_textura_v ?? 1.0,
      rotacao_textura_graus: prev?.rotacao_textura_graus ?? 0.0,
      usar_projecao_planar: prev?.usar_projecao_planar ?? false,
      observacao_visual: prev?.observacao_visual ?? null,
      updated_at: prev?.updated_at ?? peca.updated_at,
    };

    return {
      ...peca,
      usa_cor_padrao_cinza: false,
      atributos: nextAttrs,
    };
  });
}
