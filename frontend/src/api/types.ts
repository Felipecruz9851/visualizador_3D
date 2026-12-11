/**
 * Strict TypeScript contracts mirroring `specs/001-visualizador-modelos-3d/contracts/openapi.yaml`.
 */

export type UnidadeMedida = "mm" | "cm" | "m";

export type StatusConciliacao =
  | "ativa"
  | "pendente_revisao"
  | "ausente_no_3d"
  | "ignorada";

export type CategoriaAcabamento =
  | "madeira"
  | "laca"
  | "pintura_eletrostatica"
  | "tecido";

export type BrilhoLaca = "fosco" | "acetinado" | "brilho";

export type TexturaPintura = "lisa" | "microtexturizada";

export type SentidoVeio = "comprimento" | "largura" | "nao_aplica";

export type SentidoTrama = "padrao" | "rotacionado_90";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "DUPLICATE_COD_MODELO"
  | "DUPLICATE_CODIGO_ACABAMENTO"
  | "DUPLICATE_NODE_NAME"
  | "DUPLICATE_SUBCONJUNTO_NOME"
  | "ACABAMENTO_IN_USE"
  | "INVALID_GLB"
  | "GLB_NO_GEOMETRY"
  | "GLB_DRACO_UNSUPPORTED"
  | "INVALID_USDZ"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_STATE_TRANSITION"
  | "INVALID_CATEGORY_ATTRIBUTES"
  | "LOGICAL_PART_CONVERSION_INVALID"
  | "INTERNAL_SERVER_ERROR";

export interface ErrorDetail {
  field?: string;
  reason?: string;
  error_type?: string;
  pecas_vinculadas_count?: number;
}

export interface ErrorResponse {
  error_code: ErrorCode;
  message: string;
  details?: ErrorDetail[];
  timestamp: string;
}

export interface HealthResponse {
  status: "ok";
  database: "ok";
  version: string;
}

export interface ModeloCreateInput {
  cod_modelo: string;
  unidade_medida: UnidadeMedida;
  nome?: string | null;
  descricao?: string | null;
  codigo_produto_externo?: string | null;
  arquivo_glb: File;
}

export interface RegrasAcabamento {
  categorias_permitidas: CategoriaAcabamento[];
  acabamentos_permitidos_ids: string[];
  categorias_banidas: CategoriaAcabamento[];
  acabamentos_banidos_ids: string[];
}

export interface ModeloUpdateRequest {
  cod_modelo?: string;
  nome?: string | null;
  descricao?: string | null;
  codigo_produto_externo?: string | null;
  unidade_medida?: UnidadeMedida;
  regras_acabamento?: RegrasAcabamento | null;
}

export interface VerticePoligono2D {
  x: number;
  z: number;
}

export interface ContornoPoligono {
  versao: 1;
  unidade: "m";
  origem: "centro_base";
  vertices: VerticePoligono2D[];
  arestas_snap_desabilitadas: number[];
}

export interface ContornoPoligonoUpdateRequest {
  vertices: VerticePoligono2D[];
  arestas_snap_desabilitadas?: number[];
}

export interface ModeloResponse {
  id: string;
  cod_modelo: string;
  nome: string | null;
  descricao: string | null;
  codigo_produto_externo: string | null;
  unidade_medida: UnidadeMedida;
  glb_nome_original: string;
  glb_tamanho_bytes: number;
  glb_sha256: string;
  glb_versao: number;
  glb_download_url: string;
  contorno_poligono?: ContornoPoligono | null;
  regras_acabamento?: RegrasAcabamento | null;
  glb_metricas?: GlbMetricas | null;
  tags_otimizacao?: string[];
  total_pecas: number;
  pecas_pendentes_revisao: number;
  pecas_ausentes_no_3d: number;
  created_at: string;
  updated_at: string;
}

export interface GlbMetricas {
  total_triangulos: number;
  total_primitives: number;
  total_meshes: number;
  max_triangulos_mesh: number;
}

export type SalaModo =
  | "livre"
  | "retangular"
  | "em_l"
  | "chanfrada"
  | "personalizada";

export interface ParedeSegmento {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  altura_m: number;
  espessura_m: number;
  snap_habilitado: boolean;
}

export interface SalaConfig {
  modo: SalaModo;
  largura_m: number;
  profundidade_m: number;
  altura_parede_m: number;
  mostrar_paredes: boolean;
  paredes: ParedeSegmento[];
}

export interface SnapConfig {
  habilitado: boolean;
  distancia_m: number;
  auto_alinhar_rotacao: boolean;
  evitar_colisao: boolean;
  passo_rotacao_graus: number;
}

export interface AmbienteItemUpsertInput {
  id?: string | null;
  modelo_id: string;
  rotulo?: string | null;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  rot_y_graus: number;
  travado: boolean;
  ordem_exibicao: number;
}

