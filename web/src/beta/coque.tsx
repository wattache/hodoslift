import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { useCreateAthlete } from '@/api/hooks/use-athletes';
import { useCompetitions } from '@/api/hooks/use-competitions';
import { useGuichet } from '@/api/hooks/use-guichet';
import { useStructure } from '@/api/hooks/use-structure-choisie';
import type { Athlete } from '@/api/types';
import { useAuth } from '@/auth/auth-context';
import { BandeauChrono, ChronoProvider, EspaceDuChrono, useChrono } from '@/components/chrono';
import { nextCompetitionOf, nomAffiche, routeApresChangementDAthlete } from '@/lib/athlete';
import { toastSaveError } from '@/lib/save-error';
import { useLocalStorageState } from '@/lib/storage';
import { Fenetre, Menu, useLarge, type Entree } from './briques';
import { useRegard, type Mode } from './contexte';
import { AUJ, daysBetween } from './dates';
import { Ic, PlancheDIcones, Symbole } from './icones';

type Theme = 'dark' | 'light';
const estTheme = (v: unknown): v is Theme => v === 'dark' || v === 'light';

export const prenom = (a: Pick<Athlete, 'firstName'>) => nomAffiche(a.firstName);
export const nomComplet = (a: Pick<Athlete, 'firstName' | 'lastName'>) => `${nomAffiche(a.firstName)} ${nomAffiche(a.lastName)}`.trim();

interface Cadre {
  ouvrirMenu: () => void;
  /** Un écran large (la semaine en édition) demande au menu de se réduire. */
  serrer: (v: boolean) => void;
  haut: () => void;
}
const CadreContext = createContext<Cadre>({ ouvrirMenu: () => {}, serrer: () => {}, haut: () => {} });
export const useCadre = () => useContext(CadreContext);

/** Ce qui demande un geste, par athlète : la file du guichet, relue par personne. */
export function useAVoir() {
  const { data } = useGuichet();
  return useMemo(() => {
    const m = new Map<string, { douleur: boolean; semaine: boolean; seances: number; note: number | null }>();
    for (const d of data?.dossiers ?? []) {
      const e = m.get(d.athlete.athleteId) ?? { douleur: false, semaine: false, seances: 0, note: null };
      if (d.type === 'douleur') {
        e.douleur = true;
        e.note = Math.max(e.note ?? 0, ...d.douleurs.map(x => x.intensite ?? 0));
      }
      if (d.type === 'semaine') e.semaine = true;
      if (d.type === 'seance') e.seances += 1;
      m.set(d.athlete.athleteId, e);
    }
    return m;
  }, [data]);
}

const ONGLETS = [
  { to: '/dashboard', t: 'Aperçu', at: 'Accueil', ic: 'grille' },
  { to: '/training', t: 'Entraînement', at: 'Séances', ic: 'halt' },
  { to: '/tracker', t: 'Tracker', at: 'Tracker', ic: 'act' },
  { to: '/calendar', t: 'Calendrier', at: 'Calendrier', ic: 'cal' },
  { to: '/kine', t: 'Kiné', at: 'Kiné', ic: 'coeur' },
  { to: '/profil', t: 'Profil', at: 'Profil', ic: 'user' },
] as const;

function Lien({ to, ic, children }: { to: string; ic: string; children: string }) {
  return <NavLink to={to} title={children}><Ic n={ic} /><span>{children}</span></NavLink>;
}

