import { useState } from 'react';
import AddressFieldsGroup from '../address/AddressFieldsGroup';
import { EMPTY_ADDRESS_FIELDS } from '../address/types';
import type { AddressFieldValues } from '../address/types';
import { composeAddress } from '../address/composeAddress';
import ThemeToggle from '../components/ThemeToggle';
import { applyTheme, getInitialTheme, type Theme } from '../theme';

/**
 * DEV-only harness for manual CEP UI checks (screenshots).
 * Not linked from production navigation; only mounted when import.meta.env.DEV.
 */
export default function CepAddressDemoPage() {
  const [fields, setFields] = useState<AddressFieldValues>(EMPTY_ADDRESS_FIELDS);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const composed = composeAddress(fields);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    applyTheme(nextTheme, true);
  };

  return (
    <div className="app-shell" style={{ minHeight: '100vh', padding: '1.5rem' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.25rem' }}>Demo CEP (dev)</h1>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </header>
      <form className="record-form" onSubmit={(event) => event.preventDefault()} noValidate>
        <section className="form-section" aria-labelledby="demo-address-title">
          <h2 className="form-section-title" id="demo-address-title">
            Tutor e endereço
          </h2>
          <AddressFieldsGroup idPrefix="demo" fields={fields} onFieldsChange={setFields} />
        </section>
        <p className="field-hint" data-testid="composed-address">
          Composto: {composed || '(vazio)'}
        </p>
      </form>
    </div>
  );
}
