import { assertSyntheticDemo } from './config.ts';
import { createDemoPool, migrateDemoDatabase } from './postgres.ts';

let pool: ReturnType<typeof createDemoPool> | undefined;
try {
  assertSyntheticDemo(process.env);
  pool = createDemoPool(process.env.DATABASE_URL);
  await migrateDemoDatabase(pool);
  console.info('Synthetic PostgreSQL migration and seed complete.');
} catch {
  console.error('Demo migration failed. Check DAWAM_DEMO, the local demo database URL, and database permissions.');
  process.exitCode = 1;
} finally {
  await pool?.end();
}
