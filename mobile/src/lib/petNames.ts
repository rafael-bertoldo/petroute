/**
 * Pet name formatting shared by the driver screens.
 *
 * Mirrors `web/src/status.ts` (`formatPetNames`) so labels read the same on
 * both clients: 1 → "Rex"; 2 → "Rex e Mimi"; 3+ → "Rex, Mimi e Bidu".
 */
export function formatPetNames(pets: string[]): string {
  if (pets.length === 0) return '';
  if (pets.length === 1) return pets[0];
  if (pets.length === 2) return `${pets[0]} e ${pets[1]}`;

  return `${pets.slice(0, -1).join(', ')} e ${pets[pets.length - 1]}`;
}
