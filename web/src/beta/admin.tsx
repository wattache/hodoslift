import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import { ApiError } from '@/api/client';
import { useAccesSupport, useAnnuaireAthletes, useArchiverAthlete, useReassignCoach } from '@/api/hooks/use-athletes';
import { useLibrary } from '@/api/hooks/use-library';
import { useMe } from '@/api/hooks/use-me';
import { useStructure } from '@/api/hooks/use-structure-choisie';
import { useAjouterALEquipe, useSetUserAdminStructure, useSetUserCoach, useSetUserKine, useUsers } from '@/api/hooks/use-users';
import { usePoserVariantesComptees, useVariantesComptees } from '@/api/hooks/use-variantes-comptees';
import type { AthleteAnnuaire, EquipeAjout, UserRow } from '@/api/types';
import { formatMoment } from '@/lib/dates-ui';
import { Fenetre, Recherche, Seg, Vide, useLarge } from './briques';
import { useRegard } from './contexte';
import { Burger } from './coque';
import './lot-d.css';

/** Le titre, les deux onglets, et ce que l'onglet ajoute sur la même rangée. */
function Tete({ onglet, children }: { onglet: 'equipe' | 'variantes'; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <>
      <h1 className="cd"><Burger />Admin</h1>
      <div className="row">
        <Seg label="Section" valeur={onglet} choix={[['equipe', 'Équipe'], ['variantes', 'Variantes de records']]}
             onChoisir={v => void navigate(v === 'equipe' ? '/admin' : '/admin/variantes')} />
        {children}
      </div>
    </>
  );
}

/* ── L'équipe ── */

type Filtre = 'equipe' | 'athletes' | 'coachs' | 'kines' | 'sans-role';

/** Un compte, une fiche d'athlète, ou les deux liés. `…Ailleurs` : ses rôles dans les autres structures. */
interface Personne {
  cle: string; uid: string | null; nom: string; email: string;
  isAdmin: boolean; coach: boolean; kine: boolean; adminIci: boolean;
  coachAilleurs: string[]; kineAilleurs: string[]; athleteAilleurs: string[];
  fiche: AthleteAnnuaire | null;
}
const nomDe = (u: UserRow) => u.displayName || u.email || u.uid;
const initiales = (nom: string) => nom.split(/\s+/).filter(Boolean).slice(0, 2).map(m => m[0]).join('').toUpperCase() || '?';
const aUnRole = (p: Personne) => Boolean(p.fiche || p.coach || p.kine);
const sansRole = (p: Personne) => !aUnRole(p) && p.coachAilleurs.length + p.kineAilleurs.length + p.athleteAilleurs.length === 0;
const FILTRES: Record<Filtre, (p: Personne) => boolean> = {
  equipe: aUnRole, athletes: p => !!p.fiche, coachs: p => p.coach && !!p.uid, kines: p => p.kine, 'sans-role': sansRole,
};

