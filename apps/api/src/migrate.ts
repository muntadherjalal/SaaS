import { assertAuthRuntime } from './config.ts';
import { createDemoPool, migrateDemoDatabase } from './postgres.ts';

async function main(): Promise<void> {
  assertAuthRuntime(process.env);
  const pool = createDemoPool(process.env.DATABASE_URL);
  try {
    await migrateDemoDatabase(pool);
    console.info('Synthetic PostgreSQL migrations applied.');
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error('V2 migration failed. Check the dedicated loopback database configuration and permissions.');
  process.exitCode = 1;
});
