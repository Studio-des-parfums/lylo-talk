// Index des passages (pgvector) : recalculé après chaque sauvegarde ou modification, et
// rattrapé au démarrage puis toutes les 15 minutes (premier déploiement, échec OpenRouter…).
import { pool, query } from '../db.js'
import { chunkSaved, contentHash, embeddingInput, type ChunkSource } from './chunks.js'
import { EMBEDDING_MODEL, embed, embeddingsEnabled, toVector } from './embeddings.js'

interface Row extends ChunkSource {
  id: number
  embeddedHash: string | null
}

const SELECT = 'SELECT id, name, summary, text, translation, embedded_hash AS "embeddedHash" FROM lylo_talk_saved'

// Une seule indexation à la fois : évite deux écritures concurrentes des passages d'une sauvegarde.
let queue: Promise<unknown> = Promise.resolve()
const enqueue = <T>(fn: () => Promise<T>) => {
  const next = queue.then(fn, fn)
  queue = next.catch(() => undefined)
  return next
}

async function indexRow(row: Row): Promise<boolean> {
  const hash = contentHash(EMBEDDING_MODEL, row)
  if (row.embeddedHash === hash) return false
  const chunks = chunkSaved(row)
  const vectors = chunks.length ? await embed(chunks.map((c) => embeddingInput(row.name, c))) : []
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM lylo_talk_chunks WHERE saved_id = $1', [row.id])
    for (const [i, content] of chunks.entries()) {
      await client.query('INSERT INTO lylo_talk_chunks (saved_id, position, content, embedding) VALUES ($1, $2, $3, $4::vector)', [row.id, i, content, toVector(vectors[i])])
    }
    await client.query('UPDATE lylo_talk_saved SET embedded_hash = $1 WHERE id = $2', [hash, row.id])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
  return true
}

/** Indexe une sauvegarde (après création ou modification), sans bloquer la réponse. */
export function scheduleIndex(id: number) {
  if (!embeddingsEnabled() || process.env.NODE_ENV === 'test') return
  void enqueue(async () => {
    const [row] = await query<Row>(`${SELECT} WHERE id = $1`, [id])
    if (row) await indexRow(row)
  }).catch((err) => console.error('Index sémantique :', err instanceof Error ? err.message : err))
}

/** Indexe tout ce qui manque ou a changé. */
export function syncAll() {
  return enqueue(async () => {
    const rows = await query<Row>(SELECT)
    let done = 0
    for (const row of rows) {
      try {
        if (await indexRow(row)) done++
      } catch (err) {
        console.error(`Index sémantique (sauvegarde ${row.id}) :`, err instanceof Error ? err.message : err)
      }
    }
    if (done) console.log(`Index sémantique : ${done} sauvegarde(s) indexée(s).`)
  })
}

export function startSemanticSync() {
  if (!embeddingsEnabled()) {
    console.warn('Index sémantique désactivé : OPENROUTER_API_KEY manquante.')
    return
  }
  void syncAll().catch((err) => console.error('Index sémantique :', err))
  setInterval(() => void syncAll().catch(() => undefined), 15 * 60_000).unref()
}
