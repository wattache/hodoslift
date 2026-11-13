-- LA BASE CONNAÎT LE NOMBRE DE SEMAINES DU BLOC, ET SI SES OBJECTIFS SE
-- CONSTRUISENT SEULS (FRE-267).
--
-- `semaines_prevues` ne sert QU'AUX CALCULS d'incrément de la trame (objectif,
-- charge de départ, pré-affichage) : il ne date rien et ne crée aucune semaine.
-- NULL = non renseigné, et l'écran compte alors quatre semaines.
-- `objectifs_auto` : l'éditeur tient à jour l'objectif de chaque principe de
-- tier 1.
--
-- `blocs_lus` gagne les deux colonnes EN FIN de liste : `CREATE OR REPLACE VIEW`
-- garde alors les droits de `brokkr_app` et ce que lit le service en place.

BEGIN;

ALTER TABLE training_blocks
    ADD COLUMN semaines_prevues smallint
        CONSTRAINT semaines_prevues_plausibles CHECK (semaines_prevues BETWEEN 1 AND 16),
    ADD COLUMN objectifs_auto boolean NOT NULL DEFAULT false;

CREATE OR REPLACE VIEW blocs_lus AS
SELECT b.id, b.macro_id, b.legacy_id, b.number, b.name,
       b.day_split, b.selected_principals, b.granularity,
       b.s1_start_date, b.s1_end_date,
       m.program_id,
       (SELECT min(w.start_date) FROM training_weeks w WHERE w.block_id = b.id) AS debut,
       (SELECT max(w.end_date)   FROM training_weeks w WHERE w.block_id = b.id) AS fin,
       EXISTS (SELECT 1 FROM training_weeks w WHERE w.block_id = b.id AND NOT w.hidden)
           AS visible_a_l_athlete,
       (b.day_split IS NOT NULL AND jsonb_array_length(b.day_split) > 0)
    OR (b.selected_principals IS NOT NULL AND cardinality(b.selected_principals) > 0)
    OR EXISTS (SELECT 1 FROM training_base_principles  x WHERE x.block_id = b.id)
    OR EXISTS (SELECT 1 FROM training_base_accessories x WHERE x.block_id = b.id)
           AS a_une_base,
       b.semaines_prevues, b.objectifs_auto
  FROM training_blocks b
  JOIN training_macros m ON m.id = b.macro_id;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-13_semaines_prevues_et_objectifs_auto.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