export interface AmbienteItemResponse {
  id: string;
  ambiente_id: string;
  modelo_id: string;
  rotulo: string | null;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  rot_y_graus: number;
  travado: boolean;
  ordem_exibicao: number;
  created_at: string;
  updated_at: string;
}

export interface AmbienteCreateRequest {
  nome: string;
  descricao?: string | null;
  unidade_exibicao?: UnidadeMedida;
  sala_config?: SalaConfig;
  snap_config?: SnapConfig;
  itens?: AmbienteItemUpsertInput[];
}

export interface AmbienteUpdateRequest {
  nome?: string;
  descricao?: string | null;
  unidade_exibicao?: UnidadeMedida;
}

export interface AmbienteCenaSyncRequest {
  unidade_exibicao?: UnidadeMedida;
  sala_config: SalaConfig;
  snap_config: SnapConfig;
  itens: AmbienteItemUpsertInput[];
}

export interface AmbienteResponse {
  id: string;
  nome: string;
  descricao: string | null;
  unidade_exibicao: UnidadeMedida;
  sala_config: SalaConfig;
  snap_config: SnapConfig;
  total_itens: number;
  created_at: string;
  updated_at: string;
}

export interface AmbienteDetailResponse {
  ambiente: AmbienteResponse;
  itens: AmbienteItemResponse[];
}

