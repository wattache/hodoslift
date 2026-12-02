-- LE KINÉ A SES BLOCS, DANS LES SEMAINES DU COACH.
--
-- Un bloc kiné commence à la semaine qui porte `debut_de_bloc_kine` et court
-- jusqu'à la veille du début suivant, par delà les blocs du coach. Le numéro
-- kiné d'une semaine se DÉDUIT de ces marques : `semaines_lues` le sert
-- (`bloc_kine`, `numero_kine`), rien ne l'écrit.
--
-- La reprise : dans chaque bloc du coach, la première semaine qui porte une
-- ligne `rehab` devient un début de bloc kiné. C'est là que la programmation du
-- kiné commençait jusqu'ici, bloc par bloc.
--
-- `semaines_lues` gagne ses deux colonnes EN FIN de liste : `CREATE OR REPLACE
-- VIEW` garde alors les droits de `brokkr_app` et ce que lit le service en place.

BEGIN;

ALTER TABLE training_weeks
    ADD COLUMN debut_de_bloc_kine boolean NOT NULL DEFAULT false;

DO $$
DECLARE posees integer;
BEGIN
  UPDATE training_weeks w SET debut_de_bloc_kine = true
   WHERE w.id IN (
         SELECT DISTINCT ON (x.block_id) x.id
           FROM training_weeks x
          WHERE EXISTS (SELECT 1 FROM training_sessions s
                          JOIN training_exercises e ON e.session_id = s.id
                         WHERE s.week_id = x.id AND e.kind = 'rehab')
          ORDER BY x.block_id, x.number);
  GET DIAGNOSTICS posees = ROW_COUNT;
  RAISE NOTICE '% débuts de bloc kiné posés.', posees;
END $$;

CREATE OR REPLACE VIEW semaines_lues AS
SELECT w.id, w.block_id, w.legacy_id, w.number, w.name, w.hidden,
       w.start_date, w.end_date, w.athlete_weight_kg, w.athlete_height_cm,
       (SELECT count(*) FROM training_sessions s WHERE s.week_id = w.id)::int AS session_count,
       nullif(k.bloc, 0)::int AS bloc_kine,
       CASE WHEN k.bloc > 0
            THEN row_number() OVER (PARTITION BY k.program_id, k.bloc ORDER BY k.rang)::int
       END AS numero_kine
  FROM training_weeks w
  JOIN (SELECT x.id, m.program_id,
               row_number() OVER programme AS rang,
               count(*) FILTER (WHERE x.debut_de_bloc_kine) OVER programme AS bloc
          FROM training_weeks x
          JOIN training_blocks b ON b.id = x.block_id
          JOIN training_macros m ON m.id = b.macro_id
        WINDOW programme AS (PARTITION BY m.program_id ORDER BY m.number, b.number, x.number)
       ) k ON k.id = w.id;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-02_les_blocs_du_kine.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
