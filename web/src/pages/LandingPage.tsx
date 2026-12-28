import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/AuthProvider';

const FEATURES = [
  {
    title: 'Agenda de coletas',
    description: 'Organize as buscas do dia com horários, tutores, pets e status de cada cadastro.',
  },
  {
    title: 'App do motorista',
    description: 'O motorista vincula o aparelho e atualiza coleta e devolução em tempo real.',
  },
  {
    title: 'Mapa ao vivo',
    description: 'Acompanhe a rota e a posição do motorista enquanto as coletas estão a caminho.',
  },
  {
    title: 'Taxa de entrega por distância',
    description: 'Configure faixas de tele por quilometragem e grave o valor em cada cadastro.',
  },
  {
    title: 'Dashboard',
    description: 'Veja o resumo da semana com volumes de serviço e totais de tele já registrados.',
  },
] as const;

export default function LandingPage() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <main className="auth-loading" aria-busy="true">
        <p>Carregando...</p>
      </main>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to="/agenda" replace />;
  }

  return (
    <div className="landing-page">
      <header className="landing-topbar">
        <Link className="landing-brand" to="/" aria-label="PetRoute — início">
          <img
            className="landing-brand-mark"
            src="/brand/logo-mark-128.png"
            width={40}
            height={40}
            alt=""
            decoding="async"
          />
          <span className="landing-brand-name">PetRoute</span>
        </Link>
        <nav className="landing-topbar-actions" aria-label="Acesso">
          <Link className="secondary-button landing-link-button" to="/login">
            Entrar
          </Link>
          <Link className="primary-button landing-link-button landing-link-button--signup" to="/cadastro">
            Cadastrar minha loja
          </Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="landing-hero-title">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">Rotas inteligentes para pets</p>
            <h1 id="landing-hero-title">
              <span className="landing-hero-brand">PetRoute</span>
            </h1>
            <p className="landing-hero-lead">
              Painel da recepção e app do motorista para pet shops organizarem coletas, devoluções e a rota do dia.
            </p>
            <div className="landing-hero-actions">
              <Link className="primary-button landing-cta" to="/cadastro">
                Cadastrar minha loja
              </Link>
              <Link className="secondary-button landing-cta" to="/login">
                Entrar
              </Link>
            </div>
          </div>
        </section>

        <section className="landing-features" aria-labelledby="landing-features-title">
          <div className="landing-features-inner">
            <h2 id="landing-features-title">O que o PetRoute faz</h2>
            <p className="landing-features-lead">
              Recursos já disponíveis no produto para a rotina da loja e do motorista.
            </p>
            <ul className="landing-feature-list">
              {FEATURES.map((feature) => (
                <li key={feature.title} className="landing-feature-item">
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <p>
          <img
            className="landing-footer-mark"
            src="/brand/logo-mark-128.png"
            width={28}
            height={28}
            alt=""
            decoding="async"
          />
          <span>PetRoute</span>
        </p>
        <p className="landing-footer-note">Rotas inteligentes para pets</p>
      </footer>
    </div>
  );
}
