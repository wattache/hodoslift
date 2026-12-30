import { useState } from 'react';

import {
  useArchiverModele, useBilanModele, useBilanModeles, useCreerModele, useCreerRubrique, useCreerTest,
  usePatchModele, usePatchRubrique, usePatchTest, useSupprimerModele, useSupprimerRubrique, useSupprimerTest,
} from '@/api/hooks/use-bilan-modeles';
import { useSlugCourant } from '@/api/hooks/use-structure-choisie';
import type { BilanModele, BilanTest } from '@/api/types';
import { MediaDuTest } from '@/components/kine/media-du-test';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { toastSaveError } from '@/lib/save-error';
import { Champ, Menu, plur, Seg, Vide, Zone } from './briques';
import { Burger } from './coque';
import { Ic } from './icones';
import './lot-c.css';

const MESURES = [['aucune', 'Aucune'], ['secondes', 'Secondes'], ['reps', 'Répétitions']] as const;
const VUES = ['face', 'profil', 'dos'] as const;
const err = { onError: toastSaveError };

/** Les modèles de bilan du club qu'on regarde. ⚠️ En changer referme le modèle
 *  ouvert : sa photothèque n'est pas celle de l'autre club. */
export function Modeles() {
  const { slug } = useSlugCourant();
  return <DuClub key={slug} />;
}

/** La liste, puis un modèle ouvert. */
function DuClub() {
  const [ouvert, setOuvert] = useState<string | null>(null);
  return ouvert ? <Composeur key={ouvert} modeleId={ouvert} onFermer={() => setOuvert(null)} /> : <Liste onOuvrir={setOuvert} />;
}

