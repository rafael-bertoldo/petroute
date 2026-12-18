import { recordsQueryKey, recordsQueryOptions } from './recordsQuery';

describe('recordsQueryOptions', () => {
  it('uses a stable global key for the single list endpoint', () => {
    expect(recordsQueryKey).toEqual(['records']);
    expect(recordsQueryOptions.queryKey).toEqual(recordsQueryKey);
  });

  it('falls back to polling every 5 minutes and only while the app is active', () => {
    expect(recordsQueryOptions.refetchInterval).toBe(300000);
    expect(recordsQueryOptions.refetchIntervalInBackground).toBe(false);
  });

  it('retries transient failures twice', () => {
    expect(recordsQueryOptions.retry).toBe(2);
  });

  it('keeps the previous list while refetching', () => {
    expect(typeof recordsQueryOptions.placeholderData).toBe('function');

    const previous = { items: [], returningToStore: false };
    if (typeof recordsQueryOptions.placeholderData === 'function') {
      const keepPrevious = recordsQueryOptions.placeholderData as (
        data: typeof previous | undefined,
      ) => typeof previous | undefined;
      expect(keepPrevious(previous)).toBe(previous);
    }
  });
});
