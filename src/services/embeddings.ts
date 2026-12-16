// Vecteurs de sens (embeddings) via OpenRouter. Voyage 4 : comparé à 5 autres modèles sur une
// vraie transcription, c'est celui qui sépare le mieux un sujet abordé d'un sujet absent
// (« santé » 0,38 contre « cuisine » 0,19 ; text-embedding-3-small : 0,22 contre 0,22).

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/embeddings'
export const EMBEDDING_MODEL = process.env.OPENROUTER_EMBEDDING_MODEL || 'mongodb/voyage-4'
/** Doit correspondre à la colonne vector(1024) de lylo_talk_chunks. */
export const EMBEDDING_DIM = 1024
const BATCH = 100

export const embeddingsEnabled = () => !!process.env.OPENROUTER_API_KEY

export async function embed(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY manquante')
  const out: number[][] = []
  for (let i = 0; i < texts.length; i += BATCH) {
    const response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts.slice(i, i + BATCH) }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`OpenRouter embeddings ${response.status} : ${detail.slice(0, 200)}`)
    }
    const json = (await response.json()) as { data?: { index: number; embedding: number[] }[] }
    const data = [...(json.data ?? [])].sort((a, b) => a.index - b.index)
    if (data.length !== Math.min(BATCH, texts.length - i) || data.some((d) => d.embedding?.length !== EMBEDDING_DIM)) {
      throw new Error('OpenRouter embeddings : réponse inattendue')
    }
    out.push(...data.map((d) => d.embedding))
  }
  return out
}

/** Format texte attendu par pgvector : [0.1,0.2,…]. */
export const toVector = (values: number[]) => `[${values.join(',')}]`
