-- Lylo-Talk : transcriptions et traductions sauvegardées (texte seulement, jamais l'audio),
-- rangées dans des dossiers imbriqués propres à chaque utilisateur. user_id = id de
-- l'utilisateur dans la base SDP (pas de clé étrangère : autre base).
-- L'historique non sauvegardé reste dans le navigateur et y est supprimé après 30 jours.

-- Recherche plein texte en français, insensible aux accents (« negociation » trouve « négociation »).
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE TEXT SEARCH CONFIGURATION lylo_fr (COPY = french);
ALTER TEXT SEARCH CONFIGURATION lylo_fr ALTER MAPPING FOR hword, hword_part, word WITH unaccent, french_stem;
-- Traductions : langue variable, donc sans racinisation.
CREATE TEXT SEARCH CONFIGURATION lylo_simple (COPY = simple);
ALTER TEXT SEARCH CONFIGURATION lylo_simple ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;

CREATE TABLE lylo_talk_folders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  parent_id INTEGER NULL REFERENCES lylo_talk_folders(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_lt_folders_user ON lylo_talk_folders (user_id);

CREATE TABLE lylo_talk_saved (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  folder_id INTEGER NULL REFERENCES lylo_talk_folders(id) ON DELETE CASCADE,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('transcription', 'translation')),
  name VARCHAR(200) NOT NULL,
  description TEXT NULL,
  -- Résumé IA : { resume, decisions[], actions[{ tache, qui, echeance }] }.
  summary JSONB NULL,
  text TEXT NOT NULL,
  translation TEXT NULL,
  source_lang VARCHAR(5) NULL,
  target_lang VARCHAR(5) NULL,
  me_name VARCHAR(120) NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Index de recherche : titre (poids A), résumé (B), transcription (C), traduction (D).
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('lylo_fr', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('lylo_fr', coalesce(summary ->> 'resume', '')), 'B') ||
    setweight(to_tsvector('lylo_fr', text), 'C') ||
    setweight(to_tsvector('lylo_simple', coalesce(translation, '')), 'D')
  ) STORED
);
CREATE INDEX idx_lt_saved_user_folder ON lylo_talk_saved (user_id, folder_id);
CREATE INDEX idx_lt_saved_search ON lylo_talk_saved USING GIN (search);
