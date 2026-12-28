import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthApiError, fetchSignupAvailability } from '../authSession';
import { useAuth } from '../hooks/AuthProvider';

export default function SignupPage() {
  const { status, signup } = useAuth();
  const navigate = useNavigate();
  const [shopName, setShopName] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<'loading' | 'available' | 'unavailable'>('loading');

  useEffect(() => {
    if (status === 'authenticated') {
      navigate('/agenda', { replace: true });
    }
  }, [status, navigate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available = await fetchSignupAvailability();
      if (cancelled) return;
      setAvailability(available ? 'available' : 'unavailable');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || availability !== 'available') return;
    setError(null);

    const normalizedName = shopName.trim();
    const normalizedEmail = email.trim();
    if (!normalizedName || !normalizedEmail || !password) {
      setError('Preencha nome da loja, e-mail e senha.');
      return;
    }
    if (password.length < 8 || !/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) {
      setError('A senha deve ter no mínimo 8 caracteres, com letra e número.');
      return;
    }

    setSubmitting(true);
    try {
      await signup({
        shopName: normalizedName,
        shopAddress: shopAddress.trim() || null,
        email: normalizedEmail,
        password,
      });
      navigate('/agenda', { replace: true });
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.code === 'SIGNUP_UNAVAILABLE' || err.status === 403) {
          setAvailability('unavailable');
          setError('O cadastro de novas lojas ainda não está disponível.');
        } else if (err.code === 'EMAIL_TAKEN' || err.status === 409) {
          setError('Este e-mail já está em uso.');
        } else if (err.code === 'RATE_LIMITED' || err.status === 429) {
          setError('Muitas tentativas. Tente novamente em alguns minutos.');
        } else if (err.code === 'BAD_REQUEST' || err.status === 400) {
          setError('Verifique os dados informados e tente novamente.');
        } else {
          setError('Não foi possível criar a loja. Tente novamente.');
        }
      } else {
        setError('Não foi possível criar a loja. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (status === 'loading') {
    return (
      <main className="auth-screen" aria-busy="true">
        <div className="auth-card">
          <div className="auth-logo-panel">
            <img
              className="auth-full-logo"
              src="/brand/logo-full-on-light-280.png"
              width={140}
              height={133}
              alt="PetRoute"
            />
          </div>
          <p className="page-description">Carregando sessão...</p>
        </div>
      </main>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to="/agenda" replace />;
  }

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="login-header">
          <div className="auth-logo-panel">
            <img
              className="auth-full-logo"
              src="/brand/logo-full-on-light-280.png"
              width={150}
              height={142}
              alt="PetRoute — rotas inteligentes para pets"
              decoding="async"
            />
          </div>
          <h1>Cadastrar minha loja</h1>
          <p className="page-description">Crie a loja e a conta de administrador na hora.</p>
        </div>

        {availability === 'loading' ? (
          <p className="page-description" role="status">
            Verificando disponibilidade...
          </p>
        ) : null}

        {availability === 'unavailable' ? (
          <div className="auth-unavailable" role="status">
            <p>O cadastro de novas lojas ainda não está disponível.</p>
            <p className="page-description">
              Quando a abertura for liberada, esta página permitirá criar a loja e entrar no painel.
            </p>
            <div className="auth-alt-links">
              <Link to="/login">Já tenho conta — Entrar</Link>
              <Link to="/">Voltar ao início</Link>
            </div>
          </div>
        ) : null}

        {availability === 'available' ? (
          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label htmlFor="signup-shop-name">Nome da loja</label>
              <input
                id="signup-shop-name"
                name="shopName"
                type="text"
                autoComplete="organization"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                disabled={submitting}
                required
                maxLength={120}
              />
            </div>

            <div className="form-field">
              <label htmlFor="signup-shop-address">Endereço da loja (opcional)</label>
              <input
                id="signup-shop-address"
                name="shopAddress"
                type="text"
                autoComplete="street-address"
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                disabled={submitting}
                maxLength={300}
              />
            </div>

            <div className="form-field">
              <label htmlFor="signup-email">E-mail do administrador</label>
              <input
                id="signup-email"
                name="email"
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="signup-password">Senha</label>
              <input
                id="signup-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                required
                minLength={8}
              />
              <p className="field-hint">Mínimo de 8 caracteres, com letra e número.</p>
            </div>

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="primary-button login-submit" disabled={submitting}>
              {submitting ? 'Criando loja...' : 'Criar loja e entrar'}
            </button>

            <p className="auth-alt-links">
              <Link to="/login">Já tenho conta — Entrar</Link>
              <Link to="/">Voltar ao início</Link>
            </p>
          </form>
        ) : null}
      </div>
    </main>
  );
}