export function Admin() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { courante } = useStructure();
  const slug = courante?.slug;
  // L'admin de la plateforme voit tous les comptes ; celui d'une structure, les siens.
  const plateforme = !!me?.isAdmin;
  const isAdmin = plateforme || !!courante?.isAdmin;
  const { data: users = [], isLoading: l1 } = useUsers(isAdmin, plateforme ? undefined : slug);
  const { data: athletes = [], isLoading: l2 } = useAnnuaireAthletes(isAdmin);
  const [filtre, setFiltre] = useState<Filtre>('equipe');
  const [q, setQ] = useState('');
  const [choix, setChoix] = useState<string | null>(null);
  const [ajout, setAjout] = useState(false);
  const large = useLarge(900);
  const nomDeStructure = (s: string) => me?.structures.find(x => x.slug === s)?.nom ?? s;

  const personnes = useMemo<Personne[]>(() => {
    const ficheDe = new Map(athletes.filter(a => a.linkedUserId).map(a => [a.linkedUserId!, a]));
    return [
      ...users.map<Personne>(u => ({
        cle: u.uid, uid: u.uid, nom: nomDe(u), email: u.email, isAdmin: u.isAdmin,
        coach: slug ? u.coachStructures.includes(slug) : u.isCoach,
        kine: slug ? u.kineStructures.includes(slug) : u.isKine,
        adminIci: Boolean(slug && u.adminStructures.includes(slug)),
        coachAilleurs: u.coachStructures.filter(x => x !== slug),
        kineAilleurs: u.kineStructures.filter(x => x !== slug),
        athleteAilleurs: u.athleteStructures.filter(x => x !== slug),
        fiche: ficheDe.get(u.uid) ?? null,
      })),
      ...athletes.filter(a => !a.linkedUserId).map<Personne>(a => ({
        cle: `fiche:${a.id}`, uid: null, nom: `${a.firstName} ${a.lastName ?? ''}`.trim(), email: a.email ?? '',
        isAdmin: false, coach: false, kine: false, adminIci: false, coachAilleurs: [], kineAilleurs: [], athleteAilleurs: [], fiche: a,
      })),
    ].sort((a, b) => a.nom.localeCompare(b.nom));
  }, [users, athletes, slug]);

  const cherche = q.trim().toLowerCase();
  // Une recherche porte sur tout le monde, quel que soit le filtre.
  const liste = cherche ? personnes.filter(p => `${p.nom} ${p.email}`.toLowerCase().includes(cherche)) : personnes.filter(FILTRES[filtre]);
  const p = personnes.find(x => x.cle === choix) ?? (large ? liste[0] : undefined);
  const vide = !l1 && !l2 && (!isAdmin || personnes.length === 0);
  const F: [Filtre, string][] = [['equipe', 'Équipe'], ['athletes', 'Athlètes'], ['coachs', 'Coachs'], ['kines', 'Kinés'],
    ...(plateforme ? [['sans-role', 'Sans rôle'] as [Filtre, string]] : [])];

  if (!large && p) {
    return (
      <div className="pg">
        <Tete onglet="equipe"><button type="button" className="b" onClick={() => setChoix(null)}>Toute l'équipe</button></Tete>
        <Fiche key={p.cle} p={p} personnes={personnes} plateforme={plateforme} slug={slug} nomDeStructure={nomDeStructure} onOuvrir={setChoix} />
      </div>
    );
  }
  return (
    <div className="pg">
      <Tete onglet="equipe">
        {!vide && <Seg label="Filtre" valeur={cherche ? null : filtre} onChoisir={v => { setFiltre(v); setQ(''); setChoix(null); }}
                       choix={F.map(([v, l]) => [v, `${l} ${personnes.filter(FILTRES[v]).length}`] as const)} />}
        <div className="r1">
          <Recherche valeur={q} onChange={v => { setQ(v); setChoix(null); }} invite="Nom ou email" />
          {isAdmin && slug && <button type="button" className="b o" onClick={() => setAjout(true)}>Ajouter à l'équipe</button>}
        </div>
      </Tete>
      {vide ? <Vide ic="admin" titre="Rien à montrer">{t('admin.donneesIndisponibles')}</Vide> : (
        <div className="duo">
          <section className="card tab gens" aria-label="Personnes">
            {liste.map(x => (
              <button key={x.cle} type="button" className="pers" aria-current={x.cle === p?.cle || undefined} onClick={() => setChoix(x.cle)}>
                <span className="av" aria-hidden>{initiales(x.nom)}</span>
                <span className="g1"><b>{x.nom}</b><small>{x.email || 'Pas de compte'}</small></span>
                <span className="mut pt">{titres(x)}</span>
              </button>
            ))}
            {!l1 && !l2 && liste.length === 0 && <p className="vide">Personne ne correspond.</p>}
          </section>
          {p && <Fiche key={p.cle} p={p} personnes={personnes} plateforme={plateforme} slug={slug} nomDeStructure={nomDeStructure} onOuvrir={setChoix} />}
        </div>
      )}
      {ajout && slug && <AjoutEquipe slug={slug} structure={nomDeStructure(slug)} onFermer={() => setAjout(false)}
                                     onAjoute={uid => { setQ(''); setFiltre('equipe'); setChoix(uid); }} />}
    </div>
  );
}

const titres = (p: Personne) => [p.fiche && 'Athlète', p.coach && 'Coach', p.kine && 'Kiné', (p.isAdmin || p.adminIci) && 'Admin'].filter(Boolean).join(', ');

function Role({ nom, aide, oui, fige, onChange }: { nom: string; aide: string; oui: boolean; fige: boolean; onChange?: (v: boolean) => void }) {
  return (
    <button type="button" className="sw" role="switch" aria-checked={oui} aria-label={nom} disabled={fige} onClick={() => onChange?.(!oui)}>
      <span>{nom}<small>{aide}</small></span><i className={fige ? 'fige' : ''} />
    </button>
  );
}

