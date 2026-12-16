-- Recherche par le sens (« une conversation qui parle de pharmacie ») : chaque sauvegarde est
-- découpée en passages (résumé + morceaux de transcription/traduction), chacun transformé en
-- vecteur (OpenRouter, mongodb/voyage-4, 1024 dimensions).
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE lylo_talk_chunks (
  id BIGSERIAL PRIMARY KEY,
  saved_id INTEGER NOT NULL REFERENCES lylo_talk_saved(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding vector(1024) NOT NULL
);
-- Recherche exacte, limitée aux passages de l'utilisateur (volume faible : pas d'index HNSW).
CREATE INDEX idx_lt_chunks_saved ON lylo_talk_chunks (saved_id);

-- Empreinte du contenu indexé : on ne recalcule les vecteurs que si le contenu a changé.
ALTER TABLE lylo_talk_saved ADD COLUMN embedded_hash VARCHAR(64) NULL;
