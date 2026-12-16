// Transcription par Fish Audio (Transcribe 2 Pro, gratuit) via OpenRouter : un morceau d'audio
// (WAV) → segments horodatés. Le texte balise les intervenants (<|speaker:N|>) ; les mots
// horodatés donnent l'heure de début de chaque prise de parole.

const URL_TRANSCRIBE = 'https://openrouter.ai/api/v1/audio/transcriptions'
const MODEL = process.env.OPENROUTER_TRANSCRIBE_MODEL || 'fish-audio/transcribe-2-pro:free'

export interface FishSegment {
  speaker: number
  start: number
  text: string
}

export async function transcribeWithFish(wav: Buffer, language: string): Promise<FishSegment[]> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY manquante')
  const form = new FormData()
  form.append('model', MODEL)
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'morceau.wav')
  form.append('language', language)
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'word')
  const response = await fetch(URL_TRANSCRIBE, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
    body: form,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`OpenRouter ${response.status} : ${detail.slice(0, 200)}`)
  }
  return parseFishResponse((await response.json()) as FishResponse)
}

export interface FishResponse {
  text?: string
  words?: { word: string; start: number }[]
}

/** Réponse de Fish → prises de parole (locuteur, début, texte sans annotations de bruit). */
export function parseFishResponse(data: FishResponse): FishSegment[] {
  const words = data.words ?? []
  const parts = (data.text ?? '').split(/<\|speaker:(\d+)\|>/)
  // parts = [avant, n°, texte, n°, texte, …]
  const raw: { speaker: number; text: string }[] = []
  if (parts[0].trim()) raw.push({ speaker: 0, text: parts[0].trim() })
  for (let i = 1; i < parts.length; i += 2) {
    const text = (parts[i + 1] ?? '').trim()
    if (text) raw.push({ speaker: Number(parts[i]), text })
  }
  // Chaque prise de parole consomme autant de mots horodatés qu'elle en contient.
  let w = 0
  return raw
    .map((r) => {
      const start = words[w]?.start ?? words[words.length - 1]?.start ?? 0
      w += r.text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length
      // Fish annote les bruits et les locuteurs ([noise], [deuxième homme]…) : on les retire.
      const text = r.text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
      return { speaker: r.speaker, start, text }
    })
    .filter((r) => /[\p{L}\p{N}]/u.test(r.text))
}
