// Lylo-Talk : résumé IA d'un échange (résumé, décisions, actions), via OpenRouter gratuit.
// Toujours en français.

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const MODEL = process.env.OPENROUTER_SUMMARY_MODEL || process.env.OPENROUTER_DESCRIBE_MODEL || 'openrouter/free'
const MAX_TRANSCRIPT_CHARS = 150_000

export interface TalkAction {
  tache: string
  qui: string | null
  echeance: string | null
}

export interface TalkSummary {
  resume: string
  decisions: string[]
  actions: TalkAction[]
}

const PROMPT = [
  "Tu reçois la transcription automatique d'un échange oral (réunion, appel, conversation), dans n'importe quelle langue ; elle peut contenir des erreurs de reconnaissance.",
  'Rédige TOUJOURS en français. Réponds UNIQUEMENT avec un objet JSON, sans texte autour ni bloc de code :',
  '{ "resume": string, "decisions": string[], "actions": [{ "tache": string, "qui": string | null, "echeance": string | null }] }',
  '- resume : 3 à 6 phrases factuelles qui couvrent tout l\'échange.',
  '- decisions : uniquement les décisions explicitement prises ; liste vide sinon.',
  '- actions : chaque chose à faire demandée ou promise. tache à l\'infinitif et courte ; qui = la personne nommée, sinon null ; echeance = l\'échéance telle que prononcée ("vendredi", "fin du mois"), sinon null.',
  "N'invente rien qui ne soit pas dans la transcription.",
].join('\n')

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** Normalise ce que renvoie le modèle (ou ce que le client renvoie à l'enregistrement). */
export function normalizeSummary(raw: any): TalkSummary | null {
  if (!raw || typeof raw !== 'object') return null
  const summary: TalkSummary = {
    resume: str(raw.resume).slice(0, 5000),
    decisions: Array.isArray(raw.decisions) ? raw.decisions.map(str).filter(Boolean).slice(0, 50) : [],
    actions: Array.isArray(raw.actions)
      ? raw.actions
          .filter((a: any) => a && str(a.tache))
          .slice(0, 100)
          .map((a: any) => ({ tache: str(a.tache).slice(0, 500), qui: str(a.qui) || null, echeance: str(a.echeance) || null }))
      : [],
  }
  return summary.resume || summary.decisions.length || summary.actions.length ? summary : null
}

const FR_REMINDER = 'Rappel : rédige le JSON (resume, decisions, actions) en FRANÇAIS, même si la transcription est dans une autre langue.'

/** Vrai si le texte semble rédigé en anglais plutôt qu'en français (mots outils les plus courants). */
export function looksEnglish(text: string): boolean {
  const words = text.toLowerCase().match(/[a-zàâçéèêëîïôûùüÿœ']+/g) ?? []
  const count = (set: Set<string>) => words.filter((w) => set.has(w)).length
  const en = count(new Set(['the', 'and', 'is', 'are', 'was', 'were', 'with', 'that', 'they', 'he', 'she', 'of', 'to', 'about', 'after', 'but', 'now', 'without', 'any']))
  const fr = count(new Set(['le', 'la', 'les', 'et', 'est', 'sont', 'avec', 'que', 'qui', 'il', 'elle', 'des', 'du', 'une', 'un', 'sur', 'pour', 'mais', 'sans', 'aucune']))
  return en >= 3 && en > fr
}

const summaryText = (s: TalkSummary) => [s.resume, ...s.decisions, ...s.actions.map((a) => a.tache)].join(' ')

async function askModel(transcript: string, strict: boolean): Promise<TalkSummary> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY manquante')
  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      messages: [
        { role: 'system', content: PROMPT },
        // Certains modèles gratuits ignorent le message système : on répète la langue côté utilisateur.
        { role: 'user', content: `${transcript.slice(0, MAX_TRANSCRIPT_CHARS)}\n\n---\n${FR_REMINDER}` },
        ...(strict ? [{ role: 'user', content: 'Ta réponse précédente était en anglais. Réponds UNIQUEMENT en français.' }] : []),
      ],
    }),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`OpenRouter ${response.status} : ${detail.slice(0, 200)}`)
  }
  const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  return parseSummaryReply(data.choices?.[0]?.message?.content ?? '')
}

export async function summarizeTalk(transcript: string): Promise<TalkSummary> {
  const first = await askModel(transcript, false)
  if (!looksEnglish(summaryText(first))) return first
  // openrouter/free route vers un modèle au hasard : on retente une fois, plus fermement.
  const second = await askModel(transcript, true)
  return looksEnglish(summaryText(second)) ? first : second
}

/** Extrait le résumé de la réponse du modèle (texte libre autour d'un objet JSON). */
export function parseSummaryReply(reply: string): TalkSummary {
  const content = reply.replace(/<think>[\s\S]*?<\/think>/g, '')
  // Les modèles gratuits n'acceptent pas tous response_format : on extrait l'objet JSON.
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Réponse du modèle sans JSON')
  const summary = normalizeSummary(JSON.parse(content.slice(start, end + 1)))
  if (!summary) throw new Error('Résumé vide')
  return summary
}
