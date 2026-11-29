-- LE CÔTÉ D'UNE GÊNE OU D'UNE DOULEUR PEUT ÊTRE « LES DEUX ». Gauche et droite se
-- cochent ensemble à l'écran : il faut une valeur pour le dire.
--
-- ⚠️ NULL REDEVIENT « PAS PRÉCISÉ ». Tant que « les deux » ne s'écrivait pas,
-- c'est l'absence de côté qui le disait ; à l'usage, ne rien cocher pour dire
-- « les deux » déroutait. Les trois états sont maintenant distincts : un côté,
-- les deux, ou rien de dit.
--
-- La contrainte s'ÉLARGIT : ce que la version en production écrit (gauche,
-- droite, NULL) reste valide. Rien à reprendre — `make invariants` et le compte
-- de la migration le disent : aucune gêne ni douleur sans côté n'existait.
BEGIN;

ALTER TABLE bilan_resultats
    DROP CONSTRAINT bilan_resultats_cote_connu,
    ADD CONSTRAINT bilan_resultats_cote_connu
        CHECK (cote IN ('gauche', 'droite', 'les_deux'));

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-29_les_deux_cotes.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
