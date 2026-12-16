// Choix du moteur : Deepgram si sa clé est présente, sinon Fish (gratuit). Si Deepgram échoue
// (crédit épuisé, langue non gérée, panne), Fish prend le relais.
// TRANSCRIBE_PROVIDER=fish force Fish sans retirer la clé.
import { transcribeWithDeepgram, type Segment } from './deepgramTranscription.js'
import { transcribeWithFish } from './fishTranscription.js'

export async function transcribe(wav: Buffer, language: string): Promise<Segment[]> {
  if (process.env.DEEPGRAM_API_KEY && process.env.TRANSCRIBE_PROVIDER !== 'fish') {
    try {
      return await transcribeWithDeepgram(wav, language)
    } catch (err) {
      console.warn('Deepgram indisponible, repli sur Fish :', err instanceof Error ? err.message : err)
    }
  }
  return transcribeWithFish(wav, language)
}
