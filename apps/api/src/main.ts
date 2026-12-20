import { createApp } from './app.ts';
import { apiHost, apiPort, assertAuthRuntime } from './config.ts';
import { PostgresHrRepository } from './hr/postgres.ts';
import { assertRuntimeSchema, createDemoPool, PostgresAuthRepository, PostgresRepository } from './postgres.ts';

async function main(): Promise<void> {
  assertAuthRuntime(process.env);
  const pool = createDemoPool(process.env.DATABASE_URL);
  const app = createApp(new PostgresRepository(pool), new PostgresAuthRepository(pool), { hr: new PostgresHrRepository(pool) });
  app.addHook('onClose', async () => pool.end());

  try {
    await assertRuntimeSchema(pool);
    await app.listen({ host: apiHost, port: apiPort });
    console.info(`Synthetic V4 API listening on http://${apiHost}:${apiPort}.`);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => void app.close().catch(() => { process.exitCode = 1; }));
    }
  } catch (error) {
    await app.close();
    throw error;
  }
}

main().catch((error: unknown) => {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EADDRINUSE') {
    console.error(`V4 API startup failed. ${apiHost}:${apiPort} is already in use.`);
  } else {
    console.error('V4 API startup failed. Check the synthetic mode, fixed loopback settings, and dedicated PostgreSQL migration.');
  }
  process.exitCode = 1;
});
