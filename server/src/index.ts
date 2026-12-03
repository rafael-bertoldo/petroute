import { app } from './app';
import { ensureRecordsFile } from './store';

const PORT = Number(process.env.PORT ?? 3001);

async function start(): Promise<void> {
  await ensureRecordsFile();
  app.listen(PORT, () => {
    console.log(`API PetRoute rodando em http://localhost:${PORT}`);
  });
}

start().catch((error: unknown) => {
  console.error('Falha ao iniciar a API PetRoute:', error);
  process.exitCode = 1;
});
