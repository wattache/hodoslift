-- UN COACH OU UN KINÉ PEUT L'ÊTRE DANS PLUSIEURS STRUCTURES.
--
-- Être coach reste une ligne dans `coaches`, que les clés étrangères visent ; OÙ
-- il coache devient une ligne par structure dans `coachs_de_structure`. Même
-- forme pour les kinés. `coaches.structure` et `kines.structure` ne servent
-- plus qu'à la naissance de la ligne : un déclencheur en fait la première
-- appartenance, et l'application ne lit plus que les deux tables.
--
-- ADDITIVE : rien n'est supprimé, le serveur en place continue de lire ses
-- colonnes. ⚠️ Entre cette migration et la livraison du serveur, un coach
-- DÉPLACÉ de structure par l'écran Admin n'a pas sa ligne ici : il ne peut pas
-- créer de fiche dans sa nouvelle structure tant que le nouveau serveur n'est
-- pas en place.

BEGIN;

CREATE TABLE coachs_de_structure (
    uid       text NOT NULL REFERENCES coaches(uid) ON DELETE CASCADE,
    structure text NOT NULL REFERENCES structures(slug),
    PRIMARY KEY (uid, structure)
);

CREATE TABLE kines_de_structure (
    uid       text NOT NULL REFERENCES kines(uid) ON DELETE CASCADE,
    structure text NOT NULL REFERENCES structures(slug),
    PRIMARY KEY (uid, structure)
);

INSERT INTO coachs_de_structure (uid, structure) SELECT uid, structure FROM coaches;
INSERT INTO kines_de_structure  (uid, structure) SELECT uid, structure FROM kines;

-- ⚠️ UN COACH, UN KINÉ NAÎT DANS UNE STRUCTURE : la colonne `structure` de sa
-- ligne ne sert qu'à sa naissance. Ce déclencheur en fait sa première ligne de
-- `coachs_de_structure` (ou `kines_de_structure`), qui seule est lue ensuite ;
-- les autres structures s'y ajoutent une à une.
CREATE FUNCTION ff_premiere_structure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('INSERT INTO %I (uid, structure) VALUES ($1, $2) ON CONFLICT DO NOTHING', TG_ARGV[0])
    USING NEW.uid, NEW.structure;
  RETURN NULL;
END $$;
CREATE TRIGGER premiere_structure AFTER INSERT ON coaches
    FOR EACH ROW EXECUTE FUNCTION ff_premiere_structure('coachs_de_structure');
CREATE TRIGGER premiere_structure AFTER INSERT ON kines
    FOR EACH ROW EXECUTE FUNCTION ff_premiere_structure('kines_de_structure');

-- Une fiche est dans une structure où son coach coache — et un coach ne quitte
-- pas une structure où il lui reste une fiche.
ALTER TABLE athletes ADD CONSTRAINT fiche_dans_une_structure_de_son_coach
    FOREIGN KEY (coach_uid, structure) REFERENCES coachs_de_structure (uid, structure);

-- Les colonnes existantes gardent leur rang : les deux listes s'ajoutent à la fin.
CREATE OR REPLACE VIEW comptes AS
SELECT u.uid, u.email, u.display_name, u.is_admin, u.preferences,
       c.uid IS NOT NULL AS est_coach,
       c.structure       AS coach_structure,
       k.uid IS NOT NULL AS est_kine,
       k.structure       AS kine_structure,
       a.legacy_id       AS athlete_id,
       (SELECT array_agg(DISTINCT x.structure ORDER BY x.structure)
          FROM athletes x WHERE x.user_uid = u.uid) AS athlete_structures,
       coalesce((SELECT array_agg(d.structure ORDER BY d.structure)
                   FROM coachs_de_structure d WHERE d.uid = u.uid), '{}') AS coach_structures,
       coalesce((SELECT array_agg(d.structure ORDER BY d.structure)
                   FROM kines_de_structure d WHERE d.uid = u.uid), '{}')  AS kine_structures
FROM users u
LEFT JOIN coaches  c ON c.uid = u.uid
LEFT JOIN kines    k ON k.uid = u.uid
LEFT JOIN athletes a ON a.user_uid = u.uid;

-- Sans ce GRANT, les tables naissent invisibles à l'application.
GRANT SELECT, INSERT, UPDATE, DELETE ON coachs_de_structure, kines_de_structure TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-03_plusieurs_structures_par_staff.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
