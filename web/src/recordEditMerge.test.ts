import { describe, expect, it } from 'vitest';
import { mergeRecordEditField } from './recordEditMerge';

describe('PetRecordCard server update merging', () => {
  it('updates clean fields while preserving dirty local values', () => {
    expect(mergeRecordEditField('Minha edição', 'Servidor novo', true)).toBe('Minha edição');
    expect(mergeRecordEditField('Local limpo', 'Servidor novo', false)).toBe('Servidor novo');
  });

  it('preserves dirty pet arrays instead of replacing them', () => {
    const localPets = ['Rex editado'];
    expect(mergeRecordEditField(localPets, ['Rex servidor'], true)).toBe(localPets);
  });
});
