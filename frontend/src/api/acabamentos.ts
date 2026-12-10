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

export async function uploadAcabamentoMaterialUsdz(
  acabamentoId: string,
  file: File,
  atualizarCorHex = false,
): Promise<AcabamentoResponse> {
  const formData = new FormData();
  formData.append("arquivo_usdz", file);
  formData.append("atualizar_cor_hex", atualizarCorHex ? "true" : "false");
  return apiFetch<AcabamentoResponse>(
    `/api/v1/acabamentos/${acabamentoId}/material-usdz`,
    {
      method: "PUT",
      body: formData,
    },
  );
}

export async function deleteAcabamentoMaterialUsdz(
  acabamentoId: string,
): Promise<AcabamentoResponse> {
  return apiFetch<AcabamentoResponse>(
    `/api/v1/acabamentos/${acabamentoId}/material-usdz`,
    {
      method: "DELETE",
    },
  );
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
      void queryClient.invalidateQueries({ queryKey: ["modelo"] });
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

export function useUploadAcabamentoMaterialUsdz() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      acabamentoId,
      file,
      atualizarCorHex = false,
    }: {
      acabamentoId: string;
      file: File;
      atualizarCorHex?: boolean;
    }) => uploadAcabamentoMaterialUsdz(acabamentoId, file, atualizarCorHex),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: acabamentosKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["pecas"] });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({ queryKey: ["modelo"] });
    },
  });
}

export function useDeleteAcabamentoMaterialUsdz() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (acabamentoId: string) =>
      deleteAcabamentoMaterialUsdz(acabamentoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: acabamentosKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["pecas"] });
      void queryClient.invalidateQueries({ queryKey: ["modelos"] });
      void queryClient.invalidateQueries({ queryKey: ["modelo"] });
    },
  });
}
