import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';

import './beta.css';
import { ErreurDeRoute } from '@/components/erreur-de-route';
import { Coque, Espace } from './coque';
import { FournisseurDeRegard, useRegard } from './contexte';
import { useLarge } from './briques';

/* `hl` porte tout le style de la bêta ; posé avant le premier rendu. */
document.documentElement.classList.add('hl');

const Athletes = lazy(() => import('./athletes').then(m => ({ default: m.Athletes })));
const Apercu = lazy(() => import('./apercu').then(m => ({ default: m.Apercu })));
const Entrainement = lazy(() => import('./entrainement').then(m => ({ default: m.Entrainement })));
const Tracker = lazy(() => import('./tracker').then(m => ({ default: m.Tracker })));
const Calendrier = lazy(() => import('./calendrier').then(m => ({ default: m.Calendrier })));
const Kine = lazy(() => import('./kine').then(m => ({ default: m.Kine })));
const Bilan = lazy(() => import('./bilan').then(m => ({ default: m.Bilan })));
const Profil = lazy(() => import('./profil').then(m => ({ default: m.Profil })));
const Competitions = lazy(() => import('./competitions').then(m => ({ default: m.Competitions })));
const Competition = lazy(() => import('./competitions').then(m => ({ default: m.Competition })));
const Sante = lazy(() => import('./sante').then(m => ({ default: m.Sante })));
const Modeles = lazy(() => import('./modeles').then(m => ({ default: m.Modeles })));
const Documentation = lazy(() => import('./compte').then(m => ({ default: m.Documentation })));
const Bibliotheque = lazy(() => import('./bibliotheque').then(m => ({ default: m.Bibliotheque })));
const MaPage = lazy(() => import('./compte').then(m => ({ default: m.MaPage })));
const Admin = lazy(() => import('./admin').then(m => ({ default: m.Admin })));
const AdminVariantes = lazy(() => import('./admin').then(m => ({ default: m.AdminVariantes })));

const s = (n: ReactNode) => <Suspense fallback={<p className="ter" style={{ padding: 24 }}>Chargement…</p>}>{n}</Suspense>;

/** L'accueil : sa propre semaine pour qui s'entraîne, la liste pour qui suit des athlètes. */
function Accueil() {
  const r = useRegard();
  const large = useLarge();
  const sienne = Boolean(r.me?.athleteId && (!large || !r.staff));
  useEffect(() => {
    if (sienne && r.me?.athleteId) r.setSelectedId(r.me.athleteId);
    // Une fois, à l'arrivée : ensuite c'est le choix de la personne qui vaut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sienne, r.me?.athleteId]);
  if (!r.me) return null;
  return <Navigate to={sienne ? '/training' : r.staff ? '/athletes' : '/dashboard'} replace />;
}

const router = createBrowserRouter([
  {
    element: <FournisseurDeRegard><Coque /></FournisseurDeRegard>,
    errorElement: <ErreurDeRoute />,
    children: [
      { path: '/', element: <Accueil /> },
      { path: '/guichet', element: <Navigate to="/athletes" replace /> },
      { path: '/athletes', element: s(<Athletes />) },
      {
        element: <Espace />,
        children: [
          { path: '/dashboard', element: s(<Apercu />) },
          { path: '/training', element: s(<Entrainement />) },
          { path: '/tracker', element: s(<Tracker />) },
          { path: '/calendar', element: s(<Calendrier />) },
          { path: '/kine', element: s(<Kine />) },
          { path: '/kine/bilans/:bilanId', element: s(<Bilan />) },
          { path: '/profil', element: s(<Profil />) },
        ],
      },
      { path: '/tracking', element: <Navigate to="/tracker" replace /> },
      { path: '/competitions', element: s(<Competitions />) },
      { path: '/competitions/:competitionId', element: s(<Competition />) },
      { path: '/signalements', element: s(<Sante />) },
      { path: '/bilan-modeles', element: s(<Modeles />) },
      { path: '/documentation', element: s(<Documentation />) },
      { path: '/library', element: s(<Bibliotheque />) },
      { path: '/ma-page', element: s(<MaPage />) },
      {
        path: '/admin', children: [
          { index: true, element: s(<Admin />) },
          { path: 'variantes', element: s(<AdminVariantes />) },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
], { basename: '/beta' });

export function AppBeta() {
  return <RouterProvider router={router} />;
}
