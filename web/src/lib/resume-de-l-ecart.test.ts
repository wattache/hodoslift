import { beforeAll, describe, expect, it } from 'vitest';

import type { Week, WeekDiff } from '@/api/types';
import i18n from '@/i18n';

import { resumeDeLEcart } from './resume-de-l-ecart';

beforeAll(async () => { await i18n.changeLanguage('fr'); });

/** Le résumé que le coach valide avant d'écrire. Ce que ces specs gardent : il
 *  nomme CHAQUE changement, avec ses valeurs, et ne dit rien de ce qui ne bouge pas. */

const ligne = (name: string, variant: string[] = []) => ({ name, variant });
const semaine = (seances: Record<string, ReturnType<typeof ligne>[]>) =>
  ({ sessions: Object.entries(seances).map(([name, exercises]) => ({ name, exercises })) }) as unknown as Week;
const intacte = { added: false, movedFrom: null, fields: [], changes: [] };

describe('le résumé de l’écart', () => {
  it('dit une ligne par changement, avec les valeurs d’avant et d’après', () => {
    const week = semaine({
      Lundi: [ligne('SQUAT'), ligne('DIPS'), ligne('CURL'), ligne('PUSH UPS', ['WEIGHTED', 'DEFICIT'])],
      Mardi: [ligne('PULLOVER')],
    });
    const diff = {
      changed: true,
      removedSessions: [{ name: 'Jeudi', removed: [{ at: 0, line: ligne('BENCH PRESS') }] }],
      sessions: [
        {
          added: false,
          lines: [
            intacte,
            { added: false, movedFrom: 'Jeudi', fields: [], changes: [] },
            { added: false, movedFrom: null, fields: ['rest'], changes: [{ field: 'rest', before: '150', after: '90' }] },
            { added: false, movedFrom: null, fields: ['reps', 'groupKind', 'groupId'], changes: [
              { field: 'reps', before: '10/12', after: '8' },
              { field: 'groupKind', before: 'biset', after: null },
              { field: 'groupId', before: null, after: null },
            ] },
          ],
          removed: [{ at: 3, line: ligne('PECTORAL FLY') }],
        },
        { added: true, lines: [{ added: true, movedFrom: null, fields: [], changes: [] }], removed: [] },
      ],
    } as unknown as WeekDiff;

    expect(resumeDeLEcart(week, diff, i18n.t)).toEqual([
      '→ DIPS : Jeudi → Lundi',
      // Le repos au format de l'écran, pas en secondes brutes.
      '~ Lundi · CURL : repos 2\'30" → 1\'30"',
      // Le groupe qui change est dit une fois, sans valeur : son étiquette ne dit rien au coach.
      '~ Lundi · PUSH UPS · WEIGHTED + DEFICIT : reps 10/12 → 8, groupe',
      '− Lundi · PECTORAL FLY',
      '+ séance Mardi',
      '+ Mardi · PULLOVER',
      '− séance Jeudi',
      '− Jeudi · BENCH PRESS',
    ]);
  });

  it('ne dit rien de ce qui ne bouge pas', () => {
    const week = semaine({ Lundi: [ligne('SQUAT'), ligne('DIPS')] });
    const diff = { changed: false, removedSessions: [],
                   sessions: [{ added: false, lines: [intacte, intacte], removed: [] }] } as unknown as WeekDiff;
    expect(resumeDeLEcart(week, diff, i18n.t)).toEqual([]);
  });

  it('nomme un changement d’ordre que rien d’autre ne signale', () => {
    const week = semaine({ Lundi: [ligne('DIPS'), ligne('SQUAT')] });
    const diff = { changed: true, removedSessions: [],
                   sessions: [{ added: false, lines: [intacte, intacte], removed: [] }] } as unknown as WeekDiff;
    expect(resumeDeLEcart(week, diff, i18n.t)).toEqual(['L’ordre des lignes change.']);
  });
});
