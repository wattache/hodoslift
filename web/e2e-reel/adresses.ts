/** Où joue le harnais. Tout est LOCAL, et rien d'autre n'est admis (`verrou.ts`).
 *
 *  ⚠️ LE PORT DU FRONT EST HORS DE LA PLAGE DE VITE. `npm run dev` prend 5173 puis
 *  le premier port libre au-dessus : une stack de travail, branchée sur la
 *  PRODUCTION, peut donc tomber sur n'importe quel port de cette suite. */
export const PORT_FRONT = Number(process.env.E2E_PORT_FRONT ?? 6200);
export const FRONT = `http://localhost:${PORT_FRONT}`;
export const BROKKR = process.env.E2E_BROKKR_URL ?? 'http://127.0.0.1:8082';
export const EMULATEUR = process.env.E2E_AUTH_EMULATOR ?? '127.0.0.1:9099';

export const estLocal = (adresse: string): boolean =>
  ['localhost', '127.0.0.1'].includes(new URL(adresse).hostname);

/** Le navigateur ne résout QUE les trois services du harnais : ni Internet, ni
 *  un autre port de cette machine — le serveur de travail (:8080) écrit en
 *  production. La première règle qui correspond l'emporte. */
export const REGLES_DE_RESOLUTION = [
  ...[FRONT, BROKKR, `http://${EMULATEUR}`].map((a) => {
    const { hostname, port } = new URL(a);
    return `MAP ${hostname}:${port} ${hostname}:${port}`;
  }),
  'MAP * ~NOTFOUND',
].join(', ');
