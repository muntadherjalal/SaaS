export const apiHost = '127.0.0.1';
export const apiPort = 3003;
export const browserOrigin = 'http://127.0.0.1:5175';
export const runtimeDatabase = 'dawam_demo_v4';
export const testDatabasePattern = /^dawam_demo_test_v4_[a-zA-Z0-9]+$/;
export const sessionCookie = 'dawam_v4_session';

export function assertSyntheticDemo(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' || env.DAWAM_DEMO !== 'synthetic') {
    throw new Error('Startup requires DAWAM_DEMO=synthetic and a non-production environment.');
  }
}

export function assertAuthRuntime(env: NodeJS.ProcessEnv): void {
  assertSyntheticDemo(env);
  if (env.DAWAM_STORAGE !== undefined && env.DAWAM_STORAGE !== 'postgres') {
    throw new Error('The V4 API requires PostgreSQL storage.');
  }
  if ((env.PORT !== undefined && env.PORT !== String(apiPort)) ||
      (env.DAWAM_WEB_ORIGIN !== undefined && env.DAWAM_WEB_ORIGIN !== browserOrigin)) {
    throw new Error('The V4 API uses fixed loopback addresses.');
  }
}
