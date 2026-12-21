export function formatIqd(amount: number): string {
  const whole = Math.round(amount);
  return `${new Intl.NumberFormat('ar-IQ').format(whole)} د.ع`;
}

export function formatDateTimeInZone(iso: string, timeZone = 'Asia/Baghdad'): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  let zone = timeZone || 'Asia/Baghdad';
  try {
    return (
      new Intl.DateTimeFormat('ar-IQ', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: zone,
      }).format(new Date(ms)) + ` (${zone})`
    );
  } catch {
    zone = 'UTC';
    return (
      new Intl.DateTimeFormat('ar-IQ', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: zone,
      }).format(new Date(ms)) + ' (UTC)'
    );
  }
}

export function formatUtcDateTime(iso: string): string {
  return formatDateTimeInZone(iso, 'UTC');
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h} س ${m} د`;
}
