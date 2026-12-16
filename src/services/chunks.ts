// Découpage d'une sauvegarde en passages pour la recherche par le sens. Une heure de réunion
// en un seul vecteur noierait un sujet abordé 5 minutes : on indexe des passages d'environ
// 1 à 2 minutes de parole, plus le résumé.
import { createHash } from 'node:crypto'
import type { TalkSummary } from './lyloTalkSummary.js'

export interface ChunkSource {
  name: string
  summary: TalkSummary | null
  text: string
  translation: string | null
}

const MAX_CHARS = 1200
const TIME_RE = /^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/

/** Lignes non vides, sans horodatage (les noms des intervenants sont gardés). */
const linesOf = (text: string) => text.split('\n').map((l) => l.trim().replace(TIME_RE, '')).filter(Boolean)

/** Regroupe les lignes en passages d'au plus MAX_CHARS, la dernière ligne répétée au début du suivant. */
export function splitPassages(text: string, max = MAX_CHARS): string[] {
  const out: string[] = []
  let current: string[] = []
  let size = 0
  for (const raw of linesOf(text)) {
    const line = raw.length > max ? raw.slice(0, max) : raw
    if (size + line.length > max && current.length) {
      out.push(current.join('\n'))
      const last = current[current.length - 1]
      current = last.length < max / 3 ? [last] : []
      size = current.reduce((n, l) => n + l.length + 1, 0)
    }
    current.push(line)
    size += line.length + 1
  }
  if (current.length) out.push(current.join('\n'))
  return out
}

export function summaryText(s: TalkSummary | null): string {
  if (!s) return ''
  return [s.resume, ...s.decisions.map((d) => `Décision : ${d}`), ...s.actions.map((a) => `Action : ${a.tache}${a.qui ? ` (${a.qui})` : ''}`)]
    .filter(Boolean)
    .join('\n')
}

/** Passages à vectoriser : résumé d'abord, puis la transcription, puis la traduction. */
export function chunkSaved(src: ChunkSource): string[] {
  const summary = summaryText(src.summary)
  return [...(summary ? [summary] : []), ...splitPassages(src.text), ...(src.translation ? splitPassages(src.translation) : [])]
}

/** Texte envoyé au modèle : le titre donne le contexte du passage. */
export const embeddingInput = (name: string, chunk: string) => `${name}\n${chunk}`

export const contentHash = (model: string, src: ChunkSource) =>
  createHash('sha256').update(JSON.stringify([model, src.name, summaryText(src.summary), src.text, src.translation ?? ''])).digest('hex')
