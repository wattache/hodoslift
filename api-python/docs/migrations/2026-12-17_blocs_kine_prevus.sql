-- LE BLOC DU KINÉ QUI ATTEND SA SEMAINE.
--
-- Le kiné génère : son bloc démarre la semaine qui suit la semaine en cours, par
-- les dates. Quand le coach ne l'a pas encore créée, la trame n'a nulle part où
-- vivre — la trame du bloc du coach est déjà celle du bloc en cours. Elle attend
-- ici, avec la date de sa semaine 1, et brokkr la pose dans la première semaine
-- du programme qui commence à cette date ou après, dès qu'elle a des séances
-- (`app/entrainement/bloc_kine_prevu.py`).
--
-- ⚠️ UNE LIGNE AU PLUS PAR PROGRAMME : un nouveau bloc prévu remplace l'ancien.
-- ⚠️ `make invariants` refuse un bloc prévu dont la semaine existe déjà
-- (`bloc_kine_prevu_sans_semaine`) : c'est lui qui attrape un chemin de
-- création de semaine qui oublierait de le poser.
--
-- ADDITIVE : le serveur en place n'y lit ni n'y écrit.

BEGIN;

CREATE TABLE blocs_kine_prevus (
    program_id text PRIMARY KEY REFERENCES programs(id) ON DELETE CASCADE,
    -- Le premier jour de la semaine 1 prévue.
    debut      date NOT NULL,
    -- La trame du kiné, au format `BaseContent` du contrat. Seules ses lignes
    -- `rehab` s'écrivent ; la méta (jours, dates) ne sert qu'à l'aperçu.
    trame      jsonb NOT NULL,
    kine_uid   text NOT NULL,
    cree_le    timestamptz NOT NULL DEFAULT now()
);

-- Sans ce GRANT, la table naît invisible à l'application (FRE-273).
GRANT SELECT, INSERT, UPDATE, DELETE ON blocs_kine_prevus TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-17_blocs_kine_prevus.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
