import { createApp } from './app.ts';
import { apiHost, apiPort, assertAuthRuntime } from './config.ts';
import { assertAuthSchema, createDemoPool, PostgresAuthRepository, PostgresRepository } from './postgres.ts';

async function main(): Promise<void> {
  assertAuthRuntime(process.env);
  const pool = createDemoPool(process.env.DATABASE_URL);
  const app = createApp(new PostgresRepository(pool), new PostgresAuthRepository(pool));
  app.addHook('onClose', async () => pool.end());

  try {
    await assertAuthSchema(pool);
    await app.listen({ host: apiHost, port: apiPort });
    console.info('Synthetic V2 API listening on http://127.0.0.1:3002.');
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => void app.close().catch(() => { process.exitCode = 1; }));
    }
  } catch (error) {
    await app.close();
    throw error;
  }
}

main().catch(() => {
  console.error('V2 API startup failed. Check the synthetic mode, fixed loopback settings, and dedicated PostgreSQL migration.');
  process.exitCode = 1;
});
