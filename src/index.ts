import 'dotenv/config'
import { app } from './app.js'
import { runMigrations } from './migrate.js'
import { startSemanticSync } from './services/semanticIndex.js'

const PORT = Number(process.env.PORT) || 3004

// Migrations avant d'accepter des requêtes : un schéma en retard ferait échouer les routes.
await runMigrations()
app.listen(PORT, () => {
  console.log(`lylo-talk-back running on http://localhost:${PORT}`)
  // Vecteurs des sauvegardes pas encore indexées (en arrière-plan).
  startSemanticSync()
})
