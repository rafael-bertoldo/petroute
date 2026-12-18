/**
 * `PATCH /api/state` as a TanStack mutation (card A7).
 *
 * Same optimistic policy as `useRecordStatusMutation`:
 * - `retry: 0` — never retry a write;
 * - `onMutate` cancels the poll, snapshots `AppState` and flips
 *   `returningToStore` optimistically (only when the list is cached);
 * - `onSuccess` stores the boolean returned by the server;
 * - `onError` restores the exact snapshot, keeping the `ApiError`;
 * - `onSettled` invalidates the list.
 *
 * The `em_servico` side effect of `returningToStore: false` is **not**
 * simulated locally: it is applied by the backend for every
 * `coletado`/`pendente` record and reconciles through realtime invalidation
 * or the 5-minute fallback poll (MOBILE.md §2.4, §3.4, §16). Faking it could
 * show an operational state the
 * server never accepted.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { setReturningToStore } from '../api/records';
import type { ApiError } from '../api/errors';
import type { AppState } from '../api/types';
import { recordsQueryKey } from './recordsQuery';

type ReturningMutationContext = {
  snapshot: AppState;
};

export function useReturningToStoreMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    boolean,
    ApiError,
    boolean,
    ReturningMutationContext | undefined
  >({
    retry: 0,
    mutationFn: (value) => setReturningToStore(value),
    onMutate: async (value) => {
      await queryClient.cancelQueries({ queryKey: recordsQueryKey });

      const snapshot = queryClient.getQueryData<AppState>(recordsQueryKey);
      if (!snapshot) {
        return undefined;
      }

      queryClient.setQueryData<AppState>(recordsQueryKey, {
        ...snapshot,
        returningToStore: value,
      });

      return { snapshot };
    },
    onSuccess: (returningToStore) => {
      queryClient.setQueryData<AppState>(recordsQueryKey, (current) =>
        current ? { ...current, returningToStore } : current,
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
