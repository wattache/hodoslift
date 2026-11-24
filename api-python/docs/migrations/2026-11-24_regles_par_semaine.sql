-- LES EXCEPTIONS PAR SEMAINE D'UN PRINCIPE DE TRAME (FRE-272).
--
-- Une ligne par semaine où le principe s'écarte de sa progression : ses séries,
-- ou sa charge en pourcentage de la semaine d'avant, ou les deux. La semaine 1
-- est la trame elle-même, elle n'a pas d'exception.

BEGIN;

CREATE TABLE regles_de_principe (
    principe_id uuid NOT NULL REFERENCES training_base_principles(id) ON DELETE CASCADE,
    semaine     smallint NOT NULL CONSTRAINT semaine_hors_trame CHECK (semaine BETWEEN 2 AND 16),
    series      smallint CONSTRAINT series_bornees CHECK (series BETWEEN 1 AND 50),
    pourcentage smallint CONSTRAINT pourcentage_borne CHECK (pourcentage BETWEEN 1 AND 100),
    CONSTRAINT regle_non_vide CHECK (series IS NOT NULL OR pourcentage IS NOT NULL),
    PRIMARY KEY (principe_id, semaine)
);

-- Sans ce GRANT, la table naît invisible à l'application.
GRANT SELECT, INSERT, UPDATE, DELETE ON regles_de_principe TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-24_regles_par_semaine.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
