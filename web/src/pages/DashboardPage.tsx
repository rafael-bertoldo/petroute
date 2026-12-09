import { Link } from 'react-router-dom';
import { DashboardIcon } from '../components/icons';

export default function DashboardPage() {
  return (
    <section className="page">
      <h1>Dashboard do dia</h1>
      <p className="page-description">Visão geral operacional do dia.</p>

      <section className="dashboard-placeholder" aria-labelledby="dashboard-placeholder-title">
        <DashboardIcon className="dashboard-placeholder-icon" />
        <h2 id="dashboard-placeholder-title">Resumo do dia em preparação</h2>
        <p>
          Os indicadores operacionais do dia serão exibidos aqui em breve. Nenhum dado é
          simulado nesta etapa.
        </p>
        <p>
          Enquanto isso, consulte os cadastros na <Link to="/pets-do-dia">página Pets do dia</Link> ou na{' '}
          <Link to="/agenda">Agenda</Link>.
        </p>
      </section>
    </section>
  );
}
