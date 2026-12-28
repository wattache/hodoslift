import { defineConfig, devices } from '@playwright/test';

import { BROKKR, EMULATEUR, FRONT, PORT_FRONT, REGLES_DE_RESOLUTION } from './e2e-reel/adresses';

/** E2E qui traversent POUR DE VRAI : navigateur → eitri → brokkr → Postgres.
 *
 *  À ne pas confondre avec `playwright.config.ts`, qui fait tourner les 77 specs
 *  du dev-mock. Celles-là couvrent la navigation et l'affichage ; **elles ne
 *  peuvent rien dire de la persistance**, puisqu'un seul booléen y commande à la
 *  fois le bypass du login et les 15 court-circuits d'écriture de l'éditeur.
 *  C'est cet angle mort qui a laissé passer trois défauts de contrat.
 *
 *  PRÉREQUIS, à lancer avant (cf. `docs/e2e-reel.md`) :
 *    1. l'émulateur Auth       npx firebase emulators:start --only auth
 *    2. brokkr sur le bac à sable, AVEC `FIREBASE_AUTH_EMULATOR_HOST`
 *    3. le compte de test importé + `scripts/seed_e2e.sql` joué
 *
 *  ⚠️ Ces tests ÉCRIVENT dans `ff-training`. Ils créent leurs propres objets
 *  sous le programme `e2e-program` et les suppriment ensuite — ils ne touchent
 *  JAMAIS aux 55 programmes réels : un objet créé se supprime, une donnée réelle
 *  modifiée ne se « dé-modifie » pas.
 */
export default defineConfig({
  testDir: './e2e-reel',
  // Deux bacs à sable peuvent jouer côte à côte (`E2E_BASE`) : chacun ses traces.
  outputDir: PORT_FRONT === 6200 ? 'test-results' : `test-results-${PORT_FRONT}`,
  fullyParallel: false,          // ils partagent une base : l'ordre compte
  workers: 1,
  // Et une seule CAMPAGNE à la fois, pour la même raison (cf. `e2e-reel/verrou.ts`).
  globalSetup: './e2e-reel/verrou.ts',
  globalTeardown: './e2e-reel/verrou-teardown.ts',
  timeout: 30_000,
  // `list`, jamais le rapport HTML par défaut : celui-ci SERT le rapport après
  // un échec et bloque le terminal — mortel pour un script ou une CI.
  reporter: 'list',
  // `localhost` et non `127.0.0.1` : Vite n'écoute que sur l'un des deux
  // (résolution IPv6), et l'autre ne répond pas.
  // Langue ÉPINGLÉE, comme dans la config du dev-mock : l'i18n suit
  // navigator.language, et Chromium parle en-US par défaut. Sans ça, les specs
  // ne tiennent que sur les libellés codés en dur en français — ceux qui
  // passent par i18n (« Rép. réelles ») deviennent introuvables.
  use: {
    baseURL: FRONT, locale: 'fr-FR', trace: 'retain-on-failure',
    // ⚠️ HERMÉTIQUE PAR CONSTRUCTION : le navigateur ne joint que les services du
    // harnais. Ni la production, ni le vrai Google, ni le serveur de travail.
    launchOptions: { args: [`--host-resolver-rules=${REGLES_DE_RESOLUTION}`] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Une config Firebase COMPLÈTE (donc pas de mode mock) mais pointée sur
    // l'émulateur : la clé n'a pas besoin d'être vraie, l'émulateur ne la lit pas.
    command: `npx vite --port ${PORT_FRONT} --strictPort`,
    url: FRONT,
    // ⚠️ JAMAIS UN FRONT DÉJÀ DEBOUT : celui qu'on trouverait n'est pas forcément le
    // nôtre, et une stack de travail parle à la production.
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      // Son propre cache : un Vite de travail ouvert à côté réécrit le sien.
      E2E_CACHE_VITE: `node_modules/.vite-e2e-${PORT_FRONT}`,
      VITE_FIREBASE_API_KEY: 'fake-api-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'french-forge-600.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'french-forge-600',
      VITE_AUTH_EMULATOR_HOST: EMULATEUR,
      VITE_BROKKR_URL: BROKKR,
      // ⚠️ LA VOIE PRINCIPALE DU PRODUIT, SANS LE VRAI GOOGLE. Un identifiant
      // client fait monter le bouton Google Identity Services, donc la chaîne
      // que la production emprunte : script de Google → `loginWithIdToken` →
      // `signInWithCredential`. Le script, lui, n'est jamais celui de Google :
      // `seConnecter` (aides.ts) sert un double à sa place, et le navigateur ne
      // sait pas joindre `accounts.google.com` (`launchOptions` plus haut). Un
      // écran de connexion ouvert sans le double reste donc déterministe : le
      // script échoue, il n'offre que le bouton de secours.
      //
      // La valeur est factice : elle ne sert qu'à dire « le bouton existe ».
      VITE_GOOGLE_CLIENT_ID: 'harnais-pas-un-vrai-client',
    },
  },
});
