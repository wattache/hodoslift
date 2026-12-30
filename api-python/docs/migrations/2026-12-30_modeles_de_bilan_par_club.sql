-- UN MODÈLE DE BILAN APPARTIENT À UN CLUB (idem sa photothèque).
--
-- Le catalogue était commun : le kiné d'un club pouvait lire, retoucher ou
-- supprimer le modèle d'un autre. Ce qui existe est à French Forge, qui l'a
-- composé ; les autres clubs font le leur.
--
-- ⚠️ À JOUER AVANT DE DÉPLOYER : le nouveau serveur lit la colonne. L'ancien
-- l'ignore, et ce qu'il crée d'ici là va à French Forge.

BEGIN;

ALTER TABLE bilan_modeles
    ADD COLUMN IF NOT EXISTS structure text NOT NULL DEFAULT 'french-forge' REFERENCES structures(slug);
ALTER TABLE bilan_medias_demo
    ADD COLUMN IF NOT EXISTS structure text NOT NULL DEFAULT 'french-forge' REFERENCES structures(slug);

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-30_modeles_de_bilan_par_club.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
