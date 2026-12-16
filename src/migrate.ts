import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
// migrations/ à la racine du dépôt (src/ en dev, dist/ en prod : même parent).
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations')

/** Applique les migrations SQL pas encore passées, chacune dans sa transaction (au démarrage). */
export async function runMigrations() {
  const client = await pool.connect()
  try {
    await client.query('CREATE TABLE IF NOT EXISTS _migrations (name VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())')
    const { rows } = await client.query<{ name: string }>('SELECT name FROM _migrations')
    const applied = new Set(rows.map((r) => r.name))

    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
    for (const file of files) {
      if (applied.has(file)) continue
      console.log(`▶  ${file}`)
      await client.query('BEGIN')
      try {
        // Sans paramètres : plusieurs instructions acceptées dans un seul appel.
        await client.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'))
        await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file])
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      }
    }
    console.log('Migrations terminées.')
  } finally {
    client.release()
  }
}

// Lancé directement (npm run migrate).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await import('dotenv/config')
  runMigrations()
    .then(() => pool.end())
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