export function Coque() {
  const [theme, setTheme] = useLocalStorageState<Theme>('eitri-theme', 'dark', estTheme);
  const [etroit, setEtroit] = useLocalStorageState<boolean>('hl-menu-etroit', false, (v): v is boolean => typeof v === 'boolean');
  const [demande, setDemande] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const { pathname } = useLocation();
  const defil = useRef<HTMLDivElement>(null);
  const r = useRegard();
  const large = useLarge();

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#dfe6ea' : '#080a0c');
  }, [theme]);
  useEffect(() => { setOuvert(false); defil.current?.scrollTo(0, 0); }, [pathname]);
  // La hauteur de la barre basse, lue par le chrono et les toasts.
  const barre = !large && !r.staff;
  useEffect(() => {
    if (!barre) return;
    const st = document.documentElement.style;
    st.setProperty('--barre-basse', '84px');
    return () => { st.removeProperty('--barre-basse'); };
  }, [barre]);

  const cadre = useMemo<Cadre>(() => ({
    ouvrirMenu: () => setOuvert(true), serrer: setDemande, haut: () => defil.current?.scrollTo(0, 0),
  }), []);

  return (
    <ChronoProvider>
      <CadreContext.Provider value={cadre}>
        <PlancheDIcones />
        <div className="cadre">
          <div className={`app ${large && (etroit || demande) ? 'etroit' : ''}`}>
            <aside className={`side ${ouvert ? 'ouv' : ''}`} aria-label="Menu">
              <div className="logo"><Symbole /><span>HodosLift</span>
                <button type="button" className="i" aria-label="Réduire ou ouvrir le menu" title="Réduire ou ouvrir le menu"
                        onClick={() => { if (demande) { setDemande(false); setEtroit(false); } else setEtroit(v => !v); }}>
                  <Ic n="panneau" />
                </button>
              </div>
              {r.staff ? <MenuDuStaff /> : <MenuDeLAthlete />}
              <Compte theme={theme} setTheme={setTheme} />
            </aside>
            <div className="voile" onClick={() => setOuvert(false)} />
            <div className="defil" ref={defil}>
              <main className="page"><Outlet /><EspaceDuChrono /></main>
            </div>
          </div>
          {!r.staff && (
            <nav className="bas" aria-label="Onglets">
              {ONGLETS.slice(0, 5).map(o => <NavLink key={o.to} to={o.to}><Ic n={o.ic} />{o.at}</NavLink>)}
            </nav>
          )}
        </div>
        <BandeauChrono />
      </CadreContext.Provider>
    </ChronoProvider>
  );
}

function MenuDeLAthlete() {
  const r = useRegard();
  return (
    <>
      <nav className="nav">{ONGLETS.slice(0, 5).map(o => <Lien key={o.to} to={o.to} ic={o.ic}>{o.at}</Lien>)}</nav>
      <h4>Et aussi</h4>
      <nav className="nav">
        <Lien to="/competitions" ic="cup">Compétitions</Lien>
        {r.me?.isAdmin && <Lien to="/library" ic="lib">Bibliothèque</Lien>}
        <Lien to="/documentation" ic="doc">Documentation</Lien>
      </nav>
      <div style={{ flex: 1 }} />
    </>
  );
}

/** Choisir un athlète, et rester sur la même vue quand elle existe pour lui. */
export function useOuvrirAthlete() {
  const r = useRegard();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (id: string, vers?: string) => {
    if (id !== r.selectedId) r.setSelectedId(id);
    void navigate(vers ?? (pathname === '/profil' ? '/profil' : routeApresChangementDAthlete(pathname)));
  };
}

export function useListeAthletes(): Entree[] {
  const r = useRegard();
  const ouvrir = useOuvrirAthlete();
  return r.athletes.filter(a => !a.archiveLe)
    .map(a => ({ t: nomComplet(a), on: a.id === r.selectedId, f: () => ouvrir(a.id) }));
}

function MenuDuStaff() {
  const r = useRegard();
  const { kineSeul } = r;
  const chercher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); chercher.current?.click(); } };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, []);
  const aVoir = useAVoir();
  const ouvrir = useOuvrirAthlete();
  const liste = useListeAthletes();
  const { pathname } = useLocation();
  const [ajout, setAjout] = useState(false);
  const dansLEspace = ONGLETS.some(o => pathname.startsWith(o.to));
  const outils = kineSeul
    ? [['/signalements', 'coeur', 'Pôle santé'], ['/bilan-modeles', 'doc', 'Modèles de bilan'], ['/library', 'lib', 'Bibliothèque'], ['/competitions', 'cup', 'Compétitions']]
    : [...(r.me?.isCoach || r.me?.isAdmin ? [['/library', 'lib', 'Bibliothèque']] : []), ['/competitions', 'cup', 'Compétitions'],
      // Le pôle santé se lit entre gens du staff.
      ...(r.me?.isCoach ? [['/signalements', 'coeur', 'Pôle santé']] : [])];
  return (
    <>
      <nav className="nav"><Lien to="/athletes" ic="ath">{kineSeul ? 'Patients' : 'Athlètes'}</Lien></nav>
      <h4>Outils</h4>
      <nav className="nav">{outils.map(([to, ic, t]) => <Lien key={to} to={to} ic={ic}>{t}</Lien>)}</nav>
      <div className="sep" />
      <h4>{kineSeul ? 'Mes patients' : 'Mes athlètes'}
        <Menu entrees={liste} recherche="Chercher un athlète">
          <button ref={chercher} type="button" className="i" aria-label="Chercher un athlète" title="Chercher un athlète, ⌘K"><Ic n="cherche" /></button>
        </Menu>
        {r.me?.isCoach && (
          <button type="button" className="i" aria-label="Ajouter un athlète" title="Ajouter un athlète" onClick={() => setAjout(true)}><Ic n="plus" /></button>
        )}
      </h4>
      <div className="sa">
        {r.athletes.filter(a => !a.archiveLe).map(a => {
          const v = aVoir.get(a.id);
          const point = v?.douleur ? 'Douleur signalée' : !kineSeul && v?.semaine ? 'Semaine suivante à écrire' : '';
          return (
            <button key={a.id} type="button" className="a" title={nomComplet(a)}
                    aria-current={dansLEspace && a.id === r.selectedId ? 'true' : undefined} onClick={() => ouvrir(a.id)}>
              <span className="cpl">{prenom(a)} <span className="ter">{nomAffiche(a.lastName).charAt(0)}{a.lastName ? '.' : ''}</span></span>
              <b className="cplo">{prenom(a).charAt(0)}</b>
              {point && <i className="d0" title={point} />}
            </button>
          );
        })}
      </div>
      {ajout && <AjouterAthlete onFermer={() => setAjout(false)} />}
    </>
  );
}

