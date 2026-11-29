-- LE BILAN DIT PLUS : de quel côté ça gêne, ce que le test recherche, et la
-- vidéo de l'athlète. Deux colonnes sur les résultats, une sur les tests, une
-- table. Tout est nullable ou neuf : rien à reprendre.
--
-- ⚠️ `cote` NULL NE VEUT PAS DIRE « PAS PRÉCISÉ » : sur une gêne ou une douleur,
-- l'absence de côté dit « des deux côtés ». Le côté n'existe donc QUE sous un
-- ressenti de gêne ou de douleur — le CHECK le tient, et `routes_bilans.py`
-- l'efface quand le ressenti repasse à RAS.
--
-- ⚠️ `recherche` EST FIGÉ AVEC LE PROTOCOLE dans le résultat : c'est une
-- consigne, et un bilan garde celles sous lesquelles il a été passé.
--
-- ⚠️ `bilan_resultat_videos` PORTE UNE DONNÉE DE SANTÉ NOMINATIVE : le corps de
-- l'athlète en test. La ligne ne tient qu'un CHEMIN dans le seau privé ; ce
-- chemin ne sort jamais, seule une URL signée et courte le fait, et seulement
-- pour l'athlète ou son kiné (`owner_or_kine`, coach exclu).
BEGIN;

ALTER TABLE bilan_tests
    ADD COLUMN recherche text
        CONSTRAINT bilan_tests_recherche_non_vide CHECK (btrim(recherche) <> '');

ALTER TABLE bilan_resultats
    ADD COLUMN recherche text
        CONSTRAINT bilan_resultats_recherche_non_vide CHECK (btrim(recherche) <> ''),
    ADD COLUMN cote text
        CONSTRAINT bilan_resultats_cote_connu CHECK (cote IN ('gauche', 'droite')),
    ADD CONSTRAINT bilan_resultats_cote_sous_gene_ou_douleur
        CHECK (cote IS NULL OR ressenti IN ('gene', 'douleur'));

CREATE TABLE bilan_resultat_videos (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resultat_id  uuid NOT NULL REFERENCES bilan_resultats(id) ON DELETE CASCADE,
    vue          text NOT NULL CHECK (vue IN ('face', 'profil', 'dos')),
    chemin       text NOT NULL UNIQUE,
    content_type text NOT NULL,
    taille       bigint,
    envoyee_le   timestamptz,
    cree_par     text NOT NULL,
    cree_le      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bilan_resultat_videos_une_par_vue UNIQUE (resultat_id, vue),
    CONSTRAINT bilan_resultat_videos_taille_si_envoyee
        CHECK ((envoyee_le IS NULL) = (taille IS NULL))
);

-- Sans ce GRANT, la table naît invisible à l'application (rôle applicatif).
GRANT SELECT, INSERT, UPDATE, DELETE ON bilan_resultat_videos TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-29_cote_recherche_et_videos_du_bilan.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
