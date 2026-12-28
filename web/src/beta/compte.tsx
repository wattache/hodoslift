import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import type { CoachProfilePatch } from '@/api/types';
import { useMyCoachProfile, usePatchMyCoachProfile, useUploadMyCoachPhoto } from '@/api/hooks/use-coach-profile';
import { useMe } from '@/api/hooks/use-me';
import { toastSaveError } from '@/lib/save-error';
import { LANGUES, langue } from '../../landing/langues.js';
import { Menu, Seg } from './briques';
import { Burger } from './coque';
import { Ic } from './icones';
import './lot-d.css';

/* ── Documentation ── */

/** Le texte est celui de l'app (`doc.*`) : une seule rédaction de la règle.
 *  Une ligne = une règle ; un triplet = un cas, son résultat, et parfois ce qu'on croirait à tort. */
type Ligne = string | readonly [cas: string, resultat: string, piege?: string];
const SECTIONS: readonly { id: string; titre: string; lignes: readonly Ligne[] }[] = [
  { id: 'tonnage', titre: 'Tonnage', lignes: ['definition', ['ex1Cas', 'ex1Res', 'ex1Piege'], 'realise', 'fourchette', ['ex2Cas', 'ex2Res'], 'sansCharge'] },
  { id: 'series', titre: 'Séries comptées', lignes: ['sansEchec', ['ex1Cas', 'ex1Res'], 'avecEchec', ['ex2Cas', 'ex2Res'], ['ex3Cas', 'ex3Res', 'ex3Piege'], 'pasUnFiltre'] },
  { id: 'records', titre: 'Records calculés', lignes: ['serieePasLigne', 'sansDetail', 'avecDetail', ['ex1Cas', 'ex1Res'], 'retenu', ['ex2Cas', 'ex2Res', 'ex2Piege']] },
  { id: 'allTime', titre: 'Records all-time', lignes: ['aLaMain', 'identite', ['ex1Cas', 'ex1Res'], 'pasLeRM'] },
  { id: 'horsCompte', titre: 'Hors des courbes', lignes: ['echauffement', 'secondes', 'variante'] },
];

export function Documentation() {
  const { t } = useTranslation();
  const [id, setId] = useState('tonnage');
  const s = SECTIONS.find(x => x.id === id)!;
  return (
    <div className="pg dc">
      <h1 className="cd"><Burger />Documentation</h1>
      <div className="row"><Seg label="Section" valeur={id} onChoisir={setId} choix={SECTIONS.map(x => [x.id, x.titre] as const)} /></div>
      <section className="card">
        <div className="ch"><h3>{t(`doc.${id}.titre`)}</h3></div>
        {s.lignes.map((l, i) => typeof l === 'string'
          ? <p key={l} className={i === 0 ? 'une' : ''}>{t(`doc.${id}.${l}`)}</p>
          : (
            <div key={l[0]} className="cas">
              <span>{t(`doc.${id}.${l[0]}`)}</span><b>{t(`doc.${id}.${l[1]}`)}</b>
              {l[2] && <p className="piege">{t(`doc.${id}.${l[2]}`)}</p>}
            </div>
          ))}
      </section>
    </div>
  );
}

/* ── Ma page publique ── */

const SLUG_VALIDE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SITE = 'french-forge.com';
const RECORDS = ['muscleUp', 'pullUp', 'chinUp', 'dip', 'squat', 'benchPress', 'deadlift'] as const;
const slugifier = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const court = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** Le formulaire à gauche, ce que le public lira à droite.
 *  ⚠️ L'adresse ne s'envoie qu'à la création : le lien circule, il ne change plus. */
