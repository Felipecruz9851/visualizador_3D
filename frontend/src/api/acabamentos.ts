import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, buildQueryString } from "./client";
import type {
  AcabamentoCreateRequest,
  AcabamentoListResponse,
  AcabamentoResponse,
  AcabamentoUpdateRequest,
  CategoriaAcabamento,
} from "./types";

export interface ListAcabamentosParams {
  categoria?: CategoriaAcabamento;
  search?: string;
  limit?: number;
  offset?: number;
}

export const acabamentosKeys = {
  all: ["acabamentos"] as const,
  lists: () => [...acabamentosKeys.all, "list"] as const,
  list: (params?: ListAcabamentosParams) =>
    [...acabamentosKeys.lists(), params ?? {}] as const,
  details: () => [...acabamentosKeys.all, "detail"] as const,
  detail: (acabamentoId: string) =>
    [...acabamentosKeys.details(), acabamentoId] as const,
};

export async function listAcabamentos(
  params?: ListAcabamentosParams,
): Promise<AcabamentoListResponse> {
  const trimmedSearch = params?.search?.trim();
  const query = buildQueryString({
    categoria: params?.categoria,
    search: trimmedSearch || undefined,
    limit: params?.limit,
    offset: params?.offset,
  });
  return apiFetch<AcabamentoListResponse>(`/api/v1/acabamentos${query}`);
}

export async function getAcabamento(
  acabamentoId: string,
): Promise<AcabamentoResponse> {
  return apiFetch<AcabamentoResponse>(`/api/v1/acabamentos/${acabamentoId}`);
}

export async function createAcabamento(
  data: AcabamentoCreateRequest,
): Promise<AcabamentoResponse> {
  return apiFetch<AcabamentoResponse>("/api/v1/acabamentos", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateAcabamento(
  acabamentoId: string,
  data: AcabamentoUpdateRequest,
): Promise<AcabamentoResponse> {
  return apiFetch<AcabamentoResponse>(`/api/v1/acabamentos/${acabamentoId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteAcabamento(acabamentoId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/acabamentos/${acabamentoId}`, {
    method: "DELETE",
  });
}

export function useAcabamentosList(params?: ListAcabamentosParams) {
  return useQuery({
    queryKey: acabamentosKeys.list(params),
    queryFn: () => listAcabamentos(params),
  });
}

export function useAcabamentoDetail(acabamentoId: string | null | undefined) {
  return useQuery({
    queryKey: acabamentosKeys.detail(acabamentoId ?? ""),
    queryFn: () => getAcabamento(acabamentoId!),
    enabled: Boolean(acabamentoId),
  });
}

export function useCreateAcabamento() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AcabamentoCreateRequest) => createAcabamento(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: acabamentosKeys.all });
    },
  });
}

export function useUpdateAcabamento() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      acabamentoId,
      data,
    }: {
      acabamentoId: string;
      data: AcabamentoUpdateRequest;
    }) => updateAcabamento(acabamentoId, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: acabamentosKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["pecas"] });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
    },
  });
}

export function useDeleteAcabamento() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (acabamentoId: string) => deleteAcabamento(acabamentoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: acabamentosKeys.all });
    },
  });
}
