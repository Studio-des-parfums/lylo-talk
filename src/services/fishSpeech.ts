// Lecture à voix haute : synthèse Fish Audio S3 Pro (gratuite) via OpenRouter, en MP3.
// Voix fixes de la bibliothèque Fish Audio (sans elles, le modèle change de voix à chaque
// phrase) : « Voix Narrative Française » et « Clémence ». FISH_VOICE_MALE / _FEMALE les remplacent.

const URL_SPEECH = 'https://openrouter.ai/api/v1/audio/speech'
const MODEL = process.env.OPENROUTER_SPEECH_MODEL || 'fish-audio/s3-pro:free'

export async function synthesizeSpeech(text: string, gender: 'female' | 'male'): Promise<Buffer> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY manquante')
  const voice = gender === 'male'
    ? process.env.FISH_VOICE_MALE || '588134063cd047ffafc43114f3f26746'
    : process.env.FISH_VOICE_FEMALE || 'a288bdc744da4ad194921adad6863175'
  const response = await fetch(URL_SPEECH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
    body: JSON.stringify({ model: MODEL, input: text, response_format: 'mp3', voice }),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`OpenRouter ${response.status} : ${detail.slice(0, 200)}`)
  }
  return Buffer.from(await response.arrayBuffer())
}
