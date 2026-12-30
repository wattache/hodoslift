import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

import { expect, test as base, type Locator, type Page, type Response } from '@playwright/test';

import { ATHLETE, BASE, BROKKR, COACH, COACH_ATHLETE, colonne, FRONT, KINE, nettoyer, PROGRAMME, S1_DATEE, seConnecter } from './aides';

/** LE HARNAIS DE LA BÊTA (`/beta`) : chaque geste dit ce qu'il écrit, et RIEN D'AUTRE.
 *
 *  Une spec qui vérifie « la colonne vaut 4 » passe au vert quand le même geste en
 *  efface trois à côté. Ici un geste se compare à tout ce qui a bougé dans le
 *  programme et le dossier de l'athlète, colonne par colonne (`geste`), et la base
 *  entière doit retrouver son état après le ménage (`test`, ci-dessous). */

const FICHE = 'e2e0e2e0-0000-4000-8000-000000000001';
const UID = new Map([[COACH.email, 'e2e-coach'], [ATHLETE.email, 'e2e-athlete-user'], [KINE.email, 'e2e-kine'], [COACH_ATHLETE.email, 'e2e-coach-athlete']]);
/** La fiche du coach-athlète, qui s'entraîne sur son propre programme. */
const FICHE_DOUBLE = 'e2e0e2e0-0000-4000-8000-000000000003';

/** Une seule connexion `psql` pour toute la campagne : un geste relit le dossier quatre
 *  ou cinq fois, et ouvrir `docker exec` à chaque lecture coûtait plus que le geste. */
