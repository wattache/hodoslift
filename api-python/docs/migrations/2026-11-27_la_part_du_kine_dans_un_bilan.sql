-- LA PART DU KINÉ DANS UN BILAN (FRE-97) : son commentaire par test, et un
-- objectif daté sur le bilan. Trois colonnes nullables, rien à reprendre.
--
-- ⚠️ CES TROIS COLONNES NE SORTENT QUE POUR QUI PORTE LE LIEN `kine` sur
-- l'athlète (`liens_athlete`). L'athlète lit son bilan (`owner_or_kine`), mais
-- pas l'observation du praticien : c'est `routes_bilans.py` qui retire les clés
-- de la réponse et refuse l'écriture.
--
-- ⚠️ `''` N'EXISTE PAS : un texte est NULL ou porte quelque chose. Le contrat
-- d'écriture replie le vide sur NULL (`vide_en_none`) ; le CHECK tient la même
-- règle pour ce qui écrit sans passer par lui.
--
-- Pas de GRANT : `brokkr_app` tient ses droits au niveau des deux TABLES, une
-- colonne ajoutée en hérite.
BEGIN;

ALTER TABLE bilans
    ADD COLUMN objectif_kine text
        CONSTRAINT bilans_objectif_kine_non_vide CHECK (btrim(objectif_kine) <> ''),
    ADD COLUMN objectif_echeance date;

ALTER TABLE bilan_resultats
    ADD COLUMN commentaire_kine text
        CONSTRAINT bilan_resultats_commentaire_kine_non_vide
        CHECK (btrim(commentaire_kine) <> '');

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-27_la_part_du_kine_dans_un_bilan.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
