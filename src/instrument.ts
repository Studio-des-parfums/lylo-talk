// Sentry : chargé avant l'application (`--import`) pour instrumenter Express, Postgres, HTTP…
// Erreurs, traces, logs et crons passent tous par Sentry (plus d'OpenTelemetry séparé pour Railway).
import * as Sentry from '@sentry/node'
import 'dotenv/config'

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE || process.env.RAILWAY_GIT_COMMIT_SHA,
    // Échantillonnage des traces ; les erreurs restent envoyées à 100 %.
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.2),
    integrations: [
      // Les logs console.warn / console.error partent aussi dans Sentry Logs.
      Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    ],
  })
}
