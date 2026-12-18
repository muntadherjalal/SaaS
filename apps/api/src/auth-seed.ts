import { assertAuthRuntime } from './config.ts';
import { findSeedAccount } from './fixtures.ts';
import { hashPassword } from './password.ts';
import { createDemoPool, PostgresAuthRepository } from './postgres.ts';

async function main(): Promise<void> {
  assertAuthRuntime(process.env);
  const account = findSeedAccount(process.argv[2]);
  const password = process.env.DAWAM_AUTH_SEED_PASSWORD;
  if (process.argv.length !== 3 || !account || !password || [...password].length < 15 || [...password].length > 128) {
    console.error('Choose one allowlisted username and set DAWAM_AUTH_SEED_PASSWORD to a strong password of 15–128 characters.');
    process.exitCode = 1;
    return;
  }

  const pool = createDemoPool(process.env.DATABASE_URL);
  try {
    const created = await new PostgresAuthRepository(pool).insertAccount(account, await hashPassword(password));
    if (created) {
      console.info('Synthetic account created.');
    } else {
      console.error('The synthetic account already exists. Its password was preserved.');
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error('Synthetic account seed failed. Check the dedicated loopback database and migration.');
  process.exitCode = 1;
});
