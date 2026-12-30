import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { mockMediasDemo, mockResolve } from '@/api/mock';
import type { MediaDemo } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';
import { useSlugCourant } from './use-structure-choisie';

const isMock = !isFirebaseConfigured;

const adresse = (slug: string | null) => `/bilan-medias-demo${slug ? `?structure=${slug}` : ''}`;

/** LA PHOTOTHÈQUE DU CLUB QU'ON REGARDE (FRE-99) — comme les modèles, chaque club
 *  a la sienne.
 *
 *  ⚠️ `staleTime` COURT MALGRÉ UN CATALOGUE QUI BOUGE PEU, et c'est l'URL signée
 *  qui l'impose : elle expire au bout de quelques heures. Un cache long
 *  finirait par servir des adresses mortes, et les vignettes tomberaient sans
 *  raison visible. C'est le prix du seau privé, assumé le 25/08. */
export function useMediasDemo(actif: boolean) {
  const { slug, pret } = useSlugCourant();
  return useQuery<MediaDemo[]>({
    queryKey: ['bilan-medias-demo', slug],
    queryFn: () => (isMock ? mockResolve(mockMediasDemo)
                           : api.get<MediaDemo[]>(adresse(slug))),
    enabled: actif && pret,
    staleTime: 5 * 60_000,
  });
}

/** ⚠️ `api.upload` ET NON `api.post` : la route attend du MULTIPART, et c'est ce
 *  qui permet au serveur de vérifier les OCTETS avant d'écrire. Ce helper existe
 *  déjà pour la photo de coach — il pose le `FormData` et, surtout, s'abstient
 *  de fixer `Content-Type` pour que le navigateur écrive lui-même la frontière
 *  multipart. */
export function useTeleverserMedia() {
  const qc = useQueryClient();
  const { slug } = useSlugCourant();
  return useMutation({
    // ⚠️ LE MOCK REND UN MÉDIA, PAS UN `{ok: true}`. Un type de retour différent
    // selon le mode ferait diverger le contrat que le reste du code croit avoir —
    // et TypeScript s'en plaindrait à la première utilisation du résultat.
    mutationFn: (fichier: File): Promise<MediaDemo> => (isMock
      ? mockResolve(mockMediasDemo[0])
      : api.upload<MediaDemo>(adresse(slug), fichier)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bilan-medias-demo'] }),
  });
}
