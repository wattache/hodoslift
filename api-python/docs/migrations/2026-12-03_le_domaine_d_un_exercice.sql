-- UN EXERCICE DE LA BIBLIOTHÈQUE DIT À QUI IL SERT : au coach, au kiné, ou aux deux.
--
-- Les exercices du kiné et le renforcement du coach vivaient dans la même liste.
-- `domaine` les départage : `coach` (le défaut), `kine` (un exercice trop
-- spécifique pour les listes du coach), `les_deux`.
--
-- La reprise suit l'USAGE et l'AUTEUR, exercice par exercice (hors lifts de
-- compétition, qui restent au coach) :
--   * servi dans une ligne du kiné ET (servi aussi au coach, ou créé par
--     quelqu'un qui coache) → `les_deux` ;
--   * créé par un compte qui n'est QUE kiné, et jamais servi au coach → `kine` ;
--   * tout le reste → `coach`.
-- Elle ne cache donc au coach que ce qu'un kiné a créé et que lui n'a jamais
-- programmé ; un clic dans la Bibliothèque le lui rend.

BEGIN;

ALTER TABLE library_entries
    ADD COLUMN domaine text NOT NULL DEFAULT 'coach'
        CONSTRAINT library_entries_domaine CHECK (domaine IN ('coach', 'kine', 'les_deux')),
    ADD CONSTRAINT library_entries_domaine_des_exercices
        CHECK (domaine = 'coach' OR category = 'exercices');

DO $$
DECLARE au_kine integer; aux_deux integer;
BEGIN
  WITH lignes AS (
      SELECT structure, name, kind FROM training_exercises WHERE name IS NOT NULL
      UNION ALL
      SELECT structure, name, kind FROM training_base_accessories WHERE name IS NOT NULL
      UNION ALL
      SELECT structure, name, kind FROM training_base_principles WHERE name IS NOT NULL),
  usage AS (
      SELECT structure, name,
             bool_or(kind = 'rehab') AS au_kine,
             bool_or(kind IS DISTINCT FROM 'rehab') AS au_coach
        FROM lignes GROUP BY structure, name),
  reprise AS (
      SELECT e.id,
             coalesce(u.au_kine, false) AS au_kine,
             coalesce(u.au_coach, false) AS au_coach,
             EXISTS (SELECT 1 FROM kines k WHERE k.uid = e.created_by)
               AND NOT EXISTS (SELECT 1 FROM coaches c WHERE c.uid = e.created_by) AS d_un_kine_seul
        FROM library_entries e
        LEFT JOIN usage u ON u.structure = e.structure AND u.name = e.name
       WHERE e.category = 'exercices' AND NOT e.competition)
  UPDATE library_entries e
     SET domaine = CASE
           WHEN r.au_kine AND (r.au_coach OR NOT r.d_un_kine_seul) THEN 'les_deux'
           WHEN r.d_un_kine_seul AND NOT r.au_coach THEN 'kine'
           ELSE 'coach' END
    FROM reprise r WHERE r.id = e.id;

  SELECT count(*) FILTER (WHERE domaine = 'kine'), count(*) FILTER (WHERE domaine = 'les_deux')
    INTO au_kine, aux_deux FROM library_entries;
  RAISE NOTICE '% exercice(s) au kiné seul, % aux deux.', au_kine, aux_deux;
END $$;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-03_le_domaine_d_un_exercice.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
