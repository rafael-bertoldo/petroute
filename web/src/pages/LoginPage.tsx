import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthApiError } from '../authSession';
import { useAuth } from '../hooks/AuthProvider';

type LocationState = {
  from?: { pathname?: string; search?: string; hash?: string };
};

const DEFAULT_AUTHENTICATED_PATH = '/agenda';

function safeFromPath(state: unknown): string {
  if (typeof state !== 'object' || state === null) return DEFAULT_AUTHENTICATED_PATH;
  const from = (state as LocationState).from;
  const pathname = typeof from?.pathname === 'string' ? from.pathname : '';
  if (
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    pathname === '/login' ||
    pathname === '/cadastro' ||
    pathname === '/'
  ) {
    return DEFAULT_AUTHENTICATED_PATH;
  }
  return `${pathname}${from?.search ?? ''}${from?.hash ?? ''}`;
}

export default function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = safeFromPath(location.state);

  useEffect(() => {
    if (status === 'authenticated') {
      navigate(from, { replace: true });
    }
  }, [status, navigate, from]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setError('Informe e-mail e senha.');
      return;
    }

    setSubmitting(true);
    try {
      await login(normalizedEmail, password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.code === 'INVALID_CREDENTIALS' || err.status === 401) {
          setError('E-mail ou senha inválidos.');
        } else if (err.code === 'RATE_LIMITED' || err.status === 429) {
          setError('Muitas tentativas. Tente novamente em alguns minutos.');
        } else {
          setError('Não foi possível entrar. Tente novamente.');
        }
      } else {
        setError('Não foi possível entrar. Tente novamente.');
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
              width={160}
              height={152}
              alt="PetRoute"
            />
          </div>
          <p className="page-description">Carregando sessão...</p>
        </div>
      </main>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={from} replace />;
  }

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="login-header">
          <div className="auth-logo-panel">
            <img
              className="auth-full-logo"
              src="/brand/logo-full-on-light-280.png"
              width={180}
              height={171}
              alt="PetRoute — rotas inteligentes para pets"
              decoding="async"
            />
          </div>
          <h1>Entrar</h1>
          <p className="page-description">Painel da recepção</p>
        </div>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="login-email">E-mail</label>
            <input
              id="login-email"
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
            <label htmlFor="login-password">Senha</label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="primary-button login-submit" disabled={submitting}>
            {submitting ? 'Entrando...' : 'Entrar'}
          </button>

          <p className="auth-alt-links">
            <Link to="/cadastro">Cadastrar minha loja</Link>
            <Link to="/">Voltar ao início</Link>
          </p>
        </form>
      </div>
    </main>
  );
}
