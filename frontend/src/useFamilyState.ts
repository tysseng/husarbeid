import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FamilyState } from "./types";

interface Options {
  sessionKey: string;
  enabled: boolean;
  load: (signal: AbortSignal) => Promise<FamilyState>;
  save: (state: FamilyState) => Promise<void>;
  onError: (message: string) => void;
}

interface Draft {
  sessionKey: string;
  state: FamilyState;
}

export function useFamilyState({ sessionKey, enabled, load, save, onError }: Options) {
  const client = useQueryClient();
  const queryKey = ["family", sessionKey];
  const [draft, setDraft] = useState<Draft | null>(null);
  const currentDraft = draft?.sessionKey === sessionKey ? draft : null;
  const activeSession = useRef(sessionKey);
  activeSession.current = sessionKey;
  const latestDraft = useRef(currentDraft);
  latestDraft.current = currentDraft;
  const lastAttempt = useRef<Draft | null>(null);
  const mutation = useMutation({
    mutationFn: (pending: Draft) => save(pending.state),
    onSuccess: (_result, pending) => {
      if (activeSession.current !== pending.sessionKey) return;
      const savedKey = ["family", pending.sessionKey];
      client.setQueryData(savedKey, pending.state);
      setDraft((current) => current === pending ? null : current);
      void client.invalidateQueries({ queryKey: savedKey });
    },
    onError: (error, pending) => {
      if (activeSession.current === pending.sessionKey) {
        onError(error.message || "Kunne ikke lagre endringen.");
      }
    },
  });
  const isSaving = mutation.isPending && mutation.variables.sessionKey === sessionKey;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => load(signal),
    enabled: enabled && !currentDraft && !isSaving,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  useEffect(() => {
    setDraft((current) => current?.sessionKey === sessionKey ? current : null);
  }, [sessionKey]);

  useEffect(() => {
    if (query.error && query.data) {
      onError(`Kunne ikke oppdatere familien: ${query.error.message}`);
    }
  }, [query.error, query.errorUpdatedAt, query.data, onError]);

  useEffect(() => {
    if (!enabled || !currentDraft || isSaving || lastAttempt.current === currentDraft) return;
    const timer = window.setTimeout(() => {
      lastAttempt.current = currentDraft;
      mutation.mutate(currentDraft);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [enabled, currentDraft, isSaving, mutation.mutate]);

  function updateFamily(update: (current: FamilyState) => FamilyState) {
    const current = latestDraft.current?.state ?? query.data;
    if (!current) throw new Error("Familiedataene er ikke lastet.");
    const next = { sessionKey, state: update(current) };
    latestDraft.current = next;
    setDraft(next);
    void client.cancelQueries({ queryKey });
  }

  function replaceFamily(state: FamilyState) {
    latestDraft.current = null;
    setDraft(null);
    void client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, state);
  }

  return {
    family: currentDraft?.state ?? query.data,
    hasUnsavedChanges: Boolean(currentDraft || isSaving),
    error: query.error,
    retry: query.refetch,
    updateFamily,
    replaceFamily,
  };
}
