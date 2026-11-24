-- DES EXCEPTIONS PAR SEMAINE SUR UN PRINCIPE DE BASE (FRE-272) : les séries
-- d'une semaine donnée, ou sa charge en pourcentage de la semaine d'avant.
--
-- Une liste de `{week, sets?, loadPercent?}`, validée par brokkr
-- (`regles_par_semaine.py`). NULL quand il n'y en a pas : `[]` ne s'écrit
-- jamais (FRE-137), le CHECK le refuse.
--
-- Additive : aucune vue ne lit `training_base_principles` par `SELECT *`.

BEGIN;

ALTER TABLE training_base_principles
    ADD COLUMN regles_par_semaine jsonb
        CONSTRAINT regles_par_semaine_liste_non_vide
        CHECK (jsonb_typeof(regles_par_semaine) = 'array'
               AND jsonb_array_length(regles_par_semaine) > 0);

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-24_regles_par_semaine.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