let psql: ChildProcessWithoutNullStreams | null = null;
let file: Promise<unknown> = Promise.resolve();
function lireJson<T>(sql: string): Promise<T> {
  psql ??= spawn('docker', ['exec', '-i', 'ff-training', 'psql', '-tAq', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', BASE]);
  const p = psql;
  const suite = file.then(() => new Promise<T>((resoudre, rejeter) => {
    const marque = `fin-${Math.random().toString(36).slice(2)}`;
    let brut = '';
    let erreur = '';
    const finir = (f: () => void) => { p.stdout.off('data', lire); p.stderr.off('data', refus); p.off('close', ferme); f(); };
    const lire = (d: Buffer) => {
      brut += d.toString('utf8');
      if (brut.includes(marque)) finir(() => { resoudre(JSON.parse(brut.slice(0, brut.indexOf(marque)).trim() || 'null') as T); });
    };
    const refus = (d: Buffer) => { erreur += d.toString('utf8'); };
    const ferme = () => { psql = null; finir(() => { rejeter(new Error(`psql : ${erreur}`)); }); };
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', lire); p.stderr.on('data', refus); p.on('close', ferme);
    p.stdin.write(`${sql.trim().replace(/;$/, '')};\n\\echo ${marque}\n`);
  }));
  file = suite.catch(() => {});
  return suite;
}

/* ── Ce qui a bougé dans le dossier de l'athlète ── */

/** Ce que le serveur tient seul : ni l'écran ni la spec n'en disent rien. */
const TENU_PAR_LE_SERVEUR = new Set([
  'id', 'legacy_id', 'source_updated_at', 'modifiee_le', 'modifiee_par', 'modifie_le', 'created_at', 'cree_le', 'structure',
  'macro_id', 'block_id', 'week_id', 'session_id', 'program_id', 'athlete_id', 'douleur_id', 'log_id', 'principe_id', 'bilan_id',
]);

type Rangee = { table: string; cle: string; nom: string; valeurs: Record<string, unknown> };

const ARBRE = `
  WITH ma AS (SELECT * FROM training_macros WHERE program_id = '${PROGRAMME}'),
  bl AS (SELECT b.*, 'B'||b.number AS ou FROM training_blocks b JOIN ma ON ma.id = b.macro_id),
  se AS (SELECT w.*, bl.ou||'/S'||w.number AS ou FROM training_weeks w JOIN bl ON bl.id = w.block_id),
  sc AS (SELECT s.*, se.ou||'/'||s.name AS ou FROM training_sessions s JOIN se ON se.id = s.week_id)
  SELECT json_agg(r) FROM (
    SELECT 'macro' AS table, id::text AS cle, 'M'||number AS nom, to_jsonb(ma) AS valeurs FROM ma
    UNION ALL SELECT 'bloc', id::text, ou, to_jsonb(bl) - 'ou' FROM bl
    UNION ALL SELECT 'semaine', id::text, ou, to_jsonb(se) - 'ou' FROM se
    UNION ALL SELECT 'seance', id::text, ou, to_jsonb(sc) - 'ou' FROM sc
    UNION ALL SELECT 'ligne', e.id::text, sc.ou||'/'||coalesce(e.name,''), to_jsonb(e) FROM training_exercises e JOIN sc ON sc.id = e.session_id
    -- La trame et ses objectifs se réécrivent en bloc : une ligne s'y reconnaît à son nom, pas à son id.
    UNION ALL SELECT 'principal', bl.id||p.name||p.tier||row_number() OVER (PARTITION BY p.block_id, p.name, p.tier ORDER BY p.position), bl.ou||'/trame/'||p.name||' '||p.tier, to_jsonb(p) - 'id' FROM training_base_principles p JOIN bl ON bl.id = p.block_id
    UNION ALL SELECT 'regle', bl.id||p.name||p.tier||p.position||'S'||r.semaine, bl.ou||'/trame/'||p.name||' '||p.tier||' S'||r.semaine, to_jsonb(r) - 'id' - 'principe_id' FROM regles_de_principe r JOIN training_base_principles p ON p.id = r.principe_id JOIN bl ON bl.id = p.block_id
    UNION ALL SELECT 'renfo', bl.id||a.day||coalesce(a.name,'')||row_number() OVER (PARTITION BY a.block_id, a.day, a.name ORDER BY a.position), bl.ou||'/trame/'||a.day||'/'||coalesce(a.name,''), to_jsonb(a) - 'id' FROM training_base_accessories a JOIN bl ON bl.id = a.block_id
    UNION ALL SELECT 'objectif', bl.id||coalesce(o.exercise,'')||row_number() OVER (PARTITION BY o.block_id, o.exercise ORDER BY o.position), bl.ou||'/objectif/'||coalesce(o.exercise,''), to_jsonb(o) - 'id' FROM block_objectives o JOIN bl ON bl.id = o.block_id
    UNION ALL SELECT 'bloc_kine_prevu', program_id, 'bloc kiné prévu', to_jsonb(k) FROM blocs_kine_prevus k WHERE program_id = '${PROGRAMME}'
    UNION ALL SELECT 'semaine_kine', debut::text, 'semaine kiné du '||debut, to_jsonb(k) FROM semaines_kine_en_attente k WHERE program_id = '${PROGRAMME}'
    UNION ALL SELECT 'fiche', id::text, 'fiche', to_jsonb(a) FROM athletes a WHERE id = '${FICHE}'
    UNION ALL SELECT 'journal', log_date::text, 'journal du '||log_date, to_jsonb(d) FROM daily_logs d WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'objectif_saison', id::text, 'saison/'||exercise, to_jsonb(g) FROM athlete_goals g WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'record', id::text, 'record/'||movement||' '||reps, to_jsonb(p) FROM athlete_prs p WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'technique', id::text, 'technique/'||mouvement, to_jsonb(t) FROM objectifs_techniques t WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'evenement', id::text, 'calendrier/'||name, to_jsonb(c) FROM calendar_events c WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'douleur', d.id::text, 'douleur/'||d.nom, to_jsonb(d) FROM douleurs d WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'zone', z.douleur_id::text||z.zone, 'zone '||z.zone, to_jsonb(z) FROM douleur_zones z JOIN douleurs d ON d.id = z.douleur_id WHERE d.athlete_id = '${FICHE}'
    UNION ALL SELECT 'releve', l.id::text, 'relevé du '||l.log_date, to_jsonb(l) FROM douleur_logs l JOIN douleurs d ON d.id = l.douleur_id WHERE d.athlete_id = '${FICHE}'
    UNION ALL SELECT 'note_kine', id::text, 'note kiné', to_jsonb(n) FROM kine_notes n WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'bilan', id::text, 'bilan '||modele_nom, to_jsonb(b) FROM bilans b WHERE athlete_id = '${FICHE}'
    UNION ALL SELECT 'vu', log_date::text||uid, 'vu par '||uid, to_jsonb(v) FROM signalement_vu v WHERE athlete_id = '${FICHE}'
  ) r`;

type Dossier = Map<string, Rangee>;
const dossier = async (): Promise<Dossier> =>
  new Map((await lireJson<Rangee[] | null>(ARBRE) ?? []).map(r => [`${r.table}:${r.cle}`, r]));

/** Les écritures, par objet : `{ 'ligne B1/S1/Lundi/SQUAT': { sets: ['5', '4'] } }`.
 *  Un objet apparu est un « + », un objet disparu un « - », avec leurs colonnes remplies. */
export type Ecritures = Record<string, Record<string, unknown>>;

function comparer(avant: Dossier, apres: Dossier): Ecritures {
  const L: Ecritures = {};
  const poser = (nom: string, v: Record<string, unknown>) => {
    let cle = nom;
    for (let n = 2; cle in L; n++) cle = `${nom} #${n}`;
    L[cle] = v;
  };
  for (const [cle, a] of apres) {
    const b = avant.get(cle);
    if (!b) { poser(`+ ${a.table} ${a.nom}`, a.valeurs); continue; }
    const change: Record<string, unknown> = {};
    for (const c of Object.keys(a.valeurs)) {
      if (!TENU_PAR_LE_SERVEUR.has(c) && JSON.stringify(a.valeurs[c]) !== JSON.stringify(b.valeurs[c])) change[c] = [b.valeurs[c], a.valeurs[c]];
    }
    if (Object.keys(change).length) poser(`${b.table} ${b.nom}`, change);
  }
  for (const [cle, b] of avant) if (!apres.has(cle)) poser(`- ${b.table} ${b.nom}`, {});
  return L;
}

/** Fait le geste, attend ce qu'il doit écrire, et refuse le reste.
 *
 *  L'attendu se dit en entier : un objet ou une colonne de plus que prévu rougit.
 *  Un objet qui apparaît se compare en `toMatchObject` — ses défauts sont l'affaire
 *  du serveur — mais son apparition, elle, doit être annoncée. */
export async function geste(faire: () => Promise<unknown>, attendu: Ecritures): Promise<void> {
  const avant = await dossier();
  await faire();
  const verifier = async () => {
    const vu = comparer(avant, await dossier());
    expect(Object.keys(vu).sort(), JSON.stringify(vu, null, 1).slice(0, 3000)).toEqual(Object.keys(attendu).sort());
    for (const [k, v] of Object.entries(attendu)) {
      if (/^[+-] /.test(k)) expect(vu[k], k).toMatchObject(v); else expect(vu[k], k).toEqual(v);
    }
  };
  await expect(verifier).toPass({ timeout: 8_000, intervals: [100, 150, 250] });
  // Une écriture en trop part souvent après la bonne : la frappe se regroupe pendant 400 ms.
  await new Promise(r => setTimeout(r, 700));
  await verifier();
}

/** Ce geste-là ne doit RIEN écrire : ouvrir, lire, changer de vue, annuler. */
export const sansEcrire = (faire: () => Promise<unknown>) => geste(faire, {});

/* ── La base entière, avant et après ── */

/** Ce qui garde la trace d'un passage, par construction : la corbeille. */
const TRACES = ['corbeille', 'schema_migrations'];

let requeteEmpreinte: string | null = null;
async function empreinte(): Promise<Map<string, string>> {
  requeteEmpreinte ??= (await lireJson<string[]>(
    `SELECT json_agg(format('SELECT %L AS t, md5(x::text) AS h FROM %I x', relname, relname)) FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND relname <> ALL ('{${TRACES.join(',')}}')`,
  )).join(' UNION ALL ');
  const L = await lireJson<[string, string][]>(`SELECT json_agg(json_build_array(t, h)) FROM (${requeteEmpreinte}) z`);
  const n = new Map<string, number>();
  // Le rang distingue deux rangées identiques.
  return new Map(L.map(([t, h]) => { const c = `${t} ${h}`; const k = (n.get(c) ?? 0) + 1; n.set(c, k); return [`${c} ${k}`, t]; }));
}

function restes(avant: Map<string, string>, apres: Map<string, string>): Record<string, string> {
  const compte = new Map<string, [number, number]>();
  const noter = (t: string, i: 0 | 1) => { const c = compte.get(t) ?? [0, 0]; c[i] += 1; compte.set(t, c); };
  for (const [k, t] of avant) if (!apres.has(k)) noter(t, 0);
  for (const [k, t] of apres) if (!avant.has(k)) noter(t, 1);
  return Object.fromEntries([...compte].map(([t, [a, b]]) => [t, `${a} rangée(s) perdue(s) ou changée(s), ${b} nouvelle(s)`]));
}

interface Garde {
  /** Un refus attendu : la spec dit lequel, sinon tout refus du serveur la fait rougir. */
  tolerer: (motif: RegExp) => void;
  /** Le ménage d'un objet hors du programme de test, joué même quand la spec échoue. */
  apres: (menage: () => unknown) => void;
}

/** Le `test` des specs de la bêta : trois gardes que chaque scénario porte sans le dire.
 *
 *  1. toute écriture part vers le brokkr du harnais, et aucune n'est refusée ;
 *  2. aucune erreur non rattrapée dans la page ;
 *  3. après le ménage, la base ENTIÈRE est celle d'avant : une rangée d'un autre
 *     athlète effleurée par un geste ne se rattrape pas, elle rougit. */
export const test = base.extend<{ garde: Garde }>({
  // Un bouton introuvable se dit tout de suite, pas à la fin du temps imparti.
  actionTimeout: 12_000,
  garde: [async ({ page }, jouer) => {
    // Un geste attend jusqu'à huit secondes ce qu'il doit écrire : la spec en enchaîne dix.
    base.info().setTimeout(90_000);
    const avant = await empreinte();
    const defauts: string[] = [];
    const toleres: RegExp[] = [];
    const menages: (() => unknown)[] = [];
    const refus = (r: Response) => {
      if (!r.url().startsWith(BROKKR) || r.status() < 400) return;
      const dit = `${r.request().method()} ${new URL(r.url()).pathname} → ${r.status()}`;
      if (!toleres.some(m => m.test(dit))) defauts.push(dit);
    };
    page.on('response', refus);
    page.on('request', r => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(r.method()) || /identitytoolkit|securetoken/.test(r.url())) return;
      if (!r.url().startsWith(BROKKR) && !r.url().startsWith(FRONT)) defauts.push(`écriture hors du harnais : ${r.method()} ${r.url()}`);
    });
    page.on('pageerror', e => defauts.push(`erreur dans la page : ${e.message}`));
    try {
      await jouer({ tolerer: m => { toleres.push(m); }, apres: m => { menages.unshift(m); } });
    } finally {
      page.off('response', refus);
      await page.goto('about:blank').catch(() => {});
      for (const m of menages) await m();
      await nettoyer();
    }
    expect(defauts, 'refus, erreurs ou écritures inattendus').toEqual([]);
    expect(restes(avant, await empreinte()), 'la base après le ménage diffère de celle d’avant').toEqual({});
  }, { auto: true }],
});

