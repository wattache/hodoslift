-- LE TONNAGE LIT LES SÉRIES TENUES PAR POSITION, ET LA CHARGE MAX PAR SÉRIE.
--
-- `ff_tonnage` comptait N séries tenues puis lisait les N PREMIÈRES : sur
-- `8 · FAIL · 8` à 100 / 105 / 110, il sommait 100 et 105 au lieu de 100 et 110.
--
-- Trois fonctions de plus : `ff_ressentis` (le détail à lire, dont le FAIL global
-- d'une ligne à UNE série), `ff_positions_tenues`, `ff_top_serie`.
--
-- ⚠️ À JOUER AVANT DE DÉPLOYER : le serveur et le rebuild de la nuit appellent les
-- trois. L'ancien serveur, lui, continue de marcher avec elles.
--
-- Aucune donnée touchée : `training_sets` se reconstruit chaque nuit et se corrige
-- d'elle-même.

BEGIN;

-- LE DÉTAIL À LIRE, série par série. C'est celui qui est saisi ; à défaut, un FAIL
-- global sur une ligne à UNE série EST le détail : il n'y a pas de doute sur la
-- série ratée. Sur plusieurs séries, un FAIL global sans détail ne dit pas
-- laquelle est tombée, et le prescrit reste compté.
CREATE OR REPLACE FUNCTION ff_ressentis(sets text, felt_rpe text, felt_rpe_by_set text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT CASE WHEN cardinality(coalesce(felt_rpe_by_set, '{}')) = 0
                 AND upper(btrim(felt_rpe)) = 'FAIL' AND ff_num(sets) = 1
                THEN ARRAY['FAIL'] ELSE felt_rpe_by_set END
$$;

-- LES POSITIONS TENUES, et non leur seul nombre : `8 · FAIL · 8` tient les séries
-- 1 et 3, chacune avec SES reps et SA charge. Même règle que `ff_series_tenues`.
CREATE OR REPLACE FUNCTION ff_positions_tenues(sets numeric, ressentis text[]) RETURNS SETOF integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    WITH detail AS (SELECT o::int AS i, upper(btrim(v)) AS v
                      FROM unnest(coalesce(ressentis, '{}')) WITH ORDINALITY AS t(v, o)),
         echec AS (SELECT EXISTS (SELECT 1 FROM detail WHERE v = 'FAIL') AS oui)
    SELECT i FROM detail, echec WHERE oui AND v <> '' AND v <> 'FAIL'
    UNION ALL
    SELECT i FROM echec, generate_series(1, round(sets)::int) AS i WHERE NOT oui
$$;

CREATE OR REPLACE FUNCTION ff_tonnage(
    sets text, reps text, reps_done text, reps_unit text,
    weight text, weight_done text,
    felt_rpe_by_set text[], reps_done_by_set text[], weight_done_by_set text[]
) RETURNS numeric
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT CASE
        WHEN reps_unit IS DISTINCT FROM 'sec' AND t.tenues IS NOT NULL
        THEN CASE WHEN t.tenues = 0 THEN 0
                  -- ⚠️ Saisi par série, le scalaire est la MOYENNE des cases
                  -- remplies : une case vide vaut sa consigne, pas elle.
                  ELSE (SELECT sum(CASE WHEN cardinality(array_remove(t.rbs, NULL)) > 0
                                        THEN coalesce(t.rbs[i], t.r, t.rd) ELSE coalesce(t.rd, t.r) END
                                 * CASE WHEN cardinality(array_remove(t.wbs, NULL)) > 0
                                        THEN coalesce(t.wbs[i], t.w, t.wd) ELSE coalesce(t.wd, t.w) END)
                          FROM ff_positions_tenues(ff_num(sets), felt_rpe_by_set) AS i)
             END
    END
    FROM (SELECT ff_series_tenues(sets, felt_rpe_by_set)  AS tenues,
                 ff_reps_by_set(reps_done_by_set)          AS rbs,
                 ff_charge_by_set(weight_done_by_set)      AS wbs,
                 ff_num(reps_done)                         AS rd,
                 ff_reps_low(reps)                         AS r,
                 ff_charge(weight_done)                    AS wd,
                 ff_charge(weight)                         AS w) t
$$;

-- LA SÉRIE LA PLUS LOURDE D'UNE LIGNE : sa charge, le tonnage et le format des
-- séries tenues à cette charge (« 1×5 »). La charge d'une ligne saisie par série
-- est une moyenne : 130 · 140 · 150 rend 150, pas 140. Aucune série tenue : NULL.
-- ⚠️ Dès qu'une charge est saisie par série, seules les séries remplies concourent,
-- comme pour un record (`records.py`) : la moyenne à une case vide serait une série
-- que personne n'a faite.
CREATE OR REPLACE FUNCTION ff_top_serie(
    sets numeric, reps numeric, charge numeric,
    ressentis text[], reps_by_set numeric[], charge_by_set numeric[]
) RETURNS TABLE (charge_top numeric, tonnage_top numeric, format_top text)
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    WITH tenues AS (
        SELECT CASE WHEN cardinality(array_remove(charge_by_set, NULL)) > 0
                    THEN charge_by_set[i] ELSE charge END AS c, coalesce(reps_by_set[i], reps) AS r
          FROM ff_positions_tenues(coalesce(sets, 1), ressentis) AS i
    ), au_top AS (
        SELECT c, r, count(*) AS n FROM tenues
         WHERE c = (SELECT max(c) FROM tenues) GROUP BY c, r
    )
    SELECT max(c),
           CASE WHEN sets IS NOT NULL THEN sum(n * r * c) END,
           CASE WHEN sets IS NOT NULL
                THEN string_agg(n::text || '×' || trim_scale(r)::text, ' + ' ORDER BY r DESC) END
      FROM au_top
$$;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-30_tonnage_par_position.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
