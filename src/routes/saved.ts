import { Router, Request, Response } from 'express'
import pool from '../db.js'
import { normalizeSummary } from '../services/lyloTalkSummary.js'

// Dossiers et sauvegardes de chaque utilisateur (il ne voit que les siens).

const router = Router()

const LANG_RE = /^[a-z]{2}$/

// Identifiant SDP de l'utilisateur (vérifié par requireUser).
const userId = (req: Request) => req.sdpUser!.id

/** Dossier appartenant à l'utilisateur (null = racine, toujours valide). */
async function ownsFolder(uid: number, folderId: unknown): Promise<boolean> {
  if (folderId === null || folderId === undefined) return true
  const [rows] = await pool.query<any[]>('SELECT id FROM lylo_talk_folders WHERE id = ? AND user_id = ?', [Number(folderId), uid])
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
  const uid = userId(req)
  const [rows] = await pool.query('SELECT id, parent_id AS parentId, name FROM lylo_talk_folders WHERE user_id = ? ORDER BY name', [uid])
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
  const [r] = await pool.query<any>('INSERT INTO lylo_talk_folders (user_id, parent_id, name) VALUES (?, ?, ?)', [uid, parentId, name])
  res.status(201).json({ id: r.insertId, parentId, name })
}))

router.patch('/lylo-talk/folders/:id', handle(async (req, res) => {
  const uid = userId(req)
  const name = String(req.body.name ?? '').trim().slice(0, 120)
  if (!name) {
    res.status(400).json({ error: 'Nom du dossier manquant' })
    return
  }
  await pool.query('UPDATE lylo_talk_folders SET name = ? WHERE id = ? AND user_id = ?', [name, Number(req.params.id), uid])
  res.json({ ok: true })
}))

// Supprime le dossier, ses sous-dossiers et leurs sauvegardes (cascade).
router.delete('/lylo-talk/folders/:id', handle(async (req, res) => {
  const uid = userId(req)
  await pool.query('DELETE FROM lylo_talk_folders WHERE id = ? AND user_id = ?', [Number(req.params.id), uid])
  res.json({ ok: true })
}))

const summaryJson = (v: unknown) => {
  const s = normalizeSummary(v)
  return s ? JSON.stringify(s) : null
}

const SAVED_COLUMNS = `id, folder_id AS folderId, kind, name, description, source_lang AS sourceLang,
  target_lang AS targetLang, me_name AS meName, recorded_at AS recordedAt, duration_sec AS durationSec, created_at AS createdAt`

router.get('/lylo-talk/saved', handle(async (req, res) => {
  const uid = userId(req)
  const [rows] = await pool.query(`SELECT ${SAVED_COLUMNS} FROM lylo_talk_saved WHERE user_id = ? ORDER BY recorded_at DESC`, [uid])
  res.json(rows)
}))

router.get('/lylo-talk/saved/:id', handle(async (req, res) => {
  const uid = userId(req)
  const [rows] = await pool.query<any[]>(`SELECT ${SAVED_COLUMNS}, text, translation, summary FROM lylo_talk_saved WHERE id = ? AND user_id = ?`, [Number(req.params.id), uid])
  if (!rows[0]) {
    res.status(404).json({ error: 'Sauvegarde introuvable' })
    return
  }
  const row = rows[0]
  try { row.summary = row.summary ? JSON.parse(row.summary) : null } catch { row.summary = null }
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
  const [r] = await pool.query<any>(
    `INSERT INTO lylo_talk_saved (user_id, folder_id, kind, name, description, summary, text, translation, source_lang, target_lang, me_name, recorded_at, duration_sec)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uid, folderId, kind, name, typeof b.description === 'string' ? b.description.slice(0, 5000) : null, summaryJson(b.summary), text,
      kind === 'translation' && typeof b.translation === 'string' ? b.translation : null,
      lang(b.sourceLang), lang(b.targetLang), typeof b.meName === 'string' ? b.meName.slice(0, 120) : null,
      recordedAt, Math.max(0, Math.round(Number(b.durationSec) || 0))],
  )
  res.status(201).json({ id: r.insertId })
}))

// Renommer, modifier le texte ou la description, déplacer.
router.patch('/lylo-talk/saved/:id', handle(async (req, res) => {
  const uid = userId(req)
  const id = Number(req.params.id)
  if (typeof req.body.name === 'string' && req.body.name.trim()) {
    await pool.query('UPDATE lylo_talk_saved SET name = ? WHERE id = ? AND user_id = ?', [req.body.name.trim().slice(0, 200), id, uid])
  }
  if (typeof req.body.text === 'string' && req.body.text.trim()) {
    await pool.query('UPDATE lylo_talk_saved SET text = ? WHERE id = ? AND user_id = ?', [req.body.text, id, uid])
  }
  if (typeof req.body.translation === 'string') {
    await pool.query("UPDATE lylo_talk_saved SET translation = ? WHERE id = ? AND user_id = ? AND kind = 'translation'", [req.body.translation, id, uid])
  }
  if (typeof req.body.description === 'string') {
    await pool.query('UPDATE lylo_talk_saved SET description = ? WHERE id = ? AND user_id = ?', [req.body.description.slice(0, 5000), id, uid])
  }
  if ('summary' in req.body) {
    await pool.query('UPDATE lylo_talk_saved SET summary = ? WHERE id = ? AND user_id = ?', [summaryJson(req.body.summary), id, uid])
  }
  if ('folderId' in req.body) {
    const folderId = folderIdOf(req.body.folderId)
    if (!(await ownsFolder(uid, folderId))) {
      res.status(404).json({ error: 'Dossier introuvable' })
      return
    }
    await pool.query('UPDATE lylo_talk_saved SET folder_id = ? WHERE id = ? AND user_id = ?', [folderId, id, uid])
  }
  res.json({ ok: true })
}))

router.delete('/lylo-talk/saved/:id', handle(async (req, res) => {
  const uid = userId(req)
  await pool.query('DELETE FROM lylo_talk_saved WHERE id = ? AND user_id = ?', [Number(req.params.id), uid])
  res.json({ ok: true })
}))

export default router
