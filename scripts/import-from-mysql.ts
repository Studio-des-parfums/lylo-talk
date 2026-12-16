// Reprise unique des anciennes tables lylo_talk_* du MySQL de SDP vers la base Postgres de Lylo-Talk.
// Garde les mêmes id et user_id (id SDP), puis recale les séquences.
//   MYSQL_URL='mysql://…' DATABASE_URL='postgresql://…' npm run import:mysql
// Refuse si la base cible contient déjà des données : on ne fusionne jamais.
import 'dotenv/config'
import mysql from 'mysql2/promise'
import { pool } from '../src/db.js'
import { runMigrations } from '../src/migrate.js'

const mysqlUrl = process.env.MYSQL_URL
if (!mysqlUrl) {
  console.error('MYSQL_URL manquante (base MySQL de SDP, source)')
  process.exit(1)
}

const toJsonb = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'object') return JSON.stringify(v)
  try { return JSON.stringify(JSON.parse(String(v))) } catch { return null }
}

async function main() {
  await runMigrations()
  const { rows: [{ n }] } = await pool.query('SELECT (SELECT count(*) FROM lylo_talk_folders) + (SELECT count(*) FROM lylo_talk_saved) AS n')
  if (Number(n) > 0) throw new Error(`Base cible non vide (${n} lignes) : import annulé`)

  const source = await mysql.createConnection({ uri: mysqlUrl, dateStrings: false })
  const [folders] = await source.query<any[]>('SELECT id, user_id, parent_id, name, created_at FROM lylo_talk_folders ORDER BY id')
  const [saved] = await source.query<any[]>(
    `SELECT id, user_id, folder_id, kind, name, description, summary, text, translation, source_lang, target_lang,
            me_name, recorded_at, duration_sec, created_at FROM lylo_talk_saved ORDER BY id`,
  )
  await source.end()

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Parents d'abord sans lien, puis les liens : l'ordre des id ne garantit pas parent < enfant.
    for (const f of folders) {
      await client.query('INSERT INTO lylo_talk_folders (id, user_id, parent_id, name, created_at) VALUES ($1, $2, NULL, $3, $4)',
        [f.id, f.user_id, f.name, f.created_at])
    }
    for (const f of folders.filter((f) => f.parent_id !== null)) {
      await client.query('UPDATE lylo_talk_folders SET parent_id = $1 WHERE id = $2', [f.parent_id, f.id])
    }
    for (const s of saved) {
      await client.query(
        `INSERT INTO lylo_talk_saved (id, user_id, folder_id, kind, name, description, summary, text, translation, source_lang,
           target_lang, me_name, recorded_at, duration_sec, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [s.id, s.user_id, s.folder_id, s.kind, s.name, s.description, toJsonb(s.summary), s.text, s.translation, s.source_lang,
          s.target_lang, s.me_name, s.recorded_at, s.duration_sec, s.created_at],
      )
    }
    for (const table of ['lylo_talk_folders', 'lylo_talk_saved']) {
      await client.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), coalesce((SELECT max(id) FROM ${table}), 0) + 1, false)`)
    }
    await client.query('COMMIT')
    console.log(`Import terminé : ${folders.length} dossier(s), ${saved.length} sauvegarde(s).`)
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

main()
  .then(() => pool.end())
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
