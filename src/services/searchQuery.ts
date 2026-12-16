// Recherche en langage naturel : « une conversation avec Kilian qui parle de pharmacie »
// devient des filtres { sujet, personnes, période }. Le sujet est cherché par le sens
// (vecteurs), les personnes et la période par des filtres exacts.

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const MODEL = process.env.OPENROUTER_SEARCH_MODEL || process.env.OPENROUTER_SUMMARY_MODEL || 'openrouter/free'
const TIMEOUT_MS = 8_000

export interface SearchFilters {
  topic: string | null
  people: string[]
  from: string | null
  to: string | null
}

export const EMPTY_FILTERS: SearchFilters = { topic: null, people: [], from: null, to: null }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const date = (v: unknown) => (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null)

/** Nettoie des filtres venant du modèle ou du client (étiquettes modifiées). */
export function normalizeFilters(raw: any): SearchFilters {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_FILTERS }
  const topic = str(raw.topic ?? raw.sujet, 200) || null
  const list = Array.isArray(raw.people ?? raw.personnes) ? (raw.people ?? raw.personnes) : []
  const people = [...new Set<string>(list.map((p: unknown) => str(p, 60).replace(/[%_\\]/g, '')).filter(Boolean))].slice(0, 5)
  let from = date(raw.from ?? raw.depuis)
  let to = date(raw.to ?? raw.jusqua)
  if (from && to && from > to) [from, to] = [to, from]
  return { topic, people, from, to }
}

export const hasFilters = (f: SearchFilters) => !!(f.topic || f.people.length || f.from || f.to)

// Formules qui décrivent la recherche elle-même, pas le sujet.
const FILLER_RE = /\b(?:plut[ôo]t|je\s+(?:cherche|veux|voudrais)|trouve(?:-moi)?|montre(?:-moi)?|retrouve|(?:(?:une?|les?|des|la|l')\s*)?(?:conversations?|r[ée]unions?|[ée]changes?|appels?|discussions?|transcriptions?|traductions?|enregistrements?)|o[uù]\s+(?:on|il|elle|ils|j'ai)\s+(?:parle|a\s+parl[ée]|parlait)|qui\s+(?:parle(?:nt)?|traite(?:nt)?|porte(?:nt)?)|(?:parle|parlant|traitant|portant)|à\s+propos|au\s+sujet|concernant|sur\s+(?:le|la|les))\b/giu
const PERSON_RE = /\bavec\s+([A-ZÀ-Ý][\p{L}'-]+(?:\s+[A-ZÀ-Ý][\p{L}'-]+)?)/gu

/** Repli sans IA : « avec Prénom » → personne, le reste (sans formules) → sujet. */
export function localParse(q: string, previous: SearchFilters = EMPTY_FILTERS): SearchFilters {
  const people = [...q.matchAll(PERSON_RE)].map((m) => m[1])
  const topic = q
    .replace(PERSON_RE, ' ')
    .replace(FILLER_RE, ' ')
    .replace(/^(?:\s*(?:de|du|des|sur|et|la|le|les)\b|\s*[dl]')+/i, ' ')
    .replace(/\s+(?:de|du|des|d'|sur|et|avec)\s*$/i, ' ')
    .replace(/[?!.,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return normalizeFilters({
    topic: topic.length >= 2 ? topic : previous.topic,
    people: [...previous.people, ...people],
    from: previous.from,
    to: previous.to,
  })
}

const PROMPT = [
  'Tu convertis une recherche dans des conversations enregistrées (réunions, appels) en filtres.',
  'Réponds UNIQUEMENT avec un objet JSON, sans texte autour ni bloc de code :',
  '{ "sujet": string | null, "personnes": string[], "depuis": "AAAA-MM-JJ" | null, "jusqua": "AAAA-MM-JJ" | null }',
  "- sujet : ce dont parle la conversation, en quelques mots-clés en français (sans « conversation », « réunion », « qui parle de »). null si aucun sujet.",
  '- personnes : prénoms ou noms des personnes présentes ou citées (« avec Kilian » → ["Kilian"]), tels qu\'écrits.',
  '- depuis / jusqua : seulement si une période est indiquée (« la semaine dernière », « en novembre »), calculée à partir de la date du jour.',
  'Si des filtres précédents sont fournis, la nouvelle demande les AFFINE : garde-les, ajoute ce qui est nouveau, et ne retire ou remplace que ce que la demande contredit explicitement.',
].join('\n')

const PERIOD_RE = /\b(?:hier|avant-hier|aujourd'hui|semaine|mois|ann[ée]e|derni[eè]re?|pass[ée]e?|depuis|avant|apr[eè]s|entre|janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\d{1,2}\/\d{1,2})\b/iu

/**
 * L'analyse locale suffit dans la plupart des cas et répond tout de suite ; le modèle (gratuit,
 * 3 à 10 s) n'est appelé que si elle risque de se tromper : une période à calculer, ou un nom
 * propre resté dans le sujet (« où Kilian parlait de… »), ou une demande longue.
 */
export function needsModel(q: string, local: SearchFilters): boolean {
  if (PERIOD_RE.test(q)) return true
  const topic = local.topic ?? ''
  return /(?:^|\s)[A-ZÀ-Ý][\p{L}'-]+/u.test(topic) || topic.split(' ').length > 5
}

/** Transforme la recherche (et les filtres déjà posés, pour affiner) en filtres. */
export async function parseSearch(
  q: string,
  previous: SearchFilters = EMPTY_FILTERS,
  { useModel = true, today = new Date() }: { useModel?: boolean; today?: Date } = {},
): Promise<SearchFilters> {
  const local = localParse(q, previous)
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey || !useModel || !needsModel(q, local)) return local
  const day = today.toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' })
  const iso = today.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
  const context = hasFilters(previous)
    ? `Filtres précédents : ${JSON.stringify({ sujet: previous.topic, personnes: previous.people, depuis: previous.from, jusqua: previous.to })}\n`
    : ''
  try {
    const response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'SDP' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: `Aujourd'hui : ${day} ${iso}\n${context}Recherche : ${q}\n\nRéponds uniquement avec le JSON.` },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`OpenRouter ${response.status}`)
    const json = (await response.json()) as { choices?: { message?: { content?: string } }[] }
    const content = json.choices?.[0]?.message?.content ?? ''
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) throw new Error('réponse sans JSON')
    const filters = normalizeFilters(JSON.parse(match[0]))
    return hasFilters(filters) ? filters : local
  } catch (err) {
    console.warn('Recherche : analyse IA indisponible, repli local :', err instanceof Error ? err.message : err)
    return local
  }
}
