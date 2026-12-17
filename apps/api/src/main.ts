import { createApp } from './app.ts';
import { assertSyntheticDemo } from './config.ts';
import { createDemoPool, PostgresRepository } from './postgres.ts';
import { MemoryRepository } from './repository.ts';

async function main() {
  assertSyntheticDemo(process.env);
  const storage = process.env.DAWAM_STORAGE;
  if (storage !== 'memory' && storage !== 'postgres') {
    throw new Error('Select DAWAM_STORAGE=memory or DAWAM_STORAGE=postgres explicitly.');
  }
  const port = Number(process.env.PORT ?? '3001');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Use a valid TCP port.');

  const origins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    new URL('http://localhost:' + port).origin,
    new URL('http://127.0.0.1:' + port).origin,
  ];
  if (process.env.DAWAM_WEB_ORIGIN) origins.push(process.env.DAWAM_WEB_ORIGIN);
  const pool = storage === 'postgres' ? createDemoPool(process.env.DATABASE_URL) : undefined;
  const app = createApp(pool ? new PostgresRepository(pool) : new MemoryRepository(), origins);
  if (pool) {
    pool.on('error', () => console.error('Local demo PostgreSQL connection failed.'));
    app.addHook('onClose', async () => pool.end());
  }

  try {
    if (pool) await pool.query('SELECT id FROM dawam_demo.companies LIMIT 1');
    const address = await app.listen({ host: '127.0.0.1', port });
    console.info('Synthetic demo API listening at ' + address + ' (' + (pool ? 'local PostgreSQL' : 'volatile memory') + ').');
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => void app.close().catch(() => { process.exitCode = 1; }));
    }
  } catch {
    await app.close();
    throw new Error('Demo API startup failed. Check the loopback port and, for PostgreSQL, run the local migration.');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Demo API startup failed.');
  process.exitCode = 1;
});
