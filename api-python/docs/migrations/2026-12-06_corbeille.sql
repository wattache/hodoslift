-- LA CORBEILLE : CE QU'UNE SUPPRESSION DÉFAIT, GARDÉ LE TEMPS DE L'ANNULER.
--
-- Supprimer une ligne, une séance, une semaine, un bloc ou un macro efface pour
-- de bon, tout de suite : personne ne voit plus ce qui est parti. La corbeille
-- en garde de quoi le remettre — les lignes supprimées, cascade comprise, et la
-- valeur D'AVANT de chaque colonne que le geste a retouchée à côté (la
-- renumérotation des voisins, un groupe délié, le lien d'une gêne).
--
-- ⚠️ UN GESTE NE SE GARDE QUE S'IL S'ANNONCE : le déclencheur ne se lève que
-- dans une transaction qui a posé `hodos.geste`. Toute autre écriture — une
-- frappe d'athlète, une trame réécrite, un script — passe sans rien y laisser.
--
-- ⚠️ LA CORBEILLE NE CONNAÎT PAS SES TABLES : une ligne y entre telle quelle,
-- sous le nom de sa table. Couvrir une table de plus, c'est lui poser le
-- déclencheur — et l'ajouter à la liste de `app/corbeille`, qui dit dans quel
-- ordre remettre. `make invariants` refuse qu'une table emportée par la cascade
-- reste sans déclencheur.
--
-- ADDITIVE : le serveur en place ne pose jamais `hodos.geste`, donc n'écrit
-- rien ici.

BEGIN;

CREATE TABLE corbeille (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    geste         uuid NOT NULL,
    -- Avec le programme part ce qu'on gardait de lui.
    program_id    text NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    uid           text NOT NULL,
    table_origine text NOT NULL,
    effet         text NOT NULL CHECK (effet IN ('supprimee', 'modifiee')),
    -- La clé primaire de la ligne, et ce qu'il faut y remettre : la ligne
    -- entière si elle a été supprimée, les seules colonnes retouchées sinon.
    cle           jsonb NOT NULL,
    ligne         jsonb NOT NULL,
    garde_le      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX corbeille_geste_idx ON corbeille (geste);

-- Sans ce GRANT, la table naît invisible à l'application. Pas d'UPDATE : une
-- ligne gardée ne se retouche pas.
GRANT SELECT, INSERT, DELETE ON corbeille TO brokkr_app;

-- Les arguments du déclencheur nomment la clé primaire de sa table.
CREATE FUNCTION ff_garder_dans_la_corbeille() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  geste jsonb := current_setting('hodos.geste', true)::jsonb;
  -- Sans ses colonnes ENGENDRÉES : elles se recalculent seules, et Postgres
  -- refuse qu'on les fournisse à la remise.
  avant jsonb := to_jsonb(OLD) - ARRAY(SELECT a.attname::text FROM pg_attribute a
                                        WHERE a.attrelid = TG_RELID AND a.attgenerated <> '');
  cle   jsonb := '{}';
  garde jsonb;
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 LOOP
    cle := cle || jsonb_build_object(TG_ARGV[i], avant -> TG_ARGV[i]);
  END LOOP;
  IF TG_OP = 'DELETE' THEN
    garde := avant;
  ELSE
    SELECT jsonb_object_agg(c.key, c.value) INTO garde
      FROM jsonb_each(avant) c
     WHERE NOT cle ? c.key AND c.value IS DISTINCT FROM to_jsonb(NEW) -> c.key;
    -- Une écriture qui ne change rien n'a rien à défaire.
    IF garde IS NULL THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO corbeille (geste, program_id, uid, table_origine, effet, cle, ligne)
  VALUES ((geste ->> 'id')::uuid, geste ->> 'programme', geste ->> 'uid', TG_TABLE_NAME,
          CASE TG_OP WHEN 'DELETE' THEN 'supprimee' ELSE 'modifiee' END, cle, garde);
  RETURN NULL;
END $$;

-- ⚠️ `NULLIF(…, '')` : un réglage posé pour UNE transaction ne redevient pas
-- NULL quand elle se termine, il redevient VIDE pour le reste de la connexion.
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_macros
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_blocks
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_base_principles
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_base_accessories
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON regles_de_principe
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('principe_id', 'semaine');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON block_objectives
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_weeks
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_sessions
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_exercises
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON training_sets
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');
-- La gêne survit à sa ligne de séance : la clé étrangère la DÉLIE (`SET NULL`),
-- et c'est ce lien qu'on garde.
CREATE TRIGGER corbeille AFTER UPDATE OR DELETE ON douleur_log_exercices
  FOR EACH ROW WHEN (NULLIF(current_setting('hodos.geste', true), '') IS NOT NULL)
  EXECUTE FUNCTION ff_garder_dans_la_corbeille('id');

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-06_corbeille.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
