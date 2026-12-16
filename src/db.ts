import pg from 'pg'

// Base Postgres de Lylo-Talk. DATABASE_URL : référence Railway en prod, Docker en local.
// DATABASE_SSL=true seulement pour une URL publique (le réseau privé Railway n'en a pas besoin).
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://dev:dev@localhost:5434/lylo_talk',
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
})

/** Exécute une requête paramétrée ($1, $2…) et renvoie ses lignes. */
export async function query<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(sql, params)
  return rows as T[]
}

export default { query }
