export type SwRegistrationState =
  | { supported: false; status: 'unsupported' }
  | { supported: true; status: 'registered'; scope: string }
  | { supported: true; status: 'failed'; message: string };

export async function registerConservativeSw(): Promise<SwRegistrationState> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return { supported: false, status: 'unsupported' };
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return {
      supported: true,
      status: 'registered',
      scope: registration.scope,
    };
  } catch (err) {
    return {
      supported: true,
      status: 'failed',
      message: err instanceof Error ? err.message : 'تعذر تسجيل عامل الخدمة (Service Worker)',
    };
  }
}