function Fiche({ p, personnes, plateforme, slug, nomDeStructure, onOuvrir }: {
  p: Personne; personnes: Personne[]; plateforme: boolean; slug: string | undefined; nomDeStructure: (s: string) => string; onOuvrir: (cle: string) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setSelectedId } = useRegard();
  const poserCoach = useSetUserCoach();
  const poserKine = useSetUserKine();
  const poserAdmin = useSetUserAdminStructure();
  const reaffecter = useReassignCoach();
  const support = useAccesSupport();
  const archiver = useArchiverAthlete();
  const occupe = [poserCoach, poserKine, poserAdmin, reaffecter, support, archiver].some(m => m.isPending);
  const onError = (e: unknown) => { toast.error(e instanceof Error ? e.message : t('misc.roleChangeFailed')); };
  const sansCompte = p.uid === null;
  const f = p.fiche;
  const coachs = personnes.filter(FILTRES.coachs);
  const suivis = p.uid && p.coach ? personnes.filter(x => x.fiche?.coachId === p.uid) : [];
  const patients = p.uid && p.kine ? personnes.filter(x => x.fiche?.kineUid === p.uid) : [];
  const chez = (cle: string, S: string[]) => S.map(s => t(cle, { structure: nomDeStructure(s) })).join(', ');
  const verrou = p.isAdmin && p.coach;

  return (
    <section className="card" aria-label={p.nom}>
      <div className="ch">
        <span className="av gd" aria-hidden>{initiales(p.nom)}</span>
        <div className="g1"><h3>{p.nom}</h3><span className="mut">{[p.email, f && (f.linkedUserId ? 'compte lié' : 'jamais connecté')].filter(Boolean).join(', ')}</span></div>
      </div>
      <Role nom="Athlète" oui={!!f} fige
            aide={f ? 'Suit un programme' : p.athleteAilleurs.length ? chez('admin.athleteChez', p.athleteAilleurs) : t('admin.athleteNonCommutable')} />
      <Role nom="Coach" oui={p.coach} fige={sansCompte || occupe || verrou}
            aide={verrou ? t('admin.compteAdminNonRetirable') : p.coachAilleurs.length ? chez('admin.coachChez', p.coachAilleurs) : sansCompte ? t('admin.sansCompte') : 'Encadre des athlètes'}
            onChange={v => p.uid && poserCoach.mutate({ uid: p.uid, isCoach: v, structure: slug }, { onError })} />
      <Role nom="Kiné" oui={p.kine} fige={sansCompte || occupe}
            aide={p.kineAilleurs.length ? chez('admin.kineChez', p.kineAilleurs) : sansCompte ? t('admin.sansCompte') : 'Suivi santé des athlètes'}
            onChange={v => p.uid && poserKine.mutate({ uid: p.uid, isKine: v, structure: slug }, { onError })} />
      {plateforme && slug && (
        <Role nom={t('admin.adminIci', { structure: nomDeStructure(slug) })} oui={p.isAdmin || p.adminIci} fige={p.isAdmin || sansCompte || occupe}
              aide={p.isAdmin ? t('admin.adminIciPlateforme') : sansCompte ? t('admin.sansCompte') : "Compose l'équipe et règle les variantes de records"}
              onChange={v => p.uid && poserAdmin.mutate({ uid: p.uid, structure: slug, isAdmin: v }, { onError })} />
      )}

      {plateforme && f && (
        <div className="bloc">
          <div className="fl">
            <label>Coach qui le suit
              <select className="in" value={f.coachId ?? ''} disabled={occupe}
                      onChange={e => { if (e.target.value) reaffecter.mutate({ athleteId: f.id, coachUid: e.target.value }, { onError }); }}>
                {!coachs.some(c => c.uid === f.coachId) && <option value="">{t('admin.coachInconnu')}</option>}
                {coachs.map(c => <option key={c.uid} value={c.uid!}>{c.nom}</option>)}
              </select>
            </label>
          </div>
          <div className="ma">
            <button type="button" className="b" disabled={occupe} onClick={() => archiver.mutate({ athleteId: f.id, archive: !f.archiveLe }, { onError })}>{f.archiveLe ? 'Réactiver la fiche' : 'Archiver la fiche'}</button>
            {f.supportJusquAu
              ? <button type="button" className="b" aria-pressed disabled={occupe} onClick={() => support.mutate({ athleteId: f.id, ouvrir: false }, { onError })}>Fermer l'accès support</button>
              : <button type="button" className="b" disabled={occupe}
                        onClick={() => support.mutate({ athleteId: f.id, ouvrir: true }, { onError, onSuccess: () => { setSelectedId(f.id); void navigate('/dashboard'); } })}>Accès support 24 h</button>}
          </div>
          <p className="mut">{[f.archiveLe && t('admin.archiveeLe', { quand: formatMoment(f.archiveLe) }),
            f.supportJusquAu ? t('admin.supportJusquAu', { quand: formatMoment(f.supportJusquAu) }) : t('admin.supportExplication')].filter(Boolean).join(' ')}</p>
        </div>
      )}
      {p.coach && <Suivis titre={`Athlètes suivis, ${suivis.length}`} gens={suivis} onOuvrir={onOuvrir} />}
      {patients.length > 0 && <Suivis titre={`Suivis kiné, ${patients.length}`} gens={patients} onOuvrir={onOuvrir} />}
    </section>
  );
}

