-- LES VARIANTES QUI COMPTENT POUR LES RECORDS, PAR STRUCTURE (FRE-264).
--
-- Une ligne fait un record si TOUTES ses variantes sont ici pour son mouvement,
-- dans la structure de l'athlète ; une ligne sans variante compte toujours. La
-- règle dépend de la fédération, pas du coach : elle se règle par structure,
-- dans l'écran Admin.
--
-- Valeurs de départ, LARGES : l'arbitrage du 01/10 (COMP, FREE, FULL STIFF
-- SLEEVES, RAW pour tous ; des ajouts par mouvement), plus TOUTE variante déjà
-- portée par une ligne du mouvement dans la structure. La livraison ne change
-- donc aucun record ; l'admin resserre ensuite, mouvement par mouvement.

BEGIN;

CREATE TABLE variantes_comptees (
    structure text NOT NULL REFERENCES structures(slug) ON DELETE CASCADE,
    mouvement text NOT NULL CHECK (mouvement IN
        ('MUSCLE UP', 'PULL UP', 'CHIN UP', 'DIPS', 'SQUAT', 'BENCH PRESS', 'DEADLIFT')),
    variante  text NOT NULL CHECK (variante = btrim(variante) AND variante <> ''),
    PRIMARY KEY (structure, mouvement, variante)
);

INSERT INTO variantes_comptees (structure, mouvement, variante)
SELECT s.slug, r.mouvement, r.variante
FROM structures s
CROSS JOIN (
    SELECT m.mouvement, c.variante
    FROM (VALUES ('MUSCLE UP'), ('PULL UP'), ('CHIN UP'), ('DIPS'), ('SQUAT'),
                 ('BENCH PRESS'), ('DEADLIFT')) AS m (mouvement)
    CROSS JOIN (VALUES ('COMP'), ('FREE'), ('FULL STIFF SLEEVES'), ('RAW')) AS c (variante)
    UNION ALL
    SELECT * FROM (VALUES
        ('MUSCLE UP', 'NO DIPS'), ('MUSCLE UP', 'NO SWING'), ('MUSCLE UP', 'BAR'),
        ('MUSCLE UP', 'DS'),
        ('PULL UP', 'NO SWING'), ('PULL UP', 'DS'),
        ('SQUAT', 'SOFT SLEEVES SQUAT'),
        ('DIPS', 'HALF STIFF SLEEVES')) AS p (mouvement, variante)
) AS r
UNION
SELECT DISTINCT a.structure, x.name, v.variante
FROM training_exercises x
JOIN training_sessions s ON s.id = x.session_id
JOIN training_weeks w    ON w.id = s.week_id
JOIN training_blocks b   ON b.id = w.block_id
JOIN training_macros m   ON m.id = b.macro_id
JOIN programs p          ON p.id = m.program_id
JOIN athletes a          ON a.id = p.athlete_id
CROSS JOIN LATERAL unnest(x.variant) AS v (variante)
WHERE x.name IN ('MUSCLE UP', 'PULL UP', 'CHIN UP', 'DIPS', 'SQUAT', 'BENCH PRESS', 'DEADLIFT');

-- Sans ce GRANT, la table naît invisible à l'application.
GRANT SELECT, INSERT, UPDATE, DELETE ON variantes_comptees TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-09_variantes_comptees_par_structure.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
