/**
 * `PATCH /api/records/:id` as a TanStack mutation (card A7).
 *
 * Policy:
 * - `retry: 0` — a write is never retried automatically; the driver decides.
 * - `onMutate` cancels the list refetch, snapshots the whole `AppState` and
 *   applies the intended statuses optimistically. With no cached list there is
 *   nothing to show, so no optimistic write happens.
 * - `onSuccess` replaces the item with the authoritative record returned by
 *   the API (`{ record }`), so the UI does not wait for the next poll.
 * - `onError` restores the exact snapshot (`ApiError` stays on the mutation
 *   for the screen to render, including `fields`).
 * - `onSettled` invalidates `recordsQueryKey` so realtime/refetch or the
 *   5-minute fallback reconciles any server-side side effect (`serviceStatus`,
 *   transition rejection, ...).
 *
 * The backend owns transition validity: this hook never rejects a transition
 * locally, it only mirrors the documented `serviceStatus` clearing rule.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { updateRecordStatus } from '../api/records';
import type { ApiError } from '../api/errors';
import type { AppState, PetRecord, RecordStatusPatch } from '../api/types';
import { recordsQueryKey } from './recordsQuery';

export type RecordStatusMutationVariables = {
  id: string;
  patch: RecordStatusPatch;
};

type StatusMutationContext = {
  snapshot: AppState;
};

/**
 * Applies the optimistic status change to one record.
 *
 * Mirrors MOBILE.md §2.3/§3.4: setting the return to `a_caminho` or `entregue`
 * clears `serviceStatus`. `em_servico` is never computed here — only
 * `PATCH /api/state { returningToStore: false }` can set it. `completed` is a
 * derived read-only field, recomputed so the cached record stays coherent.
 */
export function applyRecordStatusPatch(
  record: PetRecord,
  patch: RecordStatusPatch,
): PetRecord {
  const pickupStatus = patch.pickupStatus ?? record.pickupStatus;
  const returnStatus = patch.returnStatus ?? record.returnStatus;
  const clearsService =
    patch.returnStatus === 'a_caminho' || patch.returnStatus === 'entregue';

  return {
    ...record,
    pickupStatus,
    returnStatus,
    serviceStatus: clearsService ? null : record.serviceStatus,
    completed: pickupStatus === 'coletado' && returnStatus === 'entregue',
  };
}

export function useRecordStatusMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    PetRecord,
    ApiError,
    RecordStatusMutationVariables,
    StatusMutationContext | undefined
  >({
    retry: 0,
    mutationFn: ({ id, patch }) => updateRecordStatus(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: recordsQueryKey });

      const snapshot = queryClient.getQueryData<AppState>(recordsQueryKey);
      if (!snapshot) {
        // Nothing cached yet: there is no UI showing a stale status to patch.
        return undefined;
      }

      queryClient.setQueryData<AppState>(recordsQueryKey, {
        ...snapshot,
        items: snapshot.items.map((item) =>
          item.id === id ? applyRecordStatusPatch(item, patch) : item,
        ),
      });

      return { snapshot };
    },
    onSuccess: (record) => {
      queryClient.setQueryData<AppState>(recordsQueryKey, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === record.id ? record : item,
              ),
            }
          : current,
      );
    },
    onError: (_error, _variables, context) => {
      if (context) {
        queryClient.setQueryData<AppState>(recordsQueryKey, context.snapshot);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: recordsQueryKey });
    },
  });
}
