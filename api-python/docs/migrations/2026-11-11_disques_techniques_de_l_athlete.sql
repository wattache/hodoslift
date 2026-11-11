-- LES DISQUES TECHNIQUES DE LA SALLE DE L'ATHLÈTE.
--
-- Un rappel au coach, pas un calcul : la génération applique l'incrément tel
-- qu'écrit, et l'écran avertit quand il ne se charge pas avec ces disques. Par
-- défaut 1,25 et 2,5 — ce que portent presque toutes les salles.

BEGIN;

ALTER TABLE athletes
    ADD COLUMN disques_techniques numeric[] NOT NULL DEFAULT '{1.25,2.5}'
        CONSTRAINT disques_techniques_connus
        CHECK (disques_techniques <@ '{0.25,0.5,1,1.25,1.5,2,2.5}'::numeric[]);

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-11_disques_techniques_de_l_athlete.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