export interface AmbienteListResponse {
  items: AmbienteResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ModeloListResponse {
  items: ModeloResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ParametrosVisuais {
  roughness?: number;
  metalness?: number;
  grain_contrast?: number;
}

export interface AcabamentoBaseFields {
  codigo_acabamento: string;
  descricao: string;
  cor_hex: string;
  parametros_visuais?: ParametrosVisuais | null;
  rotacao_padrao_graus?: number;
}

export interface AcabamentoMadeiraCreate extends AcabamentoBaseFields {
  categoria: "madeira";
  codigo_lamina: string;
}

export interface AcabamentoLacaCreate extends AcabamentoBaseFields {
  categoria: "laca";
  cor_codigo: string;
  brilho: BrilhoLaca;
}

export interface AcabamentoPinturaCreate extends AcabamentoBaseFields {
  categoria: "pintura_eletrostatica";
  cor_codigo: string;
  textura: TexturaPintura;
}

export interface AcabamentoTecidoCreate extends AcabamentoBaseFields {
  categoria: "tecido";
  codigo_tecido: string;
}

export type AcabamentoCreateRequest =
  | AcabamentoMadeiraCreate
  | AcabamentoLacaCreate
  | AcabamentoPinturaCreate
  | AcabamentoTecidoCreate;

export interface AcabamentoUpdateRequest {
  codigo_acabamento?: string;
  descricao?: string;
  cor_hex?: string;
  codigo_lamina?: string | null;
  cor_codigo?: string | null;
  brilho?: BrilhoLaca | null;
  textura?: TexturaPintura | null;
  codigo_tecido?: string | null;
  parametros_visuais?: ParametrosVisuais | null;
  rotacao_padrao_graus?: number;
}

export interface MaterialPbrMapAsset {
  url: string;
  mime_type: string;
  width: number;
  height: number;
  color_space: "srgb" | "linear";
  wrap_s: "repeat" | "clamp" | "mirror";
  wrap_t: "repeat" | "clamp" | "mirror";
}

export interface MaterialPbrScalars {
  diffuse_hex?: string | null;
  roughness?: number | null;
  metalness?: number | null;
  clearcoat?: number | null;
  clearcoat_roughness?: number | null;
  ior?: number | null;
  opacity?: number | null;
  emissive_hex?: string | null;
}

export interface MaterialPbrSummary {
  shader_type: string;
  material_name: string;
  tile_width_mm: number;
  tile_height_mm: number;
  default_scale_u: number;
  default_scale_v: number;
  default_rotation_graus: number;
  scalars: MaterialPbrScalars;
  maps: Record<string, MaterialPbrMapAsset>;
  warnings: string[];
}

export interface AcabamentoSummary {
  id: string;
  codigo_acabamento: string;
  categoria: CategoriaAcabamento;
  descricao: string;
  cor_hex: string;
  codigo_lamina: string | null;
  cor_codigo: string | null;
  brilho: BrilhoLaca | null;
  textura: TexturaPintura | null;
  codigo_tecido: string | null;
  parametros_visuais: ParametrosVisuais | null;
  rotacao_padrao_graus?: number;
  possui_material_usdz?: boolean;
  material_usdz_nome_original?: string | null;
  material_usdz_tamanho_bytes?: number | null;
  material_usdz_versao?: number;
  material_preview_url?: string | null;
  material_pbr?: MaterialPbrSummary | null;
}

export interface AcabamentoResponse extends AcabamentoSummary {
  pecas_vinculadas_count: number;
  created_at: string;
  updated_at: string;
}

export interface AcabamentoListResponse {
  items: AcabamentoResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface PecaAtributosUpsertRequest {
  acabamento_id: string;
  sentido_veio?: SentidoVeio | null;
  angulo_veio_graus?: number | null;
  sentido_trama?: SentidoTrama | null;
  escala_textura_u?: number;
  escala_textura_v?: number;
  rotacao_textura_graus?: number;
  usar_projecao_planar?: boolean;
  observacao_visual?: string | null;
}

export interface PecaAtributosResponse {
  id: string;
  peca_id: string;
  acabamento_id: string;
  acabamento: AcabamentoSummary;
  sentido_veio: SentidoVeio | null;
  angulo_veio_graus: number | null;
  sentido_trama: SentidoTrama | null;
  escala_textura_u?: number;
  escala_textura_v?: number;
  rotacao_textura_graus?: number;
  usar_projecao_planar?: boolean;
  observacao_visual: string | null;
  updated_at: string;
}

export interface PecaCreateRequest {
  rotulo_exibicao: string;
  node_name_3d?: string | null;
  subconjunto_id?: string | null;
  codigo_peca_externo?: string | null;
  dim_x?: number;
  dim_y?: number;
  dim_z?: number;
  visivel_padrao?: boolean;
  observacoes?: string | null;
}

export interface PecaUpdateRequest {
  rotulo_exibicao?: string;
  node_name_3d?: string | null;
  subconjunto_id?: string | null;
  codigo_peca_externo?: string | null;
  dim_x?: number;
  dim_y?: number;
  dim_z?: number;
  visivel_padrao?: boolean;
  status_conciliacao?: "ativa" | "ignorada";
  observacoes?: string | null;
}

export interface PecaResponse {
  id: string;
  modelo_id: string;
  subconjunto_id?: string | null;
  subconjunto_nome?: string | null;
  node_name_3d: string | null;
  node_path_3d: string | null;
  rotulo_exibicao: string;
  codigo_peca_externo: string | null;
  dim_x: number;
  dim_y: number;
  dim_z: number;
  tem_material_glb: boolean;
  usa_cor_padrao_cinza: boolean;
  cor_padrao_hex: "#9CA3AF";
  visivel_padrao: boolean;
  status_conciliacao: StatusConciliacao;
  observacoes: string | null;
  ordem_exibicao: number;
  atributos: PecaAtributosResponse | null;
  created_at: string;
  updated_at: string;
}

export interface PecaListResponse {
  items: PecaResponse[];
  total: number;
}

export interface PecaAtributosBatchUpsertRequest {
  peca_ids?: string[];
  subconjunto_ids?: string[];
  acabamento_id: string;
  sentido_veio?: SentidoVeio | null;
  angulo_veio_graus?: number | null;
  sentido_trama?: SentidoTrama | null;
  escala_textura_u?: number;
  escala_textura_v?: number;
  rotacao_textura_graus?: number;
  usar_projecao_planar?: boolean;
  observacao_visual?: string | null;
}

export interface PecaAtributosBatchDeleteRequest {
  peca_ids?: string[];
  subconjunto_ids?: string[];
}

export interface PecaAtributosBatchResponse {
  total_atualizadas: number;
  pecas: PecaResponse[];
}

export interface SubconjuntoCreateRequest {
  nome: string;
  descricao?: string | null;
  peca_ids?: string[];
  regras_acabamento?: RegrasAcabamento | null;
}

export interface SubconjuntoUpdateRequest {
  nome?: string;
  descricao?: string | null;
  peca_ids?: string[];
  regras_acabamento?: RegrasAcabamento | null;
}

export interface SubconjuntoResponse {
  id: string;
  modelo_id: string;
  nome: string;
  descricao: string | null;
  ordem_exibicao: number;
  total_pecas: number;
  peca_ids: string[];
  regras_acabamento?: RegrasAcabamento | null;
  created_at: string;
  updated_at: string;
}

export interface SubconjuntoListResponse {
  items: SubconjuntoResponse[];
  total: number;
}

export interface ModeloComPecasResponse {
  modelo: ModeloResponse;
  pecas: PecaResponse[];
}

export interface ConciliacaoResumo {
  idempotente: boolean;
  versao_anterior: number;
  versao_nova: number;
  glb_sha256: string;
  mantidas: number;
  novas_pendente_revisao: number;
  ausentes_no_3d: number;
  reaparecidas_pendente_revisao: number;
  ignoradas_preservadas: number;
  logicas_preservadas: number;
}

export interface ModeloConciliacaoResponse {
  modelo: ModeloResponse;
  conciliacao: ConciliacaoResumo;
  pecas: PecaResponse[];
}
