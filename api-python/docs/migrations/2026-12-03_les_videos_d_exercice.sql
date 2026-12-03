-- UN EXERCICE DE LA BIBLIOTHÈQUE PEUT PORTER SA VIDÉO DE DÉMONSTRATION.
--
-- Une vidéo YouTube par couple (exercice, variantes) : celle d'un squat ne
-- montre pas un squat pause. Une ligne de séance lit la vidéo de son couple
-- exact ; son lien propre (`training_exercises.link`), quand elle en a un, passe
-- devant.
--
-- Rien n'est repris des liens déjà posés sur des lignes : un lien de ligne peut
-- être la vidéo d'UN athlète, pas une démonstration pour tous.

BEGIN;

-- LA CLÉ D'UNE COMBINAISON DE VARIANTES : en majuscules, sans doublon, triée.
-- « DS + PAUSE » et « PAUSE + DS » désignent la même ; aucune variante donne `{}`.
-- Une seule définition, pour l'écriture d'une vidéo comme pour sa lecture sur
-- une ligne : deux le feraient diverger au premier ajustement.
CREATE FUNCTION ff_cle_variantes(variantes text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(v ORDER BY v), '{}')
    FROM (SELECT DISTINCT upper(btrim(x)) AS v
            FROM unnest(variantes) AS x WHERE btrim(x) <> '') t
$$;

-- LA VIDÉO DE DÉMONSTRATION D'UN EXERCICE, par couple (exercice, variantes).
--
-- ⚠️ PAR COUPLE, pas par exercice : la vidéo d'un squat ne montre pas un squat
-- pause. Une ligne de séance lit la vidéo de SON couple exact, et rien sinon.
-- L'exercice sans variante est un couple comme un autre : `variantes = '{}'`,
-- jamais NULL — deux NULL échapperaient à l'unicité.
CREATE TABLE videos_d_exercice (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    structure  text NOT NULL REFERENCES structures(slug),
    -- CONSTANTE à 'exercices' : elle n'existe que pour la référence composite
    -- vers la bibliothèque, comme sur les lignes.
    categorie  library_category NOT NULL DEFAULT 'exercices' CHECK (categorie = 'exercices'),
    exercice   text NOT NULL,
    variantes  text[] NOT NULL DEFAULT '{}'
        CONSTRAINT variantes_en_cle CHECK (variantes = ff_cle_variantes(variantes)),
    -- Une adresse YouTube, sous sa forme canonique : le contrat la normalise.
    url        text NOT NULL
        CONSTRAINT url_youtube CHECK (url ~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$'),
    cree_par   text REFERENCES users(uid) ON DELETE SET NULL,
    cree_le    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (structure, exercice, variantes),
    -- Renommer l'exercice dans la bibliothèque emmène ses vidéos.
    FOREIGN KEY (structure, categorie, exercice)
        REFERENCES library_entries (structure, category, name) ON UPDATE CASCADE ON DELETE CASCADE
);

-- Sans ce GRANT, la table naît invisible à l'application.
GRANT SELECT, INSERT, UPDATE, DELETE ON videos_d_exercice TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-03_les_videos_d_exercice.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
