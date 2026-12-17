export function assertSyntheticDemo(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' || env.DAWAM_DEMO !== 'synthetic') {
    throw new Error('Startup requires DAWAM_DEMO=synthetic and a non-production environment.');
  }
}
