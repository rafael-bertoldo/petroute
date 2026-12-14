import { formatPetNames } from './petNames';

describe('formatPetNames', () => {
  it('returns an empty string when there are no pets', () => {
    expect(formatPetNames([])).toBe('');
  });

  it('returns a single pet unchanged', () => {
    expect(formatPetNames(['Rex'])).toBe('Rex');
  });

  it('joins two pets with "e"', () => {
    expect(formatPetNames(['Rex', 'Mimi'])).toBe('Rex e Mimi');
  });

  it('joins three or more pets with commas and a final "e"', () => {
    expect(formatPetNames(['Rex', 'Mimi', 'Bidu'])).toBe('Rex, Mimi e Bidu');
    expect(formatPetNames(['Rex', 'Mimi', 'Bidu', 'Luna'])).toBe(
      'Rex, Mimi, Bidu e Luna',
    );
  });
});
