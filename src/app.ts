// Application Express sans démarrage (serveur, migrations) : importable par les tests.
import * as Sentry from '@sentry/node'
import express from 'express'
import cors from 'cors'
import { requireLyloTalkAccess, requireUser } from './middleware/requireUser.js'
import savedRoutes from './routes/saved.js'
import aiRoutes from './routes/ai.js'

export const app = express()
const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean)
app.use(cors({ origin: origins.length ? origins : '*' }))
// Les sauvegardes contiennent de longues transcriptions.
app.use(express.json({ limit: '10mb' }))

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})

// Toutes les routes /api : utilisateur SDP actif ayant accès au projet Lylo-Talk.
app.use('/api', requireUser, requireLyloTalkAccess)
app.use('/api', savedRoutes)
app.use('/api', aiRoutes)

// Erreurs non gérées des routes → Sentry (après toutes les routes).
Sentry.setupExpressErrorHandler(app)
