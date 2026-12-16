import { Router, Request, Response } from 'express'
import multer from 'multer'
import { summarizeTalk } from '../services/lyloTalkSummary.js'
import { synthesizeSpeech } from '../services/fishSpeech.js'
import { transcribeWithFish } from '../services/fishTranscription.js'
import { translateText, LIVE_LANGUAGES } from '../services/translation.js'

// Services IA (OpenRouter) : voix, résumé, transcription et traduction.

const router = Router()
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } })

const fail = (res: Response, label: string, message: string) => (err: unknown) => {
  console.error(`${label} :`, err instanceof Error ? err.message : err)
  res.status(502).json({ error: message })
}

// Lecture à voix haute d'un texte (MP3).
router.post('/lylo-talk/speak', async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1000) : ''
  if (!text) {
    res.status(400).json({ error: 'Texte vide' })
    return
  }
  await synthesizeSpeech(text, req.body.gender === 'male' ? 'male' : 'female')
    .then((audio) => { res.set('Content-Type', 'audio/mpeg').send(audio) })
    .catch(fail(res, 'Synthèse vocale', 'La synthèse vocale a échoué'))
})

// Résumé IA d'un échange : résumé, décisions, actions.
router.post('/lylo-talk/summary', async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
  if (!text) {
    res.status(400).json({ error: 'Texte vide' })
    return
  }
  await summarizeTalk(text)
    .then((summary) => { res.json({ summary }) })
    .catch(fail(res, 'Résumé', "Le résumé n'a pas pu être généré, réessaie dans un instant"))
})

// Transcription d'un morceau d'audio (WAV) par Fish Audio.
router.post('/lylo-talk/transcribe', audioUpload.single('audio'), async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'Audio manquant' })
    return
  }
  const language = LIVE_LANGUAGES[req.body.language] ? req.body.language : 'fr'
  await transcribeWithFish(req.file.buffer, language)
    .then((segments) => { res.json({ segments }) })
    .catch(fail(res, 'Transcription Fish Audio', 'La transcription en ligne a échoué'))
})

// Traduction de texte.
router.post('/lylo-talk/translate', async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2000) : ''
  const source = String(req.body?.source ?? '')
  const target = String(req.body?.target ?? '')
  if (!text || !LIVE_LANGUAGES[source] || !LIVE_LANGUAGES[target]) {
    res.status(400).json({ error: 'Texte ou langue manquant' })
    return
  }
  await translateText(text, source, target)
    .then((translation) => { res.json({ translation }) })
    .catch(fail(res, 'Traduction', 'La traduction a échoué'))
})

export default router
