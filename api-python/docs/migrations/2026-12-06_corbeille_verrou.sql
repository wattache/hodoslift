-- ANNULER UNE SUPPRESSION VERROUILLE CE QU'ELLE RELIT, ET LE VERROU RÉCLAME UPDATE.
--
-- `app/corbeille` relit les lignes d'un geste par `SELECT … FOR UPDATE`, pour
-- que deux annulations du même geste ne remettent pas les lignes deux fois.
-- Postgres ne pose ce verrou qu'à un rôle qui porte le privilège UPDATE sur la
-- table : SELECT et DELETE n'y suffisent pas.
--
-- ⚠️ Le droit sert au VERROU. Aucune requête ne retouche une ligne gardée.
--
-- ADDITIVE : un droit de plus, aucune donnée touchée.

BEGIN;

GRANT UPDATE ON corbeille TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-06_corbeille_verrou.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