export function AjouterAthlete({ onFermer }: { onFermer: () => void }) {
  const creer = useCreateAthlete();
  const [p, setP] = useState('');
  const [email, setEmail] = useState('');
  const valide = Boolean(p.trim() && email.trim());
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Ajouter un athlète" aide="Il se connecte avec cette adresse, et retrouve sa fiche.">
      <form onSubmit={e => {
        e.preventDefault();
        if (!valide || creer.isPending) return;
        creer.mutate({ firstName: p.trim(), email: email.trim() }, {
          onSuccess: () => { toast.success(`${p.trim()} est dans ta liste`); onFermer(); },
          onError: toastSaveError,
        });
      }}>
        <label>Prénom<input autoFocus maxLength={100} value={p} onChange={e => setP(e.target.value)} /></label>
        <label>Adresse Google<input type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!valide || creer.isPending}>Ajouter</button>
        </div>
      </form>
    </Fenetre>
  );
}

function Compte({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const r = useRegard();
  const { user, logout, devMode } = useAuth();
  const { courante, structures, choisir } = useStructure();
  const navigate = useNavigate();
  const va = (p: string) => () => { void navigate(p); };
  const sienne = r.athletes.find(a => a.id === r.me?.athleteId);
  const nom = sienne ? prenom(sienne) : (user?.displayName ?? '').split(' ')[0] || 'Mon compte';
  const role = r.me?.isCoach ? 'Coach' : r.me?.isKine ? 'Kiné' : 'Athlète';
  return (
    <Menu entrees={[
      sienne && { t: 'Mon profil', ic: 'user', f: () => { r.setSelectedId(sienne.id); void navigate('/profil'); } },
      r.me?.isCoach && r.me.isKine && { t: 'Modèles de bilan', ic: 'doc', f: va('/bilan-modeles') },
      r.me?.isCoach && { t: 'Ma page publique', ic: 'page', f: va('/ma-page') },
      (r.me?.isAdmin || courante?.isAdmin) && { t: 'Admin', ic: 'admin', f: va('/admin') },
      r.staff && { t: 'Documentation', ic: 'doc', f: va('/documentation') },
      ...(structures.length > 1 ? [{ h: 'Structure' }, ...structures.map(s => ({ t: s.nom, on: s.slug === courante?.slug, f: () => choisir(s.slug) }))] : []),
      { h: 'Affichage' },
      { t: 'Sombre', on: theme === 'dark', f: () => setTheme('dark') },
      { t: 'Clair', on: theme === 'light', f: () => setTheme('light') },
      { h: `Bêta, version ${import.meta.env.VITE_APP_VERSION}` },
      { t: "Revenir à l'app actuelle", ic: 'undo', f: () => window.location.assign('/') },
      !devMode && { t: 'Se déconnecter', x: true, f: () => void logout() },
    ]}>
      <button type="button" className="compte" aria-label="Mon compte">
        <i className="av" style={{ fontStyle: 'normal' }}>{nom.charAt(0)}</i>
        <span><b>{nom}</b><small>{role}{courante ? `, ${courante.nom}` : ''}</small></span>
        <Ic n="haut" />
      </button>
    </Menu>
  );
}

const VUES: Record<Mode, string> = { athlete: 'Vue athlète', coach: 'Vue coach', kine: 'Vue kiné' };

export function Burger() {
  const { ouvrirMenu } = useCadre();
  return <button type="button" className="i r burger" aria-label="Menu" onClick={ouvrirMenu}><Ic n="panneau" /></button>;
}

function BoutonDuChrono() {
  const c = useChrono();
  return <button type="button" className="i r" aria-label="Chronomètre" title="Chronomètre" aria-pressed={!!c?.chrono} onClick={() => c?.lancer()}><Ic n="chro" /></button>;
}

/** L'espace d'un athlète : qui, ses onglets, sa prochaine compétition. */
export function Espace() {
  const r = useRegard();
  const a = r.selected;
  const { data: comps = [] } = useCompetitions();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const liste = useListeAthletes();
  const c = nextCompetitionOf(comps, a);
  const onglet = ONGLETS.find(o => pathname.startsWith(o.to));
  const titre = useTitreDExercice();
  if (!a) return <p className="ter" style={{ padding: 24 }}>{r.loading ? 'Chargement…' : 'Aucune fiche à ouvrir.'}</p>;
  return (
    <div className={titre ? 'scr-ex' : undefined} style={{ display: 'contents' }}>
      <header className="bar">
        {titre && <button type="button" className="i r retour" aria-label="Retour à la séance" onClick={titre.retour}><Ic n="chev" tourne={90} /></button>}
        <Burger />
        {r.staff ? (
          <>
            {titre && <h1 className="who t2" style={{ flex: 1 }}>{titre.nom}</h1>}
            <Menu entrees={liste} recherche="Chercher un athlète">
              <button type="button" className="who t1"><i className="av ac" style={{ fontStyle: 'normal' }}>{prenom(a).charAt(0)}</i>{prenom(a)}<Ic n="chev" /></button>
            </Menu>
            <nav className="links" aria-label="Vues de l'athlète">
              {ONGLETS.map(o => <NavLink key={o.to} to={o.to}>{o.t}</NavLink>)}
            </nav>
          </>
        ) : (
          <h1 className="who">{titre && <span className="t2">{titre.nom}</span>}<span className="t1">{onglet?.at}</span></h1>
        )}
        <div className="r1">
          {c && (
            <button type="button" className="fil cpt" onClick={() => void navigate(`/competitions/${c.id}`)}>
              <span className="cn">{c.name}</span><b style={{ color: 'var(--fg)' }}>{dansNJours(c.startDate)}</b>
            </button>
          )}
          {r.possibles.length > 1 && (
            <Menu align="end" entrees={r.possibles.map(m => ({ t: VUES[m], on: m === r.mode, f: () => r.setMode(m) }))}>
              <button type="button" className="fil" aria-label="Changer de vue">{VUES[r.mode]}<Ic n="chev" /></button>
            </Menu>
          )}
          <BoutonDuChrono />
          {!r.staff && <NavLink to="/profil" className="av ac" style={{ width: 44, height: 44 }} aria-label="Mon profil">{prenom(a).charAt(0)}</NavLink>}
        </div>
      </header>
      {/* `key` : changer d'athlète remonte l'écran, aucun état de l'un ne reste chez l'autre. */}
      <Outlet key={a.id} />
    </div>
  );
}

export const dansNJours = (d: string) => {
  const n = daysBetween(AUJ(), d);
  return n <= 0 ? "Aujourd'hui" : n === 1 ? 'Demain' : `${n} jours`;
};

/* ── Sur téléphone, l'exercice ouvert prend le titre et un retour ── */
type Titre = { nom: string; retour: () => void } | null;
let titreCourant: Titre = null;
const abonnes = new Set<(t: Titre) => void>();
export function poserLeTitre(t: Titre) { titreCourant = t; abonnes.forEach(f => f(t)); }
function useTitreDExercice(): Titre {
  const [t, setT] = useState(titreCourant);
  useEffect(() => { abonnes.add(setT); setT(titreCourant); return () => { abonnes.delete(setT); }; }, []);
  return t;
}

/** Une page du menu : son titre, puis l'écran de l'app dans les couleurs de la bêta. */
export function Outil({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="pg">
      <h1 className="cd"><Burger />{titre}</h1>
      <div className="repris">{children}</div>
    </div>
  );
}
