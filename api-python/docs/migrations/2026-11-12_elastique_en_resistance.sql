-- L'ÉLASTIQUE PEUT RÉSISTER, PAS SEULEMENT AIDER (FRE-266).
--
-- `assistance` (RB15, RB25…) disait toujours un élastique qui AIDE. Faux pour un
-- bench ou des pompes avec élastique en plus de la barre. La charge reste en
-- kilos ; ce booléen dit le SENS. `false` = aide, ce que portent toutes les
-- lignes existantes. Sur les trois tables de lignes : la génération recopie la
-- BASE dans la séance.

BEGIN;

ALTER TABLE training_exercises       ADD COLUMN assistance_resiste boolean NOT NULL DEFAULT false;
ALTER TABLE training_base_principles ADD COLUMN assistance_resiste boolean NOT NULL DEFAULT false;
ALTER TABLE training_base_accessories ADD COLUMN assistance_resiste boolean NOT NULL DEFAULT false;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-12_elastique_en_resistance.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
