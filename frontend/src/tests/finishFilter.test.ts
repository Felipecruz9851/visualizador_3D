import { describe, expect, it } from "vitest";
import type {
  AcabamentoResponse,
  PecaResponse,
  RegrasAcabamento,
  SubconjuntoResponse,
} from "../api/types";
import {
  buildEffectivePecasWithOverrides,
  filterAllowedAcabamentos,
  groupPecasForConfigurator,
  isAcabamentoAllowedByRule,
  isRuleEmpty,
  normalizeFinishRule,
  resolveEffectiveFinishRule,
  UNGROUPED_PARTS_GROUP_KEY,
} from "../three/configurator/finishFilter";

function makeAcabamento(
  id: string,
  codigo: string,
  categoria: AcabamentoResponse["categoria"],
): AcabamentoResponse {
  return {
    id,
    codigo_acabamento: codigo,
    descricao: `Acabamento ${codigo}`,
    categoria,
    cor_hex: "#8B5A2B",
    codigo_lamina: categoria === "madeira" ? "LAM-1" : null,
    cor_codigo: categoria === "laca" || categoria === "pintura_eletrostatica" ? "C-1" : null,
    brilho: categoria === "laca" ? "acetinado" : null,
    textura: categoria === "pintura_eletrostatica" ? "lisa" : null,
    codigo_tecido: categoria === "tecido" ? "TEC-X" : null,
    parametros_visuais: null,
    possui_material_usdz: false,
    material_usdz_nome_original: null,
    material_usdz_tamanho_bytes: null,
    material_usdz_versao: 0,
    material_preview_url: null,
    material_pbr: null,
    pecas_vinculadas_count: 0,
    created_at: "2026-12-08T10:00:00Z",
    updated_at: "2026-12-08T10:00:00Z",
  };
}

function makePeca(
  id: string,
  opts?: {
    subconjuntoId?: string | null;
    escalaU?: number;
    escalaV?: number;
    rotacaoDeg?: number;
    usarPlanar?: boolean;
    status?: PecaResponse["status_conciliacao"];
    logica?: boolean;
  },
): PecaResponse {
  const defaultAcab = makeAcabamento("acab-default", "DEF-01", "madeira");
  return {
    id,
    modelo_id: "mod-1",
    node_name_3d: opts?.logica ? null : `mesh_${id}`,
    node_path_3d: opts?.logica ? null : `Root/mesh_${id}`,
    rotulo_exibicao: `Peça ${id}`,
    codigo_peca_externo: null,
    dim_x: 500,
    dim_y: 400,
    dim_z: 300,
    tem_material_glb: true,
    usa_cor_padrao_cinza: false,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: opts?.status ?? "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    subconjunto_id: opts?.subconjuntoId ?? null,
    subconjunto_nome: opts?.subconjuntoId ? `Sub ${opts.subconjuntoId}` : null,
    created_at: "2026-12-08T10:00:00Z",
    updated_at: "2026-12-08T10:00:00Z",
    atributos: {
      id: `attr-${id}`,
      peca_id: id,
      acabamento_id: defaultAcab.id,
      acabamento: defaultAcab,
      usar_projecao_planar: opts?.usarPlanar ?? true,
      escala_textura_u: opts?.escalaU ?? 1,
      escala_textura_v: opts?.escalaV ?? 1,
      rotacao_textura_graus: opts?.rotacaoDeg ?? 0,
      sentido_veio: "comprimento",
      angulo_veio_graus: 45,
      sentido_trama: null,
      observacao_visual: null,
      updated_at: "2026-12-08T10:00:00Z",
    },
  };
}

