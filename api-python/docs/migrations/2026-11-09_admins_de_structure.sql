-- L'ADMIN D'UNE STRUCTURE (FRE-265).
--
-- Un lien, pas un drapeau sur le compte : on administre UNE structure, et
-- seulement ce que la structure règle (les variantes des records). L'admin de
-- la plateforme (`users.is_admin`) garde l'Équipe, les rôles et l'accès
-- support.

BEGIN;

CREATE TABLE admins_de_structure (
    uid       text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    structure text NOT NULL REFERENCES structures(slug) ON DELETE CASCADE,
    PRIMARY KEY (uid, structure)
);

-- Sans ce GRANT, la table naît invisible à l'application.
GRANT SELECT, INSERT, UPDATE, DELETE ON admins_de_structure TO brokkr_app;

INSERT INTO schema_migrations (fichier)
VALUES ('2026-11-09_admins_de_structure.sql')
ON CONFLICT (fichier) DO NOTHING;

COMMIT;
