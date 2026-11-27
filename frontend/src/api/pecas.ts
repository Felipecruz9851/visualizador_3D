import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, buildQueryString } from "./client";
import type {
  PecaAtributosBatchDeleteRequest,
  PecaAtributosBatchResponse,
  PecaAtributosBatchUpsertRequest,
  PecaAtributosUpsertRequest,
  PecaCreateRequest,
  PecaListResponse,
  PecaResponse,
  PecaUpdateRequest,
  StatusConciliacao,
  SubconjuntoCreateRequest,
  SubconjuntoListResponse,
  SubconjuntoResponse,
  SubconjuntoUpdateRequest,
} from "./types";

export interface ListModeloPecasParams {
  status?: StatusConciliacao;
  search?: string;
  incluir_ignoradas?: boolean;
  subconjunto_id?: string;
}

export const pecasKeys = {
  all: ["pecas"] as const,
  byModelo: (modeloId: string) => [...pecasKeys.all, "modelo", modeloId] as const,
  list: (modeloId: string, params?: ListModeloPecasParams) =>
    [...pecasKeys.byModelo(modeloId), "list", params ?? {}] as const,
  detail: (pecaId: string) => [...pecasKeys.all, "detail", pecaId] as const,
  subconjuntos: (modeloId: string) =>
    [...pecasKeys.byModelo(modeloId), "subconjuntos"] as const,
};

export async function listModeloPecas(
  modeloId: string,
  params?: ListModeloPecasParams,
): Promise<PecaListResponse> {
  const trimmedSearch = params?.search?.trim();
  const query = buildQueryString({
    status: params?.status,
    search: trimmedSearch || undefined,
    incluir_ignoradas: params?.incluir_ignoradas,
    subconjunto_id: params?.subconjunto_id,
  });
  return apiFetch<PecaListResponse>(`/api/v1/modelos/${modeloId}/pecas${query}`);
}

export async function createModeloPeca(
  modeloId: string,
  data: PecaCreateRequest,
): Promise<PecaResponse> {
  return apiFetch<PecaResponse>(`/api/v1/modelos/${modeloId}/pecas`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getPeca(pecaId: string): Promise<PecaResponse> {
  return apiFetch<PecaResponse>(`/api/v1/pecas/${pecaId}`);
}

export async function updatePeca(
  pecaId: string,
  data: PecaUpdateRequest,
): Promise<PecaResponse> {
  return apiFetch<PecaResponse>(`/api/v1/pecas/${pecaId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deletePeca(pecaId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/pecas/${pecaId}`, {
    method: "DELETE",
  });
}

export async function upsertPecaAtributos(
  pecaId: string,
  data: PecaAtributosUpsertRequest,
): Promise<PecaResponse> {
  return apiFetch<PecaResponse>(`/api/v1/pecas/${pecaId}/atributos`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deletePecaAtributos(
  pecaId: string,
): Promise<PecaResponse> {
  return apiFetch<PecaResponse>(`/api/v1/pecas/${pecaId}/atributos`, {
    method: "DELETE",
  });
}

export async function listModeloSubconjuntos(
  modeloId: string,
): Promise<SubconjuntoListResponse> {
  return apiFetch<SubconjuntoListResponse>(
    `/api/v1/modelos/${modeloId}/subconjuntos`,
  );
}

export async function createModeloSubconjunto(
  modeloId: string,
  data: SubconjuntoCreateRequest,
): Promise<SubconjuntoResponse> {
  return apiFetch<SubconjuntoResponse>(
    `/api/v1/modelos/${modeloId}/subconjuntos`,
    {
      method: "POST",
      body: JSON.stringify(data),
    },
  );
}

export async function updateSubconjunto(
  subconjuntoId: string,
  data: SubconjuntoUpdateRequest,
): Promise<SubconjuntoResponse> {
  return apiFetch<SubconjuntoResponse>(`/api/v1/subconjuntos/${subconjuntoId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteSubconjunto(subconjuntoId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/subconjuntos/${subconjuntoId}`, {
    method: "DELETE",
  });
}

export async function batchUpsertPecaAtributos(
  modeloId: string,
  data: PecaAtributosBatchUpsertRequest,
): Promise<PecaAtributosBatchResponse> {
  return apiFetch<PecaAtributosBatchResponse>(
    `/api/v1/modelos/${modeloId}/pecas/atributos/lote`,
    {
      method: "PUT",
      body: JSON.stringify(data),
    },
  );
}

export async function batchDeletePecaAtributos(
  modeloId: string,
  data: PecaAtributosBatchDeleteRequest,
): Promise<PecaAtributosBatchResponse> {
  return apiFetch<PecaAtributosBatchResponse>(
    `/api/v1/modelos/${modeloId}/pecas/atributos/lote/remover`,
    {
      method: "POST",
      body: JSON.stringify(data),
    },
  );
}

export function useModeloPecas(
  modeloId: string | null | undefined,
  params?: ListModeloPecasParams,
) {
  return useQuery({
    queryKey: pecasKeys.list(modeloId ?? "", params),
    queryFn: () => listModeloPecas(modeloId!, params),
    enabled: Boolean(modeloId),
  });
}

export function usePecaDetail(pecaId: string | null | undefined) {
  return useQuery({
    queryKey: pecasKeys.detail(pecaId ?? ""),
    queryFn: () => getPeca(pecaId!),
    enabled: Boolean(pecaId),
  });
}

export function useModeloSubconjuntos(
  modeloId: string | null | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: pecasKeys.subconjuntos(modeloId ?? ""),
    queryFn: () => listModeloSubconjuntos(modeloId!),
    enabled: Boolean(modeloId) && enabled,
  });
}

export function useCreateModeloPeca() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: PecaCreateRequest;
    }) => createModeloPeca(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
    },
  });
}

export function useUpdatePeca() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      pecaId,
      data,
    }: {
      pecaId: string;
      data: PecaUpdateRequest;
    }) => updatePeca(pecaId, data),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", res.modelo_id],
      });
    },
  });
}

export function useDeletePeca() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pecaId: string) => deletePeca(pecaId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useUpsertPecaAtributos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      pecaId,
      data,
    }: {
      pecaId: string;
      data: PecaAtributosUpsertRequest;
    }) => upsertPecaAtributos(pecaId, data),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", res.modelo_id],
      });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useDeletePecaAtributos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pecaId: string) => deletePecaAtributos(pecaId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", res.modelo_id],
      });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useCreateModeloSubconjunto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: SubconjuntoCreateRequest;
    }) => createModeloSubconjunto(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
    },
  });
}

export function useUpdateSubconjunto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      subconjuntoId,
      data,
    }: {
      subconjuntoId: string;
      data: SubconjuntoUpdateRequest;
    }) => updateSubconjunto(subconjuntoId, data),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", res.modelo_id],
      });
    },
  });
}

export function useDeleteSubconjunto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (subconjuntoId: string) => deleteSubconjunto(subconjuntoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
    },
  });
}

export function useBatchUpsertPecaAtributos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: PecaAtributosBatchUpsertRequest;
    }) => batchUpsertPecaAtributos(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}

export function useBatchDeletePecaAtributos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      modeloId,
      data,
    }: {
      modeloId: string;
      data: PecaAtributosBatchDeleteRequest;
    }) => batchDeletePecaAtributos(modeloId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({
        queryKey: ["modelo", variables.modeloId],
      });
      void queryClient.invalidateQueries({ queryKey: ["acabamentos"] });
    },
  });
}
