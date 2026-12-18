export const apiHost = '127.0.0.1';
export const apiPort = 3002;
export const browserOrigin = 'http://127.0.0.1:5174';

export function assertSyntheticDemo(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' || env.DAWAM_DEMO !== 'synthetic') {
    throw new Error('Startup requires DAWAM_DEMO=synthetic and a non-production environment.');
  }
}

export function assertAuthRuntime(env: NodeJS.ProcessEnv): void {
  assertSyntheticDemo(env);
  if (env.DAWAM_STORAGE !== undefined && env.DAWAM_STORAGE !== 'postgres') {
    throw new Error('The V2 API requires PostgreSQL storage.');
  }
  if ((env.PORT !== undefined && env.PORT !== String(apiPort)) ||
      (env.DAWAM_WEB_ORIGIN !== undefined && env.DAWAM_WEB_ORIGIN !== browserOrigin)) {
    throw new Error('The V2 API uses fixed loopback addresses.');
  }
}
