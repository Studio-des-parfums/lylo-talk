import { Router, Request, Response } from 'express'
import { query } from '../db.js'
import { normalizeSummary } from '../services/lyloTalkSummary.js'
import { scheduleIndex } from '../services/semanticIndex.js'
import { normalizeFilters, parseSearch } from '../services/searchQuery.js'
import { searchSaved } from '../services/semanticSearch.js'

// Dossiers et sauvegardes de chaque utilisateur (il ne voit que les siens).

const router = Router()

const LANG_RE = /^[a-z]{2}$/

// Identifiant SDP de l'utilisateur (vérifié par requireUser).
const userId = (req: Request) => req.sdpUser!.id

/** Dossier appartenant à l'utilisateur (null = racine, toujours valide). */
async function ownsFolder(uid: number, folderId: unknown): Promise<boolean> {
  if (folderId === null || folderId === undefined) return true
  const rows = await query('SELECT id FROM lylo_talk_folders WHERE id = $1 AND user_id = $2', [Number(folderId), uid])
  return rows.length > 0
}

const folderIdOf = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

const handle = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res)
  } catch (err) {
    console.error('Lylo-Talk :', err instanceof Error ? err.message : err)
    res.status(500).json({ error: 'Erreur serveur, réessaie dans un instant' })
  }
}

router.get('/lylo-talk/folders', handle(async (req, res) => {
  const rows = await query('SELECT id, parent_id AS "parentId", name FROM lylo_talk_folders WHERE user_id = $1 ORDER BY name', [userId(req)])
  res.json(rows)
}))

router.post('/lylo-talk/folders', handle(async (req, res) => {
  const uid = userId(req)
  const name = String(req.body.name ?? '').trim().slice(0, 120)
  const parentId = folderIdOf(req.body.parentId)
  if (!name) {
    res.status(400).json({ error: 'Nom du dossier manquant' })
    return
  }
  if (!(await ownsFolder(uid, parentId))) {
    res.status(404).json({ error: 'Dossier parent introuvable' })
    return
  }
  const [r] = await query<{ id: number }>('INSERT INTO lylo_talk_folders (user_id, parent_id, name) VALUES ($1, $2, $3) RETURNING id', [uid, parentId, name])
  res.status(201).json({ id: r.id, parentId, name })
}))

router.patch('/lylo-talk/folders/:id', handle(async (req, res) => {
  const name = String(req.body.name ?? '').trim().slice(0, 120)
  if (!name) {
    res.status(400).json({ error: 'Nom du dossier manquant' })
    return
  }
  await query('UPDATE lylo_talk_folders SET name = $1 WHERE id = $2 AND user_id = $3', [name, Number(req.params.id), userId(req)])
  res.json({ ok: true })
}))

// Supprime le dossier, ses sous-dossiers et leurs sauvegardes (cascade).
router.delete('/lylo-talk/folders/:id', handle(async (req, res) => {
  await query('DELETE FROM lylo_talk_folders WHERE id = $1 AND user_id = $2', [Number(req.params.id), userId(req)])
  res.json({ ok: true })
}))

const summaryJson = (v: unknown) => {
  const s = normalizeSummary(v)
  return s ? JSON.stringify(s) : null
}

const SAVED_COLUMNS = `id, folder_id AS "folderId", kind, name, description, source_lang AS "sourceLang",
  target_lang AS "targetLang", me_name AS "meName", recorded_at AS "recordedAt", duration_sec AS "durationSec", created_at AS "createdAt"`

const MAX_QUERY = 200

// Liste des sauvegardes. Avec ?q= : recherche plein texte (titre, résumé, transcription,
// traduction), insensible aux accents, triée par pertinence, avec un extrait surligné.
router.get('/lylo-talk/saved', handle(async (req, res) => {
  const uid = userId(req)
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, MAX_QUERY) : ''
  if (!q) {
    res.json(await query(`SELECT ${SAVED_COLUMNS} FROM lylo_talk_saved WHERE user_id = $1 ORDER BY recorded_at DESC`, [uid]))
    return
  }
  const rows = await query(
    `SELECT ${SAVED_COLUMNS},
       ts_headline('lylo_fr', text || ' ' || coalesce(translation, ''), fr,
         'StartSel=⟦, StopSel=⟧, MaxFragments=1, MaxWords=24, MinWords=10') AS excerpt
     FROM lylo_talk_saved, websearch_to_tsquery('lylo_fr', $2) AS fr, websearch_to_tsquery('lylo_simple', $2) AS simple
     WHERE user_id = $1 AND (search @@ fr OR search @@ simple)
     ORDER BY ts_rank(search, fr) + ts_rank(search, simple) DESC, recorded_at DESC
     LIMIT 100`,
    [uid, q],
  )
  res.json(rows)
}))

