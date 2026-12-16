// Traduction de texte : page Traduction et secours de la traduction en direct quand le
// traducteur intégré de Chrome est absent.

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const MODEL = process.env.OPENROUTER_TRANSLATE_MODEL || 'openrouter/free'

export const LIVE_LANGUAGES: Record<string, string> = {
  fr: 'français', en: 'anglais', es: 'espagnol', it: 'italien', de: 'allemand',
  pt: 'portugais', nl: 'néerlandais', ar: 'arabe', zh: 'chinois', ja: 'japonais',
}

export async function translateText(text: string, source: string, target: string): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY manquante')
  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      messages: [
        { role: 'system', content: `Traduis du ${LIVE_LANGUAGES[source]} vers le ${LIVE_LANGUAGES[target]}. Réponds uniquement par la traduction, sans guillemets ni commentaire.` },
        { role: 'user', content: text },
      ],
    }),
  })
  if (!response.ok) throw new Error(`OpenRouter ${response.status}`)
  const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  return (data.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
}
