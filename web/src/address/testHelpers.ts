import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** Fills structured pickup address fields in registration or card edit forms. */
export async function fillStructuredAddress(
  user: UserEvent,
  values: {
    cep?: string;
    logradouro: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    cidade?: string;
    uf?: string;
  },
): Promise<void> {
  if (values.cep) {
    const cep = screen.getByLabelText('CEP');
    await user.clear(cep);
    await user.type(cep, values.cep);
  }
  await user.clear(screen.getByLabelText('Logradouro'));
  await user.type(screen.getByLabelText('Logradouro'), values.logradouro);
  if (values.numero) {
    await user.type(screen.getByLabelText('Número'), values.numero);
  }
  if (values.complemento) {
    await user.type(screen.getByLabelText('Complemento (opcional)'), values.complemento);
  }
  if (values.bairro) {
    await user.type(screen.getByLabelText('Bairro'), values.bairro);
  }
  if (values.cidade) {
    await user.type(screen.getByLabelText('Cidade'), values.cidade);
  }
  if (values.uf) {
    await user.type(screen.getByLabelText('UF'), values.uf);
  }
}