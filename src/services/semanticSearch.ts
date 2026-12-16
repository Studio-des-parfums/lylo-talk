// Recherche dans les sauvegardes à partir de filtres : sujet par le sens (passages vectorisés,
// combiné au plein texte pour les mots exacts), personnes et période par filtres exacts.
import { query } from '../db.js'
import { embed, embeddingsEnabled, toVector } from './embeddings.js'
import type { SearchFilters } from './searchQuery.js'

/** Similarité cosinus minimale d'un passage (Voyage 4, mesurée : sujet abordé 0,38–0,6 ; absent 0,19–0,34). */
export const MIN_SIMILARITY = Number(process.env.SEMANTIC_MIN_SIMILARITY) || 0.35
const LIMIT = 50

export const SAVED_COLUMNS = `s.id, s.folder_id AS "folderId", s.kind, s.name, s.description, s.source_lang AS "sourceLang",
  s.target_lang AS "targetLang", s.me_name AS "meName", s.recorded_at AS "recordedAt", s.duration_sec AS "durationSec", s.created_at AS "createdAt"`

const HEADLINE = "'StartSel=⟦, StopSel=⟧, MaxFragments=1, MaxWords=30, MinWords=12'"

/** Conditions exactes (utilisateur, personnes, période) sur la table s, paramètres à partir de $start. */
export function filterSql(uid: number, f: SearchFilters, params: unknown[]): string {
  params.push(uid)
  const where = [`s.user_id = $${params.length}`]
  for (const person of f.people) {
    // Le nom n'importe où : intervenant (« Kilian : … »), cité dans le texte, le titre ou le résumé.
    params.push(`%${person.toLowerCase()}%`)
    where.push(`unaccent(lower(s.name || ' ' || s.text || ' ' || coalesce(s.translation, '') || ' ' || coalesce(s.summary::text, ''))) LIKE unaccent($${params.length})`)
  }
  if (f.from) {
    params.push(f.from)
    where.push(`s.recorded_at >= $${params.length}::date`)
  }
  if (f.to) {
    params.push(f.to)
    where.push(`s.recorded_at < $${params.length}::date + 1`)
  }
  return where.join(' AND ')
}

/** Mots surlignés dans l'extrait : sujet et personnes, en OU. */
function headlineTerms(f: SearchFilters): string {
  return [f.topic ?? '', ...f.people].join(' ').replace(/["']/g, ' ').split(/\s+/).filter((w) => w.length > 1).join(' or ')
}

export async function searchSaved(uid: number, f: SearchFilters) {
  const params: unknown[] = []
  const where = filterSql(uid, f, params)
  params.push(headlineTerms(f))
  const terms = `websearch_to_tsquery('lylo_fr', $${params.length})`

  // Sans sujet : toutes les sauvegardes qui passent les filtres, les plus récentes d'abord.
  if (!f.topic) {
    return query(
      `SELECT ${SAVED_COLUMNS}, ts_headline('lylo_fr', s.text, ${terms}, ${HEADLINE}) AS excerpt
       FROM lylo_talk_saved s WHERE ${where} ORDER BY s.recorded_at DESC LIMIT ${LIMIT}`,
      params,
    )
  }

  params.push(f.topic)
  const topic = `$${params.length}`
  let vector: number[] | null = null
  if (embeddingsEnabled()) {
    try {
      ;[vector] = await embed([f.topic])
    } catch (err) {
      console.warn('Recherche : vecteurs indisponibles, plein texte seul :', err instanceof Error ? err.message : err)
    }
  }

  // Repli : plein texte sur le sujet.
  if (!vector) {
    return query(
      `SELECT ${SAVED_COLUMNS}, ts_headline('lylo_fr', s.text, ${terms}, ${HEADLINE}) AS excerpt
       FROM lylo_talk_saved s
       WHERE ${where} AND (s.search @@ websearch_to_tsquery('lylo_fr', ${topic}) OR s.search @@ websearch_to_tsquery('lylo_simple', ${topic}))
       ORDER BY ts_rank(s.search, websearch_to_tsquery('lylo_fr', ${topic})) DESC, s.recorded_at DESC LIMIT ${LIMIT}`,
      params,
    )
  }

  params.push(toVector(vector), MIN_SIMILARITY)
  const vec = `$${params.length - 1}::vector`
  const min = `$${params.length}`
  // Meilleur passage de chaque sauvegarde ; score = sens + petit bonus si les mots y sont.
  return query(
    `WITH best AS (
       SELECT DISTINCT ON (c.saved_id) c.saved_id, c.content, 1 - (c.embedding <=> ${vec}) AS similarity
       FROM lylo_talk_chunks c JOIN lylo_talk_saved s ON s.id = c.saved_id
       WHERE ${where}
       ORDER BY c.saved_id, c.embedding <=> ${vec}
     )
     SELECT ${SAVED_COLUMNS}, ts_headline('lylo_fr', b.content, ${terms}, ${HEADLINE}) AS excerpt,
       round((b.similarity + least(ts_rank(s.search, websearch_to_tsquery('lylo_fr', ${topic})), 0.1))::numeric, 3)::float AS score
     FROM best b JOIN lylo_talk_saved s ON s.id = b.saved_id
     WHERE b.similarity >= ${min} OR s.search @@ websearch_to_tsquery('lylo_fr', ${topic})
     ORDER BY score DESC, s.recorded_at DESC LIMIT ${LIMIT}`,
    params,
  )
}
