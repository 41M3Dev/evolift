// Utilitaires de jours calendaires. Les jours sont des chaînes « YYYY-MM-DD » dans le fuseau local de l'utilisateur, donc une
// séance saisie à 23h30 reste sur ce jour, où que tourne le serveur.

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function today(): string {
  return toDateStr(new Date());
}

/** Midi local du jour donné : à l'abri des cas limites de changement d'heure dans les calculs de jours. */
export function parseDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

export function dayTime(day: string): number {
  return parseDate(day).getTime();
}

export function addDays(day: string, amount: number): string {
  const date = parseDate(day);
  date.setDate(date.getDate() + amount);
  return toDateStr(date);
}

export function addMonths(day: string, amount: number): string {
  const date = parseDate(day);
  const dayOfMonth = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + amount);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(dayOfMonth, lastDay));
  return toDateStr(date);
}

/** Nombre de jours entiers de `from` à `to` (positif quand `to` est plus tard). */
export function diffDays(from: string, to: string): number {
  return Math.round((dayTime(to) - dayTime(from)) / 86_400_000);
}

/** Lundi de la semaine ISO contenant `day`. */
export function weekStart(day: string): string {
  const date = parseDate(day);
  const weekday = (date.getDay() + 6) % 7;
  return addDays(day, -weekday);
}

export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Chaque jour de `from` à `to`, inclus. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

const fmtShort = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const fmtMedium = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtWeekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' });
const fmtDateTime = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDay = (day: string) => fmtShort.format(parseDate(day));
export const formatDayYear = (day: string) => fmtMedium.format(parseDate(day));
export const formatDayLong = (day: string) => fmtLong.format(parseDate(day));
export const formatWeekday = (day: string) => fmtWeekday.format(parseDate(day));
export const formatMonth = (day: string) => fmtMonth.format(parseDate(day));
export const formatDateTime = (iso: string) => fmtDateTime.format(new Date(iso));

/** « Aujourd'hui », « Hier » ou une date courte. */
export function formatRelativeDay(day: string): string {
  const delta = diffDays(day, today());
  if (delta === 0) return "Aujourd'hui";
  if (delta === 1) return 'Hier';
  if (delta === -1) return 'Demain';
  return day.slice(0, 4) === today().slice(0, 4) ? formatWeekday(day) : formatDayYear(day);
}
