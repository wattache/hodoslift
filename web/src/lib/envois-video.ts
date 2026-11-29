import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import type { BilanEnvoiOuvert, BilanVideo, BilanVideoCree } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';

/** LES ENVOIS DE VIDÉO EN COURS — un registre hors des composants.
 *
 *  ⚠️ HORS DE REACT, ET C'EST LE POINT. Un envoi doit survivre au changement de
 *  test : s'il vivait dans l'état du test affiché, passer au suivant le
 *  démonterait et couperait le fichier en route. Le registre vit au niveau du
 *  module ; les écrans s'y ABONNENT, ils ne le possèdent pas.
 *
 *  ⚠️ PLUSIEURS À LA FOIS, sans file d'attente : chaque envoi a sa propre requête.
 *
 *  ⚠️ LE FICHIER VA DROIT AU STOCKAGE. Aucune limite de taille n'est posée sur une
 *  vidéo, et brokkr ne peut pas relayer un gros fichier : il rend une adresse
 *  d'envoi, on y dépose le fichier, puis on lui signale l'arrivée — qu'il vérifie
 *  lui-même. Tant que ce signal n'est pas passé, la vidéo n'est pas « envoyée ».
 *
 *  ⚠️ UN ENVOI COUPÉ SE REPREND où il s'est arrêté : on demande au stockage ce
 *  qu'il a reçu, et on renvoie la suite. Recommencer à zéro un fichier de
 *  plusieurs centaines de Mo sur une connexion de salle ne finirait jamais. */

export type Vue = BilanVideoCree['vue'];

export interface Envoi {
  /** `resultatId:vue` — un angle ne porte qu'un envoi à la fois. */
  cle: string;
  resultatId: string;
  vue: Vue;
  /** Le libellé du test, pour le bandeau qui suit l'envoi d'un test à l'autre. */
  libelle: string;
  envoye: number;
  total: number;
  etat: 'en_cours' | 'echec';
}

interface Interne extends Envoi {
  requete: XMLHttpRequest | null;
  annule: boolean;
}

const isMock = !isFirebaseConfigured;
const REPRISES_MAX = 5;

const envois = new Map<string, Interne>();
const abonnes = new Set<() => void>();
let instantane: Envoi[] = [];

function publier() {
  instantane = [...envois.values()].map(({ requete: _r, annule: _a, ...envoi }) => envoi);
  abonnes.forEach(prevenir => prevenir());
}

function abonner(prevenir: () => void) {
  abonnes.add(prevenir);
  return () => { abonnes.delete(prevenir); };
}

/** Les envois en cours ou en échec, tous tests confondus. */
export function useEnvoisVideo(): Envoi[] {
  return useSyncExternalStore(abonner, () => instantane);
}

export const cleEnvoi = (resultatId: string, vue: Vue) => `${resultatId}:${vue}`;

// ⚠️ FERMER L'ONGLET COUPE LES ENVOIS, et rien ne les relancera : le fichier
// choisi n'est plus accessible après un rechargement. Le navigateur demande donc
// confirmation tant qu'il en reste un en route.
function avertirAvantDePartir(e: BeforeUnloadEvent) {
  if ([...envois.values()].some(x => x.etat === 'en_cours')) e.preventDefault();
}
if (typeof window !== 'undefined') window.addEventListener('beforeunload', avertirAvantDePartir);

/** Une requête vers l'adresse d'envoi. `corps` nul = « où en es-tu ? ». */
function deposer(interne: Interne, url: string, corps: Blob | null, debut: number, total: number) {
  return new Promise<{ statut: number; recu: number | null }>((resoudre, rejeter) => {
    const requete = new XMLHttpRequest();
    interne.requete = requete;
    requete.open('PUT', url);
    requete.setRequestHeader('Content-Range', corps
      ? `bytes ${debut}-${total - 1}/${total}`
      : `bytes */${total}`);
    requete.upload.onprogress = e => {
      interne.envoye = debut + e.loaded;
      publier();
    };
    requete.onload = () => {
      // « bytes=0-12345 » : le dernier octet que le stockage tient.
      const plage = /-(\d+)$/.exec(requete.getResponseHeader('Range') ?? '');
      resoudre({ statut: requete.status, recu: plage ? Number(plage[1]) + 1 : null });
    };
    requete.onerror = () => rejeter(new Error('reseau'));
    requete.onabort = () => rejeter(new Error('annule'));
    requete.send(corps);
  });
}

