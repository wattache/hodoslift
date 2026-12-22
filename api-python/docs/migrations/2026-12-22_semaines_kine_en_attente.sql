-- LES SEMAINES DU KINÉ QUI ATTENDENT CELLE DU COACH.
--
-- Le kiné ne crée jamais de semaine : la structure est au coach. Quand le kiné
-- prolonge ses lignes au-delà de la dernière semaine du coach, la semaine
-- calculée attend ici, avec sa date. Quand le coach supprime une semaine à
-- venir qui porte des lignes du kiné, ces lignes attendent ici aussi. brokkr les
-- pose dans la première semaine du programme qui commence à cette date ou
-- après, qui a des séances et ne porte encore aucune ligne du kiné
-- (`app/entrainement/bloc_kine_prevu.py`).
--
-- ADDITIVE : le serveur en place n'y lit ni n'y écrit.

BEGIN;

CREATE TABLE semaines_kine_en_attente (
    program_id text NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    -- Le premier et le dernier jour de la semaine attendue.
    debut      date NOT NULL,
    fin        date NOT NULL CHECK (fin >= debut),
    -- Les séances, lignes du kiné seules, au format de lecture du contrat.
    seances    jsonb NOT NULL,
    -- Qui les a mises en attente : le kiné qui prolonge, ou le coach qui supprime.
    uid        text NOT NULL,
    -- Ses lignes ouvraient un bloc du kiné : la semaine qui les reçoit l'ouvre.
    debut_de_bloc boolean NOT NULL DEFAULT false,
    -- La suppression du coach qui les a mises en attente ; NULL quand c'est le
    -- kiné qui prolonge. Annuler la suppression les retire d'ici.
    geste      uuid,
    cree_le    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (program_id, debut)
);

-- Sans ce GRANT, la table naît invisible à l'application (FRE-273).
GRANT SELECT, INSERT, UPDATE, DELETE ON semaines_kine_en_attente TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-22_semaines_kine_en_attente.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
