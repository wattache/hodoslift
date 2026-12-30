-- LE COACH QU'UN ATHLÈTE CHOISIT COMME KINÉ NE L'EST QUE POUR LUI.
--
-- `athletes.kine_uid` vise `kines`, et y entrer donnait d'office une structure
-- (`ff_premiere_structure`) : ce coach était proposé à toute la structure, et
-- pouvait se nommer kiné de ses autres athlètes, donc lire leurs bilans. Une ligne
-- de `kines` peut désormais n'avoir aucune structure.
--
-- ⚠️ À JOUER AVANT DE DÉPLOYER : sans elle, choisir son coach échoue.
--
-- Aucune donnée touchée : les coachs déjà devenus kinés par ce chemin le restent,
-- leur retirer le rôle est une décision de l'admin.

BEGIN;

ALTER TABLE kines ALTER COLUMN structure DROP NOT NULL;

CREATE OR REPLACE FUNCTION ff_premiere_structure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.structure IS NOT NULL THEN
    EXECUTE format('INSERT INTO %I (uid, structure) VALUES ($1, $2) ON CONFLICT DO NOTHING', TG_ARGV[0])
      USING NEW.uid, NEW.structure;
  END IF;
  RETURN NULL;
END $$;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-30_kine_choisi_sans_structure.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
