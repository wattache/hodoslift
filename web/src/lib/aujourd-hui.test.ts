import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { todayIso } from '@/lib/dates';

afterEach(() => vi.useRealTimers());

/** Le jour calculé à Greenwich : la VEILLE entre minuit et deux heures à Paris. */
const EN_UTC = /new Date\(\)\.toISOString\(\)\.(slice|split|substring)|toISODate\(new Date\(\)\)/;

describe('le jour du calendrier', () => {
  it('est celui de l’appareil', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 0, 30));
    expect(todayIso()).toBe('2026-07-15');
    vi.setSystemTime(new Date(2026, 6, 15, 23, 30));
    expect(todayIso()).toBe('2026-07-15');
  });

  /** Une seule fonction dit le jour : `todayIso`. */
  it('aucun écran ne le recalcule en UTC', () => {
    expect('const d = new Date().toISOString().slice(0, 10)').toMatch(EN_UTC);
    const fichiers = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !['api/mock.ts', 'lib/dates.ts'].includes(f));
    expect(fichiers.length).toBeGreaterThan(200);
    expect(fichiers.filter(f => EN_UTC.test(readFileSync(`src/${f}`, 'utf8')))).toEqual([]);
  });
});
