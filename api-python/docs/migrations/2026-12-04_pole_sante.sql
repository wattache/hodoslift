-- LE SUIVI KINÉ SE RANGE, IL NE SE COUPE PAS.
--
-- Le kiné classe un patient « suivi terminé » : la fiche passe dans une autre
-- liste du pôle santé, et rien d'autre ne change — `kine_uid` reste, le kiné
-- garde ses accès, l'athlète peut encore lui signaler. Une DATE et non un
-- booléen, comme `archive_le` : « terminé » sans savoir quand ne raconte rien.
--
-- ADDITIVE : une colonne NULL partout, que le serveur en place ne lit pas.

BEGIN;

ALTER TABLE athletes
    ADD COLUMN suivi_kine_termine_le timestamptz,
    -- Un suivi terminé est celui d'UN kiné : sans kiné, il n'y a rien à ranger.
    ADD CONSTRAINT suivi_termine_seulement_avec_un_kine
        CHECK (suivi_kine_termine_le IS NULL OR kine_uid IS NOT NULL);

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-04_pole_sante.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