const attendre = (ms: number) => new Promise(r => setTimeout(r, ms));

async function envoyerLeFichier(interne: Interne, url: string, fichier: File) {
  const total = fichier.size;
  let debut = 0;
  for (let reprise = 0; ; reprise++) {
    try {
      const { statut } = await deposer(interne, url, fichier.slice(debut), debut, total);
      if (statut === 200 || statut === 201) return;
      throw new Error(`statut ${statut}`);
    } catch (cause) {
      if (interne.annule || reprise >= REPRISES_MAX) throw cause;
      await attendre(1500 * (reprise + 1));
      // ⚠️ ON DEMANDE AU STOCKAGE CE QU'IL A REÇU avant de renvoyer : lui seul
      // le sait. Une réponse 2xx ici veut dire que tout était déjà arrivé.
      try {
        const etat = await deposer(interne, url, null, debut, total);
        if (etat.statut === 200 || etat.statut === 201) return;
        debut = etat.recu ?? 0;
      } catch {
        if (interne.annule) throw cause;
        // Toujours pas de réseau : le tour suivant retentera depuis `debut`.
      }
    }
  }
}

/** Le faux envoi du mode maquette : une progression, puis rien — aucune requête. */
async function simuler(interne: Interne) {
  for (let pas = 1; pas <= 20 && !interne.annule; pas++) {
    await attendre(250);
    interne.envoye = Math.round(interne.total * pas / 20);
    publier();
  }
}

export interface Cible {
  athleteId: string;
  bilanId: string;
  resultatId: string;
  vue: Vue;
  libelle: string;
}

const base = (c: Cible) =>
  `/athletes/${c.athleteId}/bilans/${c.bilanId}/resultats/${c.resultatId}/videos`;

/** Lance l'envoi d'un fichier sur un angle. Rend la main tout de suite : on suit
 *  l'envoi par `useEnvoisVideo`, et le bilan est relu quand il aboutit. */
export function lancerEnvoi(cible: Cible, fichier: File, qc: QueryClient) {
  const cle = cleEnvoi(cible.resultatId, cible.vue);
  annulerEnvoi(cle);
  const interne: Interne = {
    cle, resultatId: cible.resultatId, vue: cible.vue, libelle: cible.libelle,
    envoye: 0, total: fichier.size, etat: 'en_cours', requete: null, annule: false,
  };
  envois.set(cle, interne);
  publier();

  const relire = () =>
    qc.invalidateQueries({ queryKey: ['bilan', cible.athleteId, cible.bilanId] });

  void (async () => {
    try {
      if (isMock) {
        await simuler(interne);
      } else {
        const ouvert = await api.post<BilanEnvoiOuvert, BilanVideoCree>(base(cible), {
          vue: cible.vue,
          // Un fichier sans type connu du navigateur reste une vidéo : c'est
          // l'utilisateur qui l'a choisi dans un sélecteur de vidéos.
          contentType: fichier.type.startsWith('video/') ? fichier.type : 'video/mp4',
        });
        void relire();
        await envoyerLeFichier(interne, ouvert.urlEnvoi, fichier);
        await api.post<BilanVideo>(`${base(cible)}/${ouvert.video.id}/arrivee`);
      }
      if (envois.get(cle) === interne) envois.delete(cle);
    } catch {
      // ⚠️ UN ÉCHEC RESTE AFFICHÉ, il ne disparaît pas : l'athlète doit savoir que
      // sa vidéo n'est pas partie, et la renvoyer. Un envoi annulé, lui, s'efface.
      if (envois.get(cle) === interne) {
        if (interne.annule) envois.delete(cle); else interne.etat = 'echec';
      }
    }
    publier();
    void relire();
  })();
}

/** Coupe un envoi en route, ou efface un échec affiché. La ligne annoncée côté
 *  serveur reste « pas arrivée » : choisir un autre fichier la remplace. */
export function annulerEnvoi(cle: string) {
  const interne = envois.get(cle);
  if (!interne) return;
  interne.annule = true;
  interne.requete?.abort();
  envois.delete(cle);
  publier();
}
