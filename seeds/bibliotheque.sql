-- La bibliothèque MINIMALE d'un bac à sable parti de zéro (`make bac-a-sable-vide`).
--
-- Les specs du harnais réel posent des lignes d'entraînement, et chacune référence
-- un exercice de la bibliothèque de sa structure : sans ces entrées, la clé
-- étrangère refuse la première ligne. Une copie de la production les porte déjà.
--
-- Une spec qui emploie un exercice de plus l'ajoute ici, ou le crée elle-même.
-- Idempotent : rejouable autant qu'on veut.

INSERT INTO library_entries (structure, category, name, competition, supports, domaine)
SELECT s.slug, 'exercices', e.nom, e.competition, e.soutient, e.domaine
FROM structures s
CROSS JOIN (VALUES
  ('MUSCLE UP',         true,  NULL::text[],  'coach'),
  ('PULL UP',           true,  NULL,          'coach'),
  ('CHIN UP',           true,  NULL,          'coach'),
  ('DIPS',              true,  NULL,          'coach'),
  ('SQUAT',             true,  NULL,          'coach'),
  ('BENCH PRESS',       false, ARRAY['DIP'],  'coach'),
  ('DEADLIFT',          false, ARRAY['SQ'],   'coach'),
  ('CURL',              false, ARRAY['PU'],   'coach'),
  ('CURL BICEPS',       false, ARRAY['PU'],   'coach'),
  ('PLANK',             false, NULL,          'les_deux'),
  ('TRICEPS EXTENSION', false, ARRAY['DIP'],  'coach'),
  ('LEG CURL',          false, ARRAY['SQ'],   'coach'),
  ('LEG RAISE',         false, NULL,          'coach'),
  ('BACK EXTENSION',    false, ARRAY['SQ'],   'les_deux'),
  ('EXTERNAL ROTATION', false, NULL,          'les_deux')
) AS e (nom, competition, soutient, domaine)
ON CONFLICT (structure, category, name) DO NOTHING;

INSERT INTO library_entries (structure, category, name)
SELECT s.slug, v.categorie::library_category, v.nom
FROM structures s
CROSS JOIN (VALUES
  -- Assez de variantes pour que la liste dépasse : une spec la fait défiler.
  ('variantes', 'COMP'), ('variantes', 'FREE'), ('variantes', 'RAW'),
  ('variantes', 'HIGH BAR'), ('variantes', 'LOW BAR'), ('variantes', 'BAR'),
  ('variantes', 'NO DIPS'), ('variantes', 'NO SWING'), ('variantes', 'STRICT'),
  ('variantes', 'FULL STIFF SLEEVES'), ('variantes', 'HALF STIFF SLEEVES'),
  ('variantes', 'SOFT SLEEVES SQUAT'), ('variantes', 'PAUSE'), ('variantes', 'TEMPO'),
  ('variantes', 'PIN'), ('variantes', 'BOX'), ('variantes', 'DEFICIT'),
  ('assistances', 'ELASTIQUE'),
  ('tempos', 'DS'), ('tempos', '30X0'),
  ('formats', 'AMRAP'), ('formats', 'CLUSTER'), ('formats', 'EMOM')
) AS v (categorie, nom)
ON CONFLICT (structure, category, name) DO NOTHING;

-- Le modèle du club : avec un seul modèle, « Nouveau bilan » l'ouvre sans passer
-- par la liste que les specs parcourent.
WITH m AS (
  INSERT INTO bilan_modeles (nom, structure)
  SELECT 'Bilan complet', 'french-forge'
  WHERE NOT EXISTS (SELECT 1 FROM bilan_modeles WHERE nom = 'Bilan complet' AND structure = 'french-forge')
  RETURNING id)
INSERT INTO bilan_rubriques (modele_id, libelle, ordre) SELECT id, 'Mobilité', 0 FROM m;