describe("finishFilter", () => {
  const acabamentos: AcabamentoResponse[] = [
    makeAcabamento("m1", "MAD-01", "madeira"),
    makeAcabamento("m2", "MAD-02", "madeira"),
    makeAcabamento("l1", "LAC-01", "laca"),
    makeAcabamento("p1", "PIN-01", "pintura_eletrostatica"),
    makeAcabamento("t1", "TEC-01", "tecido"),
  ];

  it("permite todos os acabamentos quando a regra está nula ou em branco", () => {
    expect(isRuleEmpty(null)).toBe(true);
    expect(
      isRuleEmpty({
        categorias_permitidas: [],
        acabamentos_permitidos_ids: [],
        categorias_banidas: [],
        acabamentos_banidos_ids: [],
      }),
    ).toBe(true);
    expect(
      normalizeFinishRule({
        categorias_permitidas: [],
        acabamentos_permitidos_ids: [],
        categorias_banidas: [],
        acabamentos_banidos_ids: [],
      }),
    ).toBeNull();

    const { allowed, resolution } = filterAllowedAcabamentos(
      acabamentos,
      null,
      null,
    );
    expect(resolution.source).toBe("livre");
    expect(allowed).toHaveLength(acabamentos.length);
  });

  it("aplica precedência: banido específico > permitido específico > categoria banida > categoria permitida", () => {
    const rule: RegrasAcabamento = {
      categorias_permitidas: ["madeira"],
      acabamentos_permitidos_ids: ["t1"],
      categorias_banidas: ["tecido"],
      acabamentos_banidos_ids: ["m2"],
    };

    expect(isAcabamentoAllowedByRule(acabamentos[0], rule)).toBe(true);
    expect(isAcabamentoAllowedByRule(acabamentos[1], rule)).toBe(false);
    expect(isAcabamentoAllowedByRule(acabamentos[2], rule)).toBe(false);
    expect(isAcabamentoAllowedByRule(acabamentos[3], rule)).toBe(false);
    expect(isAcabamentoAllowedByRule(acabamentos[4], rule)).toBe(true);
  });

  it("subconjunto vazio herda regra do modelo e subconjunto não vazio sobrescreve", () => {
    const modelRule: RegrasAcabamento = {
      categorias_permitidas: ["madeira"],
      acabamentos_permitidos_ids: [],
      categorias_banidas: [],
      acabamentos_banidos_ids: [],
    };
    const subRule: RegrasAcabamento = {
      categorias_permitidas: ["laca"],
      acabamentos_permitidos_ids: [],
      categorias_banidas: [],
      acabamentos_banidos_ids: [],
    };

    const inherited = resolveEffectiveFinishRule(modelRule, null);
    expect(inherited.source).toBe("modelo");
    expect(
      filterAllowedAcabamentos(acabamentos, modelRule, null).allowed.map(
        (a) => a.id,
      ),
    ).toEqual(["m1", "m2"]);

    const overridden = resolveEffectiveFinishRule(modelRule, subRule);
    expect(overridden.source).toBe("subconjunto");
    expect(
      filterAllowedAcabamentos(acabamentos, modelRule, subRule).allowed.map(
        (a) => a.id,
      ),
    ).toEqual(["l1"]);
  });

  it("agrupa peças ativas por subconjunto e consolida peças fora de subconjunto", () => {
    const subconjuntos: SubconjuntoResponse[] = [
      {
        id: "sub-tampo",
        modelo_id: "mod-1",
        nome: "Tampo",
        descricao: null,
        ordem_exibicao: 1,
        total_pecas: 1,
        peca_ids: ["p1"],
        regras_acabamento: null,
        created_at: "2026-12-08T10:00:00Z",
        updated_at: "2026-12-08T10:00:00Z",
      },
    ];

    const pecas: PecaResponse[] = [
      makePeca("p1", { subconjuntoId: "sub-tampo" }),
      makePeca("p2", { subconjuntoId: null, escalaU: 2.5, rotacaoDeg: 90 }),
      makePeca("p3", { subconjuntoId: null, escalaU: 0.75, rotacaoDeg: 180 }),
      makePeca("p4-ignored", { status: "ignorada" }),
      makePeca("p5-logical", { logica: true }),
    ];

    const groups = groupPecasForConfigurator(pecas, subconjuntos);
    expect(groups).toHaveLength(2);
    expect(groups[0].key).toBe("sub-tampo");
    expect(groups[0].pecas.map((p) => p.id)).toEqual(["p1"]);
    expect(groups[1].key).toBe(UNGROUPED_PARTS_GROUP_KEY);
    expect(groups[1].nome).toBe("Demais Peças (Sem Subconjunto)");
    expect(groups[1].pecas.map((p) => p.id)).toEqual(["p2", "p3"]);
  });

  it("aplica override de sessão em todas as peças do grupo preservando escala e rotação UV originais", () => {
    const pecas: PecaResponse[] = [
      makePeca("p1", {
        subconjuntoId: "sub-tampo",
        escalaU: 3,
        escalaV: 4,
        rotacaoDeg: 30,
        usarPlanar: false,
      }),
      makePeca("p2", {
        subconjuntoId: null,
        escalaU: 2.5,
        escalaV: 1.5,
        rotacaoDeg: 90,
        usarPlanar: true,
      }),
      makePeca("p3", {
        subconjuntoId: null,
        escalaU: 0.75,
        escalaV: 0.5,
        rotacaoDeg: 180,
        usarPlanar: false,
      }),
    ];

    const acabamentosById = new Map(acabamentos.map((a) => [a.id, a]));

    const effective = buildEffectivePecasWithOverrides(
      pecas,
      {
        [UNGROUPED_PARTS_GROUP_KEY]: "l1",
      },
      acabamentosById,
    );

    expect(effective[0].atributos?.acabamento_id).toBe("acab-default");
    expect(effective[1].atributos?.acabamento_id).toBe("l1");
    expect(effective[1].atributos?.acabamento.codigo_acabamento).toBe("LAC-01");
    expect(effective[2].atributos?.acabamento_id).toBe("l1");
    expect(effective[2].atributos?.acabamento.categoria).toBe("laca");

    expect(effective[1].atributos?.escala_textura_u).toBe(2.5);
    expect(effective[1].atributos?.escala_textura_v).toBe(1.5);
    expect(effective[1].atributos?.rotacao_textura_graus).toBe(90);
    expect(effective[1].atributos?.usar_projecao_planar).toBe(true);

    expect(effective[2].atributos?.escala_textura_u).toBe(0.75);
    expect(effective[2].atributos?.escala_textura_v).toBe(0.5);
    expect(effective[2].atributos?.rotacao_textura_graus).toBe(180);
    expect(effective[2].atributos?.usar_projecao_planar).toBe(false);
    expect(effective[2].atributos?.angulo_veio_graus).toBe(45);

    expect(pecas[1].atributos?.acabamento_id).toBe("acab-default");
    expect(pecas[2].atributos?.acabamento_id).toBe("acab-default");
  });
});
