import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, buildQueryString } from "./client";
import type {
  ContornoPoligonoUpdateRequest,
  ModeloComPecasResponse,
  ModeloConciliacaoResponse,
  ModeloCreateInput,
  ModeloListResponse,
  ModeloResponse,
  ModeloUpdateRequest,
} from "./types";

export interface ListModelosParams {
  search?: string;
  limit?: number;
  offset?: number;
}

export interface GetModeloParams {
  incluir_ignoradas?: boolean;
}

export const modelosKeys = {
  all: ["modelos"] as const,
  lists: () => [...modelosKeys.all, "list"] as const,
  list: (params?: ListModelosParams) =>
    [...modelosKeys.lists(), params ?? {}] as const,
  details: () => [...modelosKeys.all, "detail"] as const,
  detail: (modeloId: string, incluirIgnoradas = true) =>
    [...modelosKeys.details(), modeloId, { incluirIgnoradas }] as const,
};

export async function listModelos(
  params?: ListModelosParams,
): Promise<ModeloListResponse> {
  const trimmedSearch = params?.search?.trim();
  const query = buildQueryString({
    search: trimmedSearch || undefined,
    limit: params?.limit,
    offset: params?.offset,
  });
  return apiFetch<ModeloListResponse>(`/api/v1/modelos${query}`);
}

export async function getModelo(
  modeloId: string,
  params?: GetModeloParams,
): Promise<ModeloComPecasResponse> {
  const query = buildQueryString({
    incluir_ignoradas: params?.incluir_ignoradas,
  });
  return apiFetch<ModeloComPecasResponse>(`/api/v1/modelos/${modeloId}${query}`);
}

export async function createModelo(
  input: ModeloCreateInput,
): Promise<ModeloComPecasResponse> {
  const formData = new FormData();
  formData.append("cod_modelo", input.cod_modelo.trim());
  formData.append("unidade_medida", input.unidade_medida);

  const optionalFields: Array<[string, string | null | undefined]> = [
    ["nome", input.nome],
    ["descricao", input.descricao],
    ["codigo_produto_externo", input.codigo_produto_externo],
  ];

  for (const [key, value] of optionalFields) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        formData.append(key, trimmed);
      }
    }
  }

  formData.append("arquivo_glb", input.arquivo_glb);

  return apiFetch<ModeloComPecasResponse>("/api/v1/modelos", {
    method: "POST",
    body: formData,
  });
}

export async function updateModelo(
  modeloId: string,
  data: ModeloUpdateRequest,
): Promise<ModeloResponse> {
  return apiFetch<ModeloResponse>(`/api/v1/modelos/${modeloId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function replaceModeloGlb(
  modeloId: string,
  arquivoGlb: File,
): Promise<ModeloConciliacaoResponse> {
  const formData = new FormData();
  formData.append("arquivo_glb", arquivoGlb);

  return apiFetch<ModeloConciliacaoResponse>(`/api/v1/modelos/${modeloId}/glb`, {
    method: "PUT",
    body: formData,
  });
}

export async function deleteModelo(modeloId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/modelos/${modeloId}`, {
    method: "DELETE",
  });
}

export async function updateModeloContorno(
  modeloId: string,
  data: ContornoPoligonoUpdateRequest,
): Promise<ModeloResponse> {
  return apiFetch<ModeloResponse>(`/api/v1/modelos/${modeloId}/contorno`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteModeloContorno(
  modeloId: string,
): Promise<ModeloResponse> {
  return apiFetch<ModeloResponse>(`/api/v1/modelos/${modeloId}/contorno`, {
    method: "DELETE",
  });
}

export function useModelosList(params?: ListModelosParams) {
  return useQuery({
    queryKey: modelosKeys.list(params),
    queryFn: () => listModelos(params),
  });
}

export function useModeloDetail(
  modeloId: string | null | undefined,
  incluirIgnoradas = true,
) {
  return useQuery({
    queryKey: modelosKeys.detail(modeloId ?? "", incluirIgnoradas),
    queryFn: () =>
      getModelo(modeloId!, { incluir_ignoradas: incluirIgnoradas }),
    enabled: Boolean(modeloId),
  });
}

export function useCreateModelo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ModeloCreateInput) => createModelo(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
    },
  });
}

export function useUpdateModelo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: ModeloUpdateRequest;
    }) => updateModelo(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
    },
  });
}

export function useReplaceModeloGlb() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      arquivoGlb,
    }: {
      modeloId: string;
      arquivoGlb: File;
    }) => replaceModeloGlb(modeloId, arquivoGlb),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
      void queryClient.invalidateQueries({ queryKey: ["pecas"] });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useDeleteModelo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modeloId: string) => deleteModelo(modeloId),
    onSuccess: (_res, modeloId) => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelo", modeloId] });
      void queryClient.invalidateQueries({ queryKey: ["pecas"] });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useUpdateModeloContorno() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: ContornoPoligonoUpdateRequest;
    }) => updateModeloContorno(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
    },
  });
}

export function useDeleteModeloContorno() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modeloId: string) => deleteModeloContorno(modeloId),
    onSuccess: (_res, modeloId) => {
      void queryClient.invalidateQueries({ queryKey: modelosKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelo", modeloId] });
    },
  });
}
