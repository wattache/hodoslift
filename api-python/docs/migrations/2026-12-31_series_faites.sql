-- LE NOMBRE DE SÉRIES RÉELLEMENT FAITES.
--
-- « 2 sur 3, faute de temps » ne se disait pas : sans échec noté, toutes les séries
-- prescrites comptaient, et marquer la troisième `FAIL` dit une série ratée, pas une
-- série qui n'a pas eu lieu.
--
-- `NULL` : comme prescrit. Les lignes existantes ne bougent donc pas.
--
-- ⚠️ À JOUER AVANT DE DÉPLOYER : le serveur et le rebuild de la nuit lisent la colonne
-- et la fonction. L'ancien serveur, lui, continue de marcher avec elles.

BEGIN;

ALTER TABLE training_exercises
    ADD COLUMN series_faites integer CHECK (series_faites >= 1);

-- LES SÉRIES QUI COMPTENT : celles que l'athlète dit avoir faites, sinon les
-- prescrites. Se passe à la place de `sets` à tout calcul du RÉALISÉ ; un repère de
-- PRÉVU garde `sets`.
CREATE OR REPLACE FUNCTION ff_series_comptees(sets text, series_faites integer) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT coalesce(series_faites::text, sets)
$$;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-31_series_faites.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
