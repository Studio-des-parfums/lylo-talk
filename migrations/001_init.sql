-- Lylo-Talk : transcriptions et traductions sauvegardées (texte seulement, jamais l'audio),
-- rangées dans des dossiers imbriqués propres à chaque utilisateur. user_id = id de
-- l'utilisateur dans la base SDP (pas de clé étrangère : autre base).
-- L'historique non sauvegardé reste dans le navigateur et y est supprimé après 30 jours.
CREATE TABLE IF NOT EXISTS lylo_talk_folders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  parent_id INT NULL,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lt_folders_user (user_id),
  FOREIGN KEY (parent_id) REFERENCES lylo_talk_folders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lylo_talk_saved (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  folder_id INT NULL,
  kind ENUM('transcription', 'translation') NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT NULL,
  -- Résumé IA (résumé, décisions, actions) en JSON.
  summary MEDIUMTEXT NULL,
  text MEDIUMTEXT NOT NULL,
  translation MEDIUMTEXT NULL,
  source_lang VARCHAR(5) NULL,
  target_lang VARCHAR(5) NULL,
  me_name VARCHAR(120) NULL,
  recorded_at DATETIME NOT NULL,
  duration_sec INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lt_saved_user_folder (user_id, folder_id),
  FOREIGN KEY (folder_id) REFERENCES lylo_talk_folders(id) ON DELETE CASCADE
);