/** Ferme la feuille du bas en la tirant au doigt. ⚠️ Au DOIGT : la souris prendrait le focus
 *  au champ en touchant la poignée, et cacherait une dernière frappe perdue. */
export async function tirerVersLeBas(page: Page): Promise<void> {
  // Montée jusqu'en haut : sa poignée bouge encore pendant qu'elle s'ouvre.
  await page.locator('.fe').evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)));
  const b = (await page.locator('.fe-poig').boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 40 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.fe')).toHaveCount(0);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
}

/** Une liste plus haute que sa place avance sous la molette, puis revient sous le doigt. */
export async function defileAuDoigtEtALaMolette(page: Page, liste: Locator): Promise<void> {
  const haut = () => liste.evaluate(e => e.scrollTop);
  await liste.evaluate(e => Promise.all(e.getAnimations({ subtree: true }).map(a => a.finished)));
  expect(await liste.evaluate(e => e.scrollHeight - e.clientHeight), 'la liste doit dépasser, sinon rien n’est éprouvé').toBeGreaterThan(60);
  const b = (await liste.boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 5000);
  await expect.poll(haut, 'à la molette').toBeGreaterThan(60);
  const bas = await haut();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y - 40 }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 40 + i * 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(haut, 'au doigt').toBeLessThan(bas - 20);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
}

