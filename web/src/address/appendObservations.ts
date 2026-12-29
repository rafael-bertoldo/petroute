/** Appends a complement/reference fragment without duplicating text already present. */
export function appendObservationsFragment(existing: string, fragment: string): string {
  const trimmedFragment = fragment.trim();
  if (!trimmedFragment) return existing;
  const trimmedExisting = existing.trim();
  if (!trimmedExisting) return trimmedFragment;
  const haystack = trimmedExisting.toLowerCase();
  const needle = trimmedFragment.toLowerCase();
  if (haystack.includes(needle)) return existing;
  return `${trimmedExisting}\n${trimmedFragment}`;
}