function Suivis({ titre, gens, onOuvrir }: { titre: string; gens: Personne[]; onOuvrir: (cle: string) => void }) {
  return (
    <div className="bloc">
      <h4>{titre}</h4>
      {gens.length > 0 && <div className="ma ma-0">{gens.map(a => <button key={a.cle} type="button" className="b p" onClick={() => onOuvrir(a.cle)}>{a.nom}</button>)}</div>}
    </div>
  );
}

function AjoutEquipe({ slug, structure, onAjoute, onFermer }: { slug: string; structure: string; onAjoute: (uid: string) => void; onFermer: () => void }) {
  const { t } = useTranslation();
  const ajouter = useAjouterALEquipe();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<EquipeAjout['role']>('coach');
  const valide = email.includes('@') && !ajouter.isPending;
  const envoyer = () => {
    if (!valide) return;
    ajouter.mutate({ structure: slug, email: email.trim(), role }, {
      onSuccess: u => {
        toast.success(t(role === 'coach' ? 'admin.ajouteCoach' : 'admin.ajouteKine', { nom: nomDe(u), structure }));
        onAjoute(u.uid);
        onFermer();
      },
      onError: e => toast.error(e instanceof ApiError && e.code === 'utilisateur_introuvable' ? t('admin.ajouterPasDeCompte')
        : e instanceof Error ? e.message : t('misc.roleChangeFailed')),
    });
  };
  return (
    <Fenetre ouverte onFermer={onFermer} titre={t('admin.ajouterTitre', { structure })} aide={t('admin.ajouterAide')}>
      <form onSubmit={e => { e.preventDefault(); envoyer(); }}>
        <label>{t('admin.ajouterEmail')}<input type="email" autoComplete="off" autoFocus value={email} onChange={e => setEmail(e.target.value)} /></label>
        <div className="fen-bl"><Seg plein label="À quel titre" valeur={role} onChoisir={setRole} choix={[['coach', 'Coach'], ['kine', 'Kiné']]} /></div>
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!valide}>Ajouter</button>
        </div>
      </form>
    </Fenetre>
  );
}

/* ── Les variantes qui font un record ── */

export function AdminVariantes() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { courante } = useStructure();
  const isAdmin = Boolean(me?.isAdmin || courante?.isAdmin);
  const slug = courante?.slug ?? null;
  const { data: regle, isError } = useVariantesComptees(slug, isAdmin);
  const { data: bibliotheque } = useLibrary();
  const poser = usePoserVariantesComptees(slug);
  const [choisi, setMouvement] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const M = regle?.mouvements ?? [];
  const m = M.find(x => x.mouvement === choisi) ?? M[0];
  // Une variante cochée puis sortie de la bibliothèque reste décochable.
  const options = [...new Set([...(bibliotheque?.variantes ?? []).map(v => v.name), ...(m?.variantes ?? [])])]
    .sort((a, b) => a.localeCompare(b)).filter(v => v.toUpperCase().includes(q.trim().toUpperCase()));
  const basculer = (v: string) => m && poser.mutate(
    { mouvements: [{ mouvement: m.mouvement, variantes: m.variantes.includes(v) ? m.variantes.filter(x => x !== v) : [...m.variantes, v] }] },
    { onError: () => toast.error(t('adminVariantes.echec')) });

  return (
    <div className="pg">
      <Tete onglet="variantes">
        {m && <Seg label="Mouvement" valeur={m.mouvement} onChoisir={setMouvement} choix={M.map(x => [x.mouvement, `${x.mouvement} ${x.variantes.length}`] as const)} />}
        {m && <div className="r1"><Recherche valeur={q} onChange={setQ} invite="Chercher une variante" /></div>}
      </Tete>
      {!isAdmin || isError ? <Vide ic="admin" titre="Rien à montrer">{t(isAdmin ? 'admin.donneesIndisponibles' : 'adminVariantes.reserve')}</Vide> : m && (
        <section className="card">
          <p className="mut" style={{ marginBottom: 8 }}>{t('adminVariantes.explication')}</p>
          <div className="fl var">
            {options.map(v => (
              <button key={v} type="button" className="sw" role="switch" aria-checked={m.variantes.includes(v)} disabled={poser.isPending} onClick={() => basculer(v)}>
                <span>{v}</span><i />
              </button>
            ))}
          </div>
          {options.length === 0 && <p className="mut">{t('adminVariantes.aucune')}</p>}
        </section>
      )}
    </div>
  );
}
