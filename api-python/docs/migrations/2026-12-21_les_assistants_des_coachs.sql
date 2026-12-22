-- LES ASSISTANTS DES COACHS : UNE CLÉ POUR SE CONNECTER, UNE PROPOSITION À OUVRIR.
--
-- Un coach branche son Claude sur brokkr (`/mcp`) avec une clé qu'il crée dans
-- son Profil. L'assistant lit la trame d'un bloc, rejoue des gestes dessus, et
-- dépose une PROPOSITION ; il n'écrit jamais dans un programme. Le coach ouvre
-- la proposition dans Hodos et l'applique lui-même (`app/assistants`).
--
-- ⚠️ LA CLÉ N'EST PAS ICI : seule son empreinte sha-256 l'est. Une clé perdue se
-- recrée, elle ne se relit pas.
--
-- ⚠️ `propositions_de_trame.block_id` N'EST PAS UNE CLÉ ÉTRANGÈRE : une table
-- emportée par la cascade d'un bloc devrait porter le déclencheur de la
-- corbeille (`corbeille_couvre_la_cascade`). Une proposition dont le bloc est
-- parti ne s'ouvre plus, et c'est tout.
--
-- ADDITIVE : le serveur en place n'y lit ni n'y écrit.

BEGIN;

CREATE TABLE cles_d_assistant (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    uid        text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    empreinte  text NOT NULL UNIQUE,
    cree_le    timestamptz NOT NULL DEFAULT now(),
    utilise_le timestamptz,
    revoque_le timestamptz
);
CREATE INDEX cles_d_assistant_uid_idx ON cles_d_assistant (uid);

CREATE TABLE propositions_de_trame (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    uid        text NOT NULL,
    program_id text NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    block_id   uuid NOT NULL,
    -- L'empreinte de la trame dont la proposition est partie
    -- (`propositions.version_de_la_trame`) : si la trame a bougé, elle est périmée.
    version    text NOT NULL,
    -- La trame proposée, au format `BaseContent` du contrat, et les noms qu'elle
    -- porte hors de la bibliothèque (`[{name, suggestions}]`).
    trame      jsonb NOT NULL,
    inconnus   jsonb NOT NULL DEFAULT '[]',
    cree_le    timestamptz NOT NULL DEFAULT now(),
    expire_le  timestamptz NOT NULL DEFAULT now() + interval '7 days'
);

-- Sans ces GRANT, les tables naissent invisibles à l'application (FRE-273).
-- Pas de DELETE : une clé se révoque, une proposition expire.
GRANT SELECT, INSERT, UPDATE ON cles_d_assistant TO brokkr_app;
GRANT SELECT, INSERT ON propositions_de_trame TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-12-21_les_assistants_des_coachs.sql')
ON CONFLICT (fichier) DO NOTHING;
COMMIT;
