import { addDays, daysBetween, todayIso } from '@/lib/dates';

const de = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr', { ...o, timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

export const AUJ = () => todayIso();
export const court = (d: string | null | undefined) => (d ? de(d, { day: 'numeric', month: 'short' }) : '');
export const long = (d: string | null | undefined) => (d ? de(d, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const jourLong = (d: string) => de(d, { weekday: 'long', day: 'numeric', month: 'long' });
export const jourCourt = (d: string) => de(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const nomDuJour = (d: string) => de(d, { weekday: 'long' });
export const mois = (d: string) => de(d, { month: 'long', year: 'numeric' });
export const maju = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export { addDays, daysBetween };
