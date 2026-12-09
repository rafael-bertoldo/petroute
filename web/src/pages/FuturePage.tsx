import { CompassIcon } from '../components/icons';

export default function FuturePage() {
  return (
    <section className="future-page" aria-labelledby="future-title">
      <div className="future-page-content">
        <CompassIcon className="future-compass" />
        <h1 id="future-title">Em breve</h1>
        <p>Novo módulo em construção.</p>
      </div>
    </section>
  );
}
