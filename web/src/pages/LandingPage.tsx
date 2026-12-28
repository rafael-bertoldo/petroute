import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/AuthProvider';

const FEATURES = [
  {
    title: 'Agenda de coletas',
    description: 'Organize as buscas do dia com horários, tutores, pets e o status de cada cadastro.',
    icon: 'calendar',
  },
  {
    title: 'App do motorista',
    description: 'O motorista vincula o aparelho e atualiza coleta e devolução em tempo real.',
    icon: 'phone',
  },
  {
    title: 'Mapa ao vivo',
    description: 'Acompanhe a rota e a posição do motorista enquanto as coletas estão a caminho.',
    icon: 'map',
  },
  {
    title: 'Taxa de entrega por distância',
    description: 'Configure faixas de taxa de entrega por quilometragem e grave o valor em cada cadastro.',
    icon: 'route',
  },
  {
    title: 'Dashboard',
    description: 'Veja o resumo da semana com volumes de serviço e totais de tele-entrega registrados.',
    icon: 'chart',
  },
] as const;

function FeatureIcon({ name }: { name: (typeof FEATURES)[number]['icon'] }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      );
    case 'phone':
      return (
        <svg {...common}>
          <rect x="7" y="2" width="10" height="20" rx="2" />
          <path d="M11 18h2" />
        </svg>
      );
    case 'map':
      return (
        <svg {...common}>
          <path d="M9 4l6 2 6-2v16l-6 2-6-2-6 2V6l6-2z" />
          <path d="M9 4v16M15 6v16" />
        </svg>
      );
    case 'route':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M8.5 7.5c4 0 3 9 7 9" />
        </svg>
      );
    case 'chart':
      return (
        <svg {...common}>
          <path d="M4 19h16M7 16V9M12 16V5M17 16v-6" />
        </svg>
      );
    default:
      return null;
  }
}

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
        <div className="landing-topbar-inner">
          <Link className="landing-brand" to="/" aria-label="PetRoute — início">
            <img
              className="landing-brand-mark"
              src="/brand/logo-mark-128.png"
              width={44}
              height={44}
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
        </div>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="landing-hero-title">
          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <p className="landing-eyebrow">Para pet shops</p>
              <h1 id="landing-hero-title">Coletas e devoluções sob controle, do balcão à rua</h1>
              <p className="landing-hero-lead">
                PetRoute conecta a recepção e o motorista: agenda do dia, status em tempo real, mapa da rota e
                taxa de entrega por distância — tudo no mesmo fluxo.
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
            <div className="landing-hero-logo-card">
              <img
                className="landing-full-logo"
                src="/brand/logo-full-on-light-280.png"
                width={280}
                height={266}
                alt="PetRoute — rotas inteligentes para pets"
                decoding="async"
              />
            </div>
          </div>
        </section>

        <section className="landing-features" aria-labelledby="landing-features-title">
          <div className="landing-features-inner">
            <h2 id="landing-features-title">Tudo que a loja precisa no dia a dia</h2>
            <p className="landing-features-lead">
              Do agendamento à devolução, com o motorista sincronizado e a recepção no comando.
            </p>
            <ul className="landing-feature-list">
              {FEATURES.map((feature) => (
                <li key={feature.title} className="landing-feature-card">
                  <span className="landing-feature-icon" aria-hidden="true">
                    <FeatureIcon name={feature.icon} />
                  </span>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="landing-closing" aria-labelledby="landing-closing-title">
          <div className="landing-closing-inner">
            <h2 id="landing-closing-title">Pronto para organizar as rotas da sua loja?</h2>
            <p>Crie a conta da loja e entre no painel em poucos minutos.</p>
            <div className="landing-hero-actions">
              <Link className="primary-button landing-cta" to="/cadastro">
                Cadastrar minha loja
              </Link>
              <Link className="secondary-button landing-cta" to="/login">
                Já tenho conta — Entrar
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <p>
            <img
              className="landing-footer-mark"
              src="/brand/logo-mark-128.png"
              width={32}
              height={32}
              alt=""
              decoding="async"
            />
            <span>PetRoute</span>
          </p>
          <p className="landing-footer-note">Rotas inteligentes para pets</p>
        </div>
      </footer>
    </div>
  );
}
