import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, buildQueryString } from "./client";
import type {
  AmbienteCenaSyncRequest,
  AmbienteCreateRequest,
  AmbienteDetailResponse,
  AmbienteListResponse,
  AmbienteResponse,
  AmbienteUpdateRequest,
} from "./types";

export interface ListAmbientesParams {
  search?: string;
  limit?: number;
  offset?: number;
}

export const ambientesKeys = {
  all: ["ambientes"] as const,
  lists: () => [...ambientesKeys.all, "list"] as const,
  list: (params?: ListAmbientesParams) =>
    [...ambientesKeys.lists(), params ?? {}] as const,
  details: () => [...ambientesKeys.all, "detail"] as const,
  detail: (ambienteId: string) =>
    [...ambientesKeys.details(), ambienteId] as const,
};

export async function listAmbientes(
  params?: ListAmbientesParams,
): Promise<AmbienteListResponse> {
  const trimmedSearch = params?.search?.trim();
  const query = buildQueryString({
    search: trimmedSearch || undefined,
    limit: params?.limit,
    offset: params?.offset,
  });
  return apiFetch<AmbienteListResponse>(`/api/v1/ambientes${query}`);
}

export async function getAmbiente(
  ambienteId: string,
): Promise<AmbienteDetailResponse> {
  return apiFetch<AmbienteDetailResponse>(`/api/v1/ambientes/${ambienteId}`);
}

export async function createAmbiente(
  data: AmbienteCreateRequest,
): Promise<AmbienteDetailResponse> {
  return apiFetch<AmbienteDetailResponse>("/api/v1/ambientes", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateAmbiente(
  ambienteId: string,
  data: AmbienteUpdateRequest,
): Promise<AmbienteResponse> {
  return apiFetch<AmbienteResponse>(`/api/v1/ambientes/${ambienteId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function saveAmbienteCena(
  ambienteId: string,
  data: AmbienteCenaSyncRequest,
): Promise<AmbienteDetailResponse> {
  return apiFetch<AmbienteDetailResponse>(`/api/v1/ambientes/${ambienteId}/cena`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteAmbiente(ambienteId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/ambientes/${ambienteId}`, {
    method: "DELETE",
  });
}

export function useAmbientesList(params?: ListAmbientesParams) {
  return useQuery({
    queryKey: ambientesKeys.list(params),
    queryFn: () => listAmbientes(params),
  });
}

export function useAmbienteDetail(ambienteId: string | null | undefined) {
  return useQuery({
    queryKey: ambientesKeys.detail(ambienteId ?? ""),
    queryFn: () => getAmbiente(ambienteId!),
    enabled: Boolean(ambienteId),
  });
}

export function useCreateAmbiente() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AmbienteCreateRequest) => createAmbiente(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ambientesKeys.all });
    },
  });
}

export function useUpdateAmbiente() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ambienteId,
      data,
    }: {
      ambienteId: string;
      data: AmbienteUpdateRequest;
    }) => updateAmbiente(ambienteId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ambientesKeys.all });
      void queryClient.invalidateQueries({
        queryKey: ambientesKeys.detail(variables.ambienteId),
      });
    },
  });
}

export function useSaveAmbienteCena() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ambienteId,
      data,
    }: {
      ambienteId: string;
      data: AmbienteCenaSyncRequest;
    }) => saveAmbienteCena(ambienteId, data),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ambientesKeys.all });
      void queryClient.invalidateQueries({
        queryKey: ambientesKeys.detail(variables.ambienteId),
      });
    },
  });
}

export function useDeleteAmbiente() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ambienteId: string) => deleteAmbiente(ambienteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ambientesKeys.all });
    },
  });
}
