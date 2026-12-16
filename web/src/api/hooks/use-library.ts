import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { mockLibrary, mockResolve } from '@/api/mock';
import type { Library, LibraryCategory, LibraryEntry, LibraryEntryPatch } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';
import { useSlugCourant } from '@/api/hooks/use-structure-choisie';

const isMock = !isFirebaseConfigured;

/** `?structure=` — la bibliothèque est PAR STRUCTURE depuis le 19/09. */
const dans = (slug: string | null) => (slug ? `?structure=${encodeURIComponent(slug)}` : '');

/** La bibliothèque de la structure sélectionnée (FRE-13, 19/09).
 *
 *  ⚠️ C'EST AUSSI CELLE DE L'ATHLÈTE AFFICHÉ : les listes d'athlètes sont bornées
 *  à la structure (`?structure=`), donc on ne programme jamais un athlète d'une
 *  autre structure que celle dont on lit la bibliothèque — et c'est dans CELLE-
 *  LÀ que brokkr cherche les noms (la clé étrangère porte la structure). */
export function useLibrary() {
  const { slug, pret } = useSlugCourant();
  return useQuery<Library>({
    queryKey: ['library', slug],
    queryFn: () => (isMock ? mockResolve(mockLibrary) : api.get<Library>(`/library${dans(slug)}`)),
    enabled: pret,
    staleTime: 5 * 60_000,
  });
}

/** ⚠️ LE SEUL CORPS D'ÉCRITURE QUI RESTE NON TYPÉ (FRE-144), et la raison n'est
 *  pas un oubli. `LibraryEntryCreate` existe, mais `openapi-typescript` promeut
 *  en OBLIGATOIRE tout champ portant un défaut serveur — juste pour une réponse,
 *  faux pour un corps de requête. `competition` (défaut `false`) tombe dans ce
 *  cas, alors que le front l'omet volontairement hors de la catégorie
 *  « exercices » (cf. `views/library.tsx`), la base ne le portant que là. Le
 *  poser aurait obligé soit à élargir le type, soit à changer ce qui part sur le
 *  fil pour satisfaire le compilateur — deux façons de faire mentir la vérif. */
export function useCreateLibraryEntry() {
  const qc = useQueryClient();
  // Dans la bibliothèque de la structure sélectionnée — brokkr refuse celle
  // d'une structure où l'on ne coache pas.
  const { slug } = useSlugCourant();
  return useMutation({
    mutationFn: (input: { category: LibraryCategory; name: string; competition?: boolean; supports?: string[];
                          domaine?: LibraryEntry['domaine'] }) =>
      isMock ? mockResolve({ id: 'mock-entry' })
             : api.post<{ id: string }, typeof input>(`/library/entries${dans(slug)}`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['library'] }),
  });
}

/** ⚠️ LA FICHE CHANGE AVANT LA RÉPONSE : le domaine se bascule pastille par
 *  pastille, et chaque bascule part de la valeur affichée. Sans écriture
 *  immédiate dans le cache, un second toucher avant la relecture repartait de
 *  l'ancien domaine et n'écrivait rien. Un refus rend la fiche d'avant. */
export function usePatchLibraryEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: LibraryEntryPatch }) =>
      isMock ? mockResolve({ ok: true, id }) : api.patch<unknown, LibraryEntryPatch>(`/library/entries/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ['library'] });
      const avant = qc.getQueriesData<Library>({ queryKey: ['library'] });
      // `null` dans un patch veut dire « inchangé » : seuls les champs posés s'appliquent.
      const poses = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined));
      qc.setQueriesData<Library>({ queryKey: ['library'] }, lib => lib && (Object.fromEntries(
        Object.entries(lib).map(([categorie, entrees]) => [categorie, Array.isArray(entrees)
          ? entrees.map((e: LibraryEntry) => (e.id === id ? { ...e, ...poses } : e)) : entrees]),
      ) as Library));
      return { avant };
    },
    onError: (_e, _v, ctx) => { for (const [cle, data] of ctx?.avant ?? []) qc.setQueryData(cle, data); },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['library'] }),
  });
}

/** Pose, remplace ou retire la vidéo de démonstration d'un couple (exercice,
 *  variantes). `url: null` la retire ; brokkr n'accepte qu'une adresse YouTube,
 *  et calcule lui-même la clé des variantes. */
export function usePoserLaVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, variantes, url }: { id: string; variantes: string[]; url: string | null }) =>
      isMock ? mockResolve({ ok: true })
             : api.put<unknown, { variantes: string[]; url: string | null }>(`/library/entries/${id}/video`, { variantes, url }),
    // Les lignes de séance lisent la vidéo de leur couple : elles se relisent aussi.
    onSuccess: () => {
      for (const cle of ['library', 'training', 'block-content']) void qc.invalidateQueries({ queryKey: [cle] });
    },
  });
}