// Recherche en langage naturel. { q } : analysée en filtres (sujet, personnes, période) ;
// { q, filters } : q affine les filtres déjà posés ; { filters } seul : étiquette retirée, sans IA.
// fast : aperçu pendant la frappe, analyse locale seulement (jamais le modèle, trop lent).
router.post('/lylo-talk/saved/search', handle(async (req, res) => {
  const q = typeof req.body?.q === 'string' ? req.body.q.trim().slice(0, MAX_QUERY) : ''
  const previous = normalizeFilters(req.body?.filters)
  const filters = q ? await parseSearch(q, previous, { useModel: req.body?.fast !== true }) : previous
  const results = filters.topic || filters.people.length || filters.from || filters.to ? await searchSaved(userId(req), filters) : []
  res.json({ filters, results })
}))

router.get('/lylo-talk/saved/:id', handle(async (req, res) => {
  const [row] = await query(`SELECT ${SAVED_COLUMNS}, text, translation, summary FROM lylo_talk_saved WHERE id = $1 AND user_id = $2`, [Number(req.params.id), userId(req)])
  if (!row) {
    res.status(404).json({ error: 'Sauvegarde introuvable' })
    return
  }
  res.json(row)
}))

router.post('/lylo-talk/saved', handle(async (req, res) => {
  const uid = userId(req)
  const b = req.body ?? {}
  const kind = b.kind === 'translation' ? 'translation' : 'transcription'
  const name = String(b.name ?? '').trim().slice(0, 200)
  const text = typeof b.text === 'string' ? b.text : ''
  const folderId = folderIdOf(b.folderId)
  if (!name || !text.trim()) {
    res.status(400).json({ error: 'Nom ou contenu manquant' })
    return
  }
  if (!(await ownsFolder(uid, folderId))) {
    res.status(404).json({ error: 'Dossier introuvable' })
    return
  }
  const lang = (v: unknown) => (typeof v === 'string' && LANG_RE.test(v) ? v : null)
  const recordedAt = new Date(Number(b.recordedAt) || Date.now())
  const [r] = await query<{ id: number }>(
    `INSERT INTO lylo_talk_saved (user_id, folder_id, kind, name, description, summary, text, translation, source_lang, target_lang, me_name, recorded_at, duration_sec)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [uid, folderId, kind, name, typeof b.description === 'string' ? b.description.slice(0, 5000) : null, summaryJson(b.summary), text,
      kind === 'translation' && typeof b.translation === 'string' ? b.translation : null,
      lang(b.sourceLang), lang(b.targetLang), typeof b.meName === 'string' ? b.meName.slice(0, 120) : null,
      recordedAt, Math.max(0, Math.round(Number(b.durationSec) || 0))],
  )
  scheduleIndex(r.id)
  res.status(201).json({ id: r.id })
}))

// Renommer, modifier le texte ou la description, déplacer.
router.patch('/lylo-talk/saved/:id', handle(async (req, res) => {
  const uid = userId(req)
  const id = Number(req.params.id)
  if (typeof req.body.name === 'string' && req.body.name.trim()) {
    await query('UPDATE lylo_talk_saved SET name = $1 WHERE id = $2 AND user_id = $3', [req.body.name.trim().slice(0, 200), id, uid])
  }
  if (typeof req.body.text === 'string' && req.body.text.trim()) {
    await query('UPDATE lylo_talk_saved SET text = $1 WHERE id = $2 AND user_id = $3', [req.body.text, id, uid])
  }
  if (typeof req.body.translation === 'string') {
    await query("UPDATE lylo_talk_saved SET translation = $1 WHERE id = $2 AND user_id = $3 AND kind = 'translation'", [req.body.translation, id, uid])
  }
  if (typeof req.body.description === 'string') {
    await query('UPDATE lylo_talk_saved SET description = $1 WHERE id = $2 AND user_id = $3', [req.body.description.slice(0, 5000), id, uid])
  }
  if ('summary' in req.body) {
    await query('UPDATE lylo_talk_saved SET summary = $1 WHERE id = $2 AND user_id = $3', [summaryJson(req.body.summary), id, uid])
  }
  if ('folderId' in req.body) {
    const folderId = folderIdOf(req.body.folderId)
    if (!(await ownsFolder(uid, folderId))) {
      res.status(404).json({ error: 'Dossier introuvable' })
      return
    }
    await query('UPDATE lylo_talk_saved SET folder_id = $1 WHERE id = $2 AND user_id = $3', [folderId, id, uid])
  }
  // Recalcule les passages si le contenu a changé (sans effet pour un simple déplacement).
  scheduleIndex(id)
  res.json({ ok: true })
}))

router.delete('/lylo-talk/saved/:id', handle(async (req, res) => {
  await query('DELETE FROM lylo_talk_saved WHERE id = $1 AND user_id = $2', [Number(req.params.id), userId(req)])
  res.json({ ok: true })
}))

export default router
