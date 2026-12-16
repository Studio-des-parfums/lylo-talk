// Transcription par Deepgram Nova-3 (le modèle de Lylo), en direct chez Deepgram : un morceau
// d'audio (WAV) → prises de parole horodatées, intervenants séparés.

const URL_LISTEN = 'https://api.deepgram.com/v1/listen'
const MODEL = process.env.DEEPGRAM_MODEL || 'nova-3'

export interface Segment {
  speaker: number
  start: number
  text: string
}

interface Word {
  word: string
  punctuated_word?: string
  start: number
  speaker?: number
}

export interface DeepgramResponse {
  results?: { utterances?: { words?: Word[] }[] }
}

export async function transcribeWithDeepgram(wav: Buffer, language: string): Promise<Segment[]> {
  const apiKey = process.env.DEEPGRAM_API_KEY
  if (!apiKey) throw new Error('DEEPGRAM_API_KEY manquante')
  const params = new URLSearchParams({
    model: MODEL,
    language,
    smart_format: 'true',
    diarize: 'true',
    utterances: 'true',
    // Les réunions ne servent pas à entraîner les modèles de Deepgram.
    mip_opt_out: 'true',
  })
  const response = await fetch(`${URL_LISTEN}?${params}`, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'audio/wav' },
    body: new Uint8Array(wav),
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Deepgram ${response.status} : ${detail.slice(0, 200)}`)
  }
  return parseDeepgramResponse((await response.json()) as DeepgramResponse)
}

/** Prises de parole de Deepgram, recoupées quand le locuteur change au milieu. */
export function parseDeepgramResponse(data: DeepgramResponse): Segment[] {
  const out: Segment[] = []
  for (const utterance of data.results?.utterances ?? []) {
    let current: Segment | null = null
    for (const w of utterance.words ?? []) {
      const speaker = w.speaker ?? 0
      const word = w.punctuated_word ?? w.word
      if (current && current.speaker === speaker) current.text += ` ${word}`
      else out.push((current = { speaker, start: w.start, text: word }))
    }
  }
  return out
}