/* ── Entrer dans la bêta ── */

type Mode = 'athlete' | 'coach' | 'kine';

/** Ouvre un écran de la bêta, au titre voulu. Le choix de vue et la fiche se posent
 *  là où l'app les garde : une spec part d'un état dit, pas de celui qu'une autre a laissé. */
export async function ouvrir(
  page: Page, compte: { sub: string; email: string }, chemin: string,
  { mode, forme = 'liste', tousLesJours = true, telephone = false }: {
    mode?: Mode; forme?: 'liste' | 'colonnes'; tousLesJours?: boolean; telephone?: boolean;
  } = {},
): Promise<void> {
  await seConnecter(page, compte);
  // Après la connexion : l'aide qui l'attend lit la barre de l'app d'origine, absente au téléphone.
  if (telephone) await page.setViewportSize({ width: 390, height: 844 });
  const uid = UID.get(compte.email)!;
  await page.evaluate(L => { for (const [k, v] of L) localStorage.setItem(k, v); }, [
    [`eitri-selected-athlete:${uid}`, compte === COACH_ATHLETE ? FICHE_DOUBLE : FICHE],
    [`eitri-mode-entrainement:${uid}`, JSON.stringify(mode ?? (compte === COACH ? 'coach' : compte === KINE ? 'kine' : 'athlete'))],
    ['hodos-beta-semaine', JSON.stringify(forme)],
    ['hodos-beta-tous-les-jours', String(tousLesJours)],
    ['hodos-beta-tous-les-jours-kine', String(tousLesJours)],
  ] as [string, string][]);
  await page.goto(`/beta${chemin}`);
}

/** Date la semaine 1 : le décor ne date que la trame, et une semaine sans date rend sa suivante sans date. */
export const daterLaSemaine1 = () => colonne(`UPDATE training_weeks w SET start_date = '${S1_DATEE.debut}', end_date = '${S1_DATEE.fin}'
  FROM training_blocks b JOIN training_macros m ON m.id = b.macro_id WHERE b.id = w.block_id AND m.program_id = '${PROGRAMME}' AND w.number = 1`);

/** Choisit une entrée d'un menu ouvert par ce bouton. */
export async function choisirAuMenu(page: Page, bouton: ReturnType<Page['getByRole']>, entree: string | RegExp): Promise<void> {
  await bouton.click();
  await page.locator('.pop').getByRole('button', { name: entree, exact: typeof entree === 'string' }).click();
}

/** Répond oui à la question de confirmation. */
export const confirmer = (page: Page, bouton: string) =>
  page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: bouton, exact: true }).click();