export function MaPage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { data: profil, isPending } = useMyCoachProfile();
  const patch = usePatchMyCoachProfile();
  const upload = useUploadMyCoachPhoto();
  const fichier = useRef<HTMLInputElement>(null);
  const existe = Boolean(profil);
  const [form, setForm] = useState({ slug: '', accroche: '', bio: '', instagram: '' });
  const [langues, setLangues] = useState<string[]>([]);
  // L'adresse de la photo ne change pas quand on la remplace : ce rang force sa relecture.
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!profil) return;
    setForm({ slug: profil.slug, accroche: profil.accroche ?? '', bio: profil.bio ?? '', instagram: profil.instagram ?? '' });
    setLangues(profil.langues ?? []);
  }, [profil]);

  const slug = existe ? form.slug : slugifier(form.slug);
  const invalide = !existe && form.slug.trim() !== '' && !SLUG_VALIDE.test(slug);
  const poser = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const nomDe = (code: string) => { const l = langue(code); return String(t(`coach.langues.${l.code}`, l.nom)); };
  const records = RECORDS.map(k => [k, profil?.oneRm?.[k as keyof typeof profil.oneRm] ?? 0] as const).filter(([, v]) => v);

  const enregistrer = () => {
    if (!existe && !slug) { toast.error(t('coach.choisisUneAdresse')); return; }
    const corps: CoachProfilePatch = {
      accroche: form.accroche.trim() || null, bio: form.bio.trim() || null,
      instagram: form.instagram.trim() || null, langues: langues.length ? langues : null,
    };
    if (!existe) corps.slug = slug;
    patch.mutate(corps, { onSuccess: () => toast.success(t('coach.pagePubliqueMiseAJour')), onError: toastSaveError });
  };
  const envoyer = (f: File) => upload.mutate(f, {
    onSuccess: () => { setRev(v => v + 1); toast.success('Photo mise en ligne.'); }, onError: toastSaveError,
  });
  const nom = me?.displayName ?? '';

  return (
    <div className="pg">
      <h1 className="cd"><Burger />Ma page publique<span className="nb">Visible de tous, sans compte</span>
        <span className="r1"><button type="button" className="b o" disabled={isPending || patch.isPending || invalide} onClick={enregistrer}>Enregistrer</button></span>
      </h1>
      {!isPending && (
        <div className="corps">
          <section className="card c6">
            <div className="fl une-col">
              {existe ? (
                <div className="lab">Adresse de la page<a className="ac" href={`https://${SITE}/coachs/${profil!.slug}`} target="_blank" rel="noreferrer">{SITE}/coachs/{profil!.slug}</a></div>
              ) : (
                <label>Adresse de la page
                  <input className="in" value={form.slug} onChange={poser('slug')} placeholder="prenom-nom" />
                  <span className={`pt ${invalide ? 'red' : ''}`}>{form.slug.trim() ? `${SITE}/coachs/${slug || '…'}` : t('coach.minusculesEtTirets')} Elle ne changera plus.</span>
                </label>
              )}
              <label>Une ligne sur toi<input className="in" value={form.accroche} onChange={poser('accroche')} placeholder={t('coach.accrochePlaceholder')} /></label>
              <label>Bio<textarea className="in" rows={5} value={form.bio} onChange={poser('bio')} placeholder={t('coach.bioPlaceholder')} /></label>
              <label>Instagram<input className="in" type="url" value={form.instagram} onChange={poser('instagram')} placeholder={t('coach.instagramPlaceholder')} /></label>
              <div className="lab">Langues
                <div className="ma ma-0">
                  {langues.map(c => <button key={c} type="button" className="b p" aria-label={t('coach.retirerLangue', { nom: nomDe(c) })} onClick={() => setLangues(l => l.filter(x => x !== c))}>{nomDe(c)}<Ic n="x" /></button>)}
                  <Menu recherche="Chercher" entrees={() => LANGUES.filter(l => !langues.includes(l.code)).map(l => ({ t: nomDe(l.code), f: () => setLangues(v => [...v, l.code]) }))}>
                    <button type="button" className="b p"><Ic n="plus" />Langue</button>
                  </Menu>
                </div>
              </div>
              <div className="lab">Photo
                <div className="ma ma-0">
                  <input ref={fichier} type="file" accept="image/png" hidden aria-label={t('coach.choisirUnePhoto')}
                         onChange={e => { const f = e.target.files?.[0]; if (f) envoyer(f); e.target.value = ''; }} />
                  <button type="button" className="b p" disabled={!existe || upload.isPending} onClick={() => fichier.current?.click()}>{profil?.photoUrl ? 'Changer la photo' : 'Choisir une photo'}</button>
                </div>
                <span className="pt">{existe ? t('coach.photoContraintes') : t('coach.enregistreDAbordTaPage')}</span>
              </div>
            </div>
          </section>
          <section className="card c6 aper" aria-label="Aperçu de la page">
            <div className="ch"><span className="ter pt">Aperçu, {SITE}/coachs/{slug || '…'}</span></div>
            {profil?.photoUrl ? <img className="ph" src={`${profil.photoUrl}?v=${rev}`} alt="" /> : <div className="ph" aria-hidden>{nom.charAt(0)}</div>}
            <h2>{nom}</h2>
            {form.accroche && <p className="ac acc">{form.accroche}</p>}
            {form.bio ? <p className="bio">{form.bio}</p> : <p className="bio ter">Ta bio s'affichera ici.</p>}
            {records.length > 0 && (
              <>
                <div className="stt">{records.map(([k, v]) => <div key={k}><small>{t(`coach.records.${k}`)}</small><b className="moy">{String(v).replace('.', ',')}</b><span className="un">kg</span></div>)}</div>
                <p className="ter pt">Repris de ta table de 1RM, mis à jour chaque nuit.</p>
              </>
            )}
            {langues.length > 0 && <p className="mut">{langues.map(nomDe).join(', ')}</p>}
            {form.instagram && <p className="ac">{court(form.instagram)}</p>}
          </section>
        </div>
      )}
    </div>
  );
}
