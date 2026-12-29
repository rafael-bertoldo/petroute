import { describe, expect, it } from 'vitest';
import { appendObservationsFragment } from './appendObservations';

describe('appendObservationsFragment', () => {
  it('appends when fragment is new', () => {
    expect(appendObservationsFragment('Portão azul', 'apto 302')).toBe('Portão azul\napto 302');
  });

  it('does not duplicate an existing fragment', () => {
    expect(appendObservationsFragment('Portão azul\napto 302', 'apto 302')).toBe('Portão azul\napto 302');
  });
});