function Liste({ onOuvrir }: { onOuvrir: (id: string) => void }) {
  const confirm = useConfirm();
  const { data: modeles = [], isLoading } = useBilanModeles(true);
  const creer = useCreerModele();
  const archiver = useArchiverModele();
  const supprimer = useSupprimerModele();

  type Ligne = (typeof modeles)[number];
  const ajouter = (source?: Ligne) => creer.mutate(
    source ? { nom: `${source.nom} (copie)`, description: source.description, dupliquerDe: source.id } : { nom: 'Nouveau modèle' },
    { ...err, onSuccess: (m: BilanModele) => onOuvrir(m.id) });
  const effacer = async (m: Ligne) => {
    if (!await confirm({ title: `Supprimer le modèle « ${m.nom} » ?`, description: "Un modèle déjà passé ne se supprime pas : archive-le, il ne sera plus proposé." })) return;
    supprimer.mutate(m.id, err);
  };

  return (
    <div className="pg">
      <h1 className="cd"><Burger />Modèles de bilan
        <span className="r1">
          <Menu align="end" entrees={[
            { t: 'Vide', ic: 'plus', f: () => ajouter() },
            modeles.length > 0 && { h: 'Copier un modèle' },
            ...modeles.map(m => ({ t: `${m.nom}, ${plur(m.nbTests, 'test')}`, ic: 'cop', f: () => ajouter(m) })),
          ]}>
            <button type="button" className="b o" disabled={creer.isPending}>Nouveau modèle</button>
          </Menu>
        </span>
      </h1>
      {modeles.length > 0 ? (
        <div className="card tab">
          <div className="def">
            <table className="t cl">
              <thead><tr><th>Modèle</th><th>Tests</th><th>Avec photo</th><th>Déjà passé</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {modeles.map(m => (
                  <tr key={m.id} onClick={() => onOuvrir(m.id)}>
                    <td style={{ minWidth: 200 }}>
                      <button type="button" className="nomb">{m.nom}</button>{m.archive && <> <span className="tag">Archivé</span></>}
                      {m.description && <><br /><span className="ter pt">{m.description}</span></>}
                    </td>
                    <td className="mut" style={{ whiteSpace: 'nowrap' }}>{plur(m.nbTests, 'test')}</td>
                    <td className="mut">{m.nbTestsAvecPhoto}</td>
                    <td className="mut" style={{ whiteSpace: 'nowrap' }}>{m.nbBilans} fois</td>
                    <td className="n" onClick={e => e.stopPropagation()}>
                      <Menu align="end" entrees={[
                        { t: 'Ouvrir', ic: 'pen', f: () => onOuvrir(m.id) },
                        { t: 'Dupliquer', ic: 'cop', f: () => ajouter(m) },
                        { t: m.archive ? 'Remettre dans les modèles' : 'Archiver', ic: 'boite', f: () => archiver.mutate({ modeleId: m.id, archive: !m.archive }, err) },
                        { t: 'Supprimer', ic: 'bin', x: true, f: () => void effacer(m) },
                      ]}>
                        <button type="button" className="i" aria-label={`Actions sur ${m.nom}`}><Ic n="dots" /></button>
                      </Menu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : !isLoading && <Vide ic="doc" titre="Aucun modèle">Crée le premier : ses rubriques, puis ses tests.</Vide>}
    </div>
  );
}

function Composeur({ modeleId, onFermer }: { modeleId: string; onFermer: () => void }) {
  const confirm = useConfirm();
  const { data: m } = useBilanModele(modeleId);
  const patch = usePatchModele(modeleId);
  const creerRubrique = useCreerRubrique(modeleId);
  const patchRubrique = usePatchRubrique(modeleId);
  const supprimerRubrique = useSupprimerRubrique(modeleId);
  const creerTest = useCreerTest(modeleId);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<'tous' | 'sans'>('tous');
  if (!m) return null;

  const vifs = m.rubriques.flatMap(r => r.tests).filter(x => !x.retire);
  const sansPhoto = vifs.filter(x => !x.medias.length).length;
  // Le test ouvert reste là même quand la photo qu'on vient de poser le sort du filtre.
  const montre = (x: BilanTest) => filtre === 'tous' || x.id === ouvert || (!x.retire && !x.medias.length);
  const effacer = async (id: string, nom: string) => {
    if (await confirm({ title: `Supprimer la rubrique « ${nom} » ?` })) supprimerRubrique.mutate(id, err);
  };

  return (
    <div className="pg">
      <h1 className="cd"><Burger />{m.nom}<span className="nb">{plur(vifs.length, 'test')}</span>
        <span className="r1"><button type="button" className="b" onClick={onFermer}>Tous les modèles</button></span>
      </h1>
      <div className="col">
        <div className="card">
          <div className="fl">
            <label>Nom<Champ className="in" label="Nom du modèle" valeur={m.nom} onValider={v => patch.mutate({ nom: v }, err)} /></label>
            <label>Description<Champ className="in" label="Description" valeur={m.description ?? ''} onValider={v => patch.mutate({ description: v || null }, err)} /></label>
          </div>
          <p className="ter pt" style={{ marginTop: 12 }}>Un changement vaut pour les prochains bilans. Ceux déjà passés gardent leurs tests.</p>
        </div>
        {vifs.length > 0 && (
          <div><Seg valeur={filtre} choix={[['tous', `Tous ${vifs.length}`], ['sans', `Sans photo ${sansPhoto}`]]} onChoisir={setFiltre} label="Tests affichés" /></div>
        )}
        {m.rubriques.map(r => {
          const L = r.tests.filter(montre);
          if (filtre === 'sans' && !L.length) return null;
          return (
            <section key={r.id} className="card">
              <div className="ch">
                <Champ className="in rub" label={`Nom de la rubrique ${r.libelle}`} valeur={r.libelle} onValider={v => patchRubrique.mutate({ rubriqueId: r.id, corps: { libelle: v } }, err)} />
                <button type="button" className="b p" style={{ marginLeft: 'auto' }} disabled={creerTest.isPending}
                        onClick={() => { setFiltre('tous'); creerTest.mutate({ rubriqueId: r.id, corps: { libelle: 'Nouveau test', mesure: 'aucune', bilateral: false } }, { ...err, onSuccess: x => setOuvert(x.id) }); }}>
                  <Ic n="plus" />Test
                </button>
                <button type="button" className="i" aria-label={`Supprimer la rubrique ${r.libelle}`} disabled={r.tests.length > 0} title={r.tests.length ? 'Elle porte encore des tests' : undefined}
                        onClick={() => void effacer(r.id, r.libelle)}><Ic n="bin" /></button>
              </div>
              {L.map(x => <Test key={x.id} x={x} modeleId={modeleId} ouvert={ouvert === x.id} onOuvrir={() => setOuvert(ouvert === x.id ? null : x.id)} />)}
              {!r.tests.length && <p className="mut">Aucun test dans cette rubrique.</p>}
            </section>
          );
        })}
        <button type="button" className="b" style={{ justifySelf: 'start' }} disabled={creerRubrique.isPending}
                onClick={() => { setFiltre('tous'); creerRubrique.mutate({ libelle: 'Nouvelle rubrique' }, err); }}><Ic n="plus" />Rubrique</button>
      </div>
    </div>
  );
}

const enBref = (x: BilanTest) => [
  x.mesure === 'aucune' ? 'Ressenti seul' : (x.mesure === 'reps' ? 'Répétitions' : 'Secondes') + (x.bilateral ? ', gauche et droite' : ''),
  x.vues.length > 0 && `vidéo ${x.vues.join(', ')}`,
  x.medias.length > 0 && plur(x.medias.length, 'photo'),
  x.retire && 'retiré',
].filter(Boolean).join(', ');

function Test({ x, modeleId, ouvert, onOuvrir }: { x: BilanTest; modeleId: string; ouvert: boolean; onOuvrir: () => void }) {
  const confirm = useConfirm();
  const patch = usePatchTest(modeleId);
  const supprimer = useSupprimerTest(modeleId);
  const ecrire = (corps: Parameters<typeof patch.mutate>[0]['corps']) => patch.mutate({ testId: x.id, corps }, err);
  const effacer = async () => {
    if (await confirm({ title: `Supprimer le test « ${x.libelle} » ?` })) supprimer.mutate(x.id, err);
  };
  /** Un champ vidé vaut « rien » : `null`, jamais une chaîne vide. */
  const texte = (cle: 'materiel' | 'cible', nom: string, invite?: string) => (
    <label>{nom}<Champ className="in" label={nom} placeholder={invite} valeur={x[cle] ?? ''} onValider={v => ecrire({ [cle]: v || null })} /></label>
  );
  const charge = (v: string) => {
    const n = v === '' ? null : Number(v.replace(',', '.'));
    if (n === null || Number.isFinite(n)) ecrire({ chargeKg: n });
  };

  return (
    <div className={`tst ${x.retire ? 'ret' : ''}`}>
      <div className="li" style={{ borderTop: 0 }}>
        <button type="button" className="ouvre" aria-expanded={ouvert} onClick={onOuvrir}><b>{x.libelle || 'Sans nom'}</b><br /><small>{enBref(x)}</small></button>
        <button type="button" className="b p" onClick={() => ecrire({ retire: !x.retire })}>{x.retire ? 'Remettre' : 'Retirer'}</button>
      </div>
      {ouvert && (
        <div className="dedans">
          <div className="fl">
            <label>Nom du test<Champ className="in" label="Nom du test" valeur={x.libelle} onValider={v => ecrire({ libelle: v })} /></label>
          </div>
          <div className="fl">
            <label>Consigne<Zone label="Consigne" valeur={x.protocole ?? ''} onValider={v => ecrire({ protocole: v || null })} /></label>
            <label>Ce qu'on recherche<Zone label="Ce qu'on recherche" valeur={x.recherche ?? ''} onValider={v => ecrire({ recherche: v || null })} /></label>
          </div>
          <div className="gestes" style={{ marginTop: 0 }}>
            <div className="lab">Mesure<Seg valeur={x.mesure} choix={MESURES} onChoisir={v => ecrire({ mesure: v })} label="Mesure" /></div>
            {/* Deux côtés n'ont de sens que s'il y a une mesure à y mettre : le serveur le refuse sinon. */}
            {x.mesure !== 'aucune' && (
              <button type="button" className="sw" role="switch" aria-checked={x.bilateral} style={{ width: 'auto', alignSelf: 'end' }} onClick={() => ecrire({ bilateral: !x.bilateral })}><span>Gauche et droite</span><i /></button>
            )}
          </div>
          <div className="fl">
            <label>Charge, kg<Champ className="in" inputMode="decimal" label="Charge, kg" valeur={x.chargeKg?.toString() ?? ''} onValider={charge} /></label>
            {texte('materiel', 'Matériel')}
            {texte('cible', 'Cible', 'ex. 60 s')}
          </div>
          <div className="lab">Vidéos demandées à l'athlète
            <div className="ma" style={{ margin: 0 }}>
              {VUES.map(v => {
                const pris = x.vues.includes(v);
                return <button key={v} type="button" className="b p" aria-pressed={pris} onClick={() => ecrire({ vues: pris ? x.vues.filter(o => o !== v) : [...x.vues, v] })}>Vidéo de {v}</button>;
              })}
            </div>
          </div>
          <div className="repris"><MediaDuTest test={x} onChoisir={ids => ecrire({ mediaIds: ids })} /></div>
          <button type="button" className="b p x" style={{ justifySelf: 'start' }} onClick={() => void effacer()}><Ic n="bin" />Supprimer le test</button>
        </div>
      )}
    </div>
  );
}
