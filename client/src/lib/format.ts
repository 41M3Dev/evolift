// Formatage des nombres, durées et allures (locale française).

const nf = (digits: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: digits });
const NF = [nf(0), nf(1), nf(2)];

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return NF[Math.min(Math.max(digits, 0), 2)]!.format(value);
}

/** Ordre de grandeur compact pour les gros totaux : 12 480 kg -> « 12,5 t ». */
export function formatVolume(kg: number | null | undefined): { value: string; unit: string } {
  if (kg == null || !Number.isFinite(kg)) return { value: '—', unit: 'kg' };
  if (Math.abs(kg) >= 10_000) return { value: formatNumber(kg / 1000, 1), unit: 't' };
  return { value: formatNumber(kg, 0), unit: 'kg' };
}

export function formatSigned(value: number, digits = 1): string {
  const text = formatNumber(Math.abs(value), digits);
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

export function formatPercent(ratio: number | null | undefined, digits = 0): string {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  return `${formatNumber(ratio * 100, digits)} %`;
}

const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');

/** 3725 -> "1:02:05", 185 -> "3:05". */
export function formatClock(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** 5400 -> "1 h 30", 2700 -> "45 min". */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${pad(m)}`;
}

/** Allure en secondes par kilomètre -> « 5:24 /km ». */
export function formatPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  return `${formatClock(secPerKm)} /km`;
}

export function formatSpeed(kmh: number | null | undefined): string {
  if (kmh == null || !Number.isFinite(kmh)) return '—';
  return `${formatNumber(kmh, 1)} km/h`;
}

/** Analyse les nombres saisis par l'utilisateur, en acceptant la virgule décimale française. */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/\s/g, '').replace(',', '.');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Convertit « 1:02:05 », « 45:30 », « 45 » (minutes) en secondes. */
export function parseClock(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parts = trimmed.split(':').map((p) => parseNumber(p));
  if (parts.some((p) => p === null || p < 0)) return null;
  const nums = parts as number[];
  if (nums.length === 1) return Math.round(nums[0]! * 60);
  if (nums.length === 2) return Math.round(nums[0]! * 60 + nums[1]!);
  if (nums.length === 3) return Math.round(nums[0]! * 3600 + nums[1]! * 60 + nums[2]!);
  return null;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatNumber(count, 0)} ${count > 1 ? pluralForm : singular}`;
}
