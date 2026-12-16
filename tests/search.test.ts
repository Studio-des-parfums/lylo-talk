import { describe, expect, it } from 'vitest'
import { chunkSaved, contentHash, splitPassages } from '../src/services/chunks.js'
import { localParse, needsModel, normalizeFilters } from '../src/services/searchQuery.js'
import { filterSql } from '../src/services/semanticSearch.js'

describe('découpage en passages', () => {
  it('retire les horodatages, garde les intervenants et respecte la taille', () => {
    const text = Array.from({ length: 40 }, (_, i) => `[00:${String(i).padStart(2, '0')}] Kilian : phrase numéro ${i} sur la pharmacie du centre`).join('\n')
    const passages = splitPassages(text, 300)
    expect(passages.length).toBeGreaterThan(3)
    expect(passages.every((p) => p.length <= 300)).toBe(true)
    expect(passages[0]).toMatch(/^Kilian : phrase numéro 0/)
    expect(passages.join('\n')).not.toMatch(/\[00:/)
  })

  it('répète la dernière ligne au début du passage suivant', () => {
    const long = (c: string) => c.repeat(30)
    const passages = splitPassages(`[00:01] A : ${long('x')}\n[00:02] B : oui\n[00:03] A : ${long('y')}`, 50)
    expect(passages).toEqual([`A : ${long('x')}\nB : oui`, `B : oui\nA : ${long('y')}`])
  })

  it('met le résumé en premier passage, puis la traduction après la transcription', () => {
    const chunks = chunkSaved({ name: 'Réunion', summary: { resume: 'On parle pharmacie.', decisions: [], actions: [{ tache: 'Envoyer les prix', qui: 'Kilian', echeance: null }] }, text: '[00:01] A : bonjour', translation: '[00:01] A : hello' })
    expect(chunks).toEqual(['On parle pharmacie.\nAction : Envoyer les prix (Kilian)', 'A : bonjour', 'A : hello'])
  })

  it('change d’empreinte seulement si le contenu change', () => {
    const src = { name: 'R', summary: null, text: 'a', translation: null }
    expect(contentHash('m', src)).toBe(contentHash('m', { ...src }))
    expect(contentHash('m', src)).not.toBe(contentHash('m', { ...src, text: 'b' }))
    expect(contentHash('m', src)).not.toBe(contentHash('autre', src))
  })
})

describe('filtres de recherche', () => {
  it('normalise ce que renvoie le modèle', () => {
    expect(normalizeFilters({ sujet: ' pharmacie ', personnes: ['Kilian', 'Kilian', ''], depuis: '2026-12-31', jusqua: '2026-12-01' })).toEqual({
      topic: 'pharmacie', people: ['Kilian'], from: '2026-12-01', to: '2026-12-31',
    })
    expect(normalizeFilters({ depuis: 'hier', personnes: ['50%_'] })).toEqual({ topic: null, people: ['50'], from: null, to: null })
  })

  it('repli local : sujet et personne sans les formules de recherche', () => {
    expect(localParse('Une conversation qui parle de pharmacie')).toEqual({ topic: 'pharmacie', people: [], from: null, to: null })
    expect(localParse('conversation où on parle de la pharmacie')).toEqual({ topic: 'pharmacie', people: [], from: null, to: null })
    expect(localParse('une conversation avec Kilian qui parle de pharmacie')).toEqual({ topic: 'pharmacie', people: ['Kilian'], from: null, to: null })
  })

  it('repli local : affine les filtres précédents', () => {
    expect(localParse('avec Kilian', { topic: 'pharmacie', people: [], from: '2026-12-01', to: null })).toEqual({
      topic: 'pharmacie', people: ['Kilian'], from: '2026-12-01', to: null,
    })
  })

  it('filtre toujours sur l’utilisateur, les personnes en paramètres', () => {
    const params: unknown[] = []
    const sql = filterSql(7, { topic: null, people: ['Kilian'], from: '2026-12-01', to: null }, params)
    expect(sql).toMatch(/^s\.user_id = \$1 AND .*LIKE unaccent\(\$2\) AND s\.recorded_at >= \$3::date$/)
    expect(params).toEqual([7, '%kilian%', '2026-12-01'])
  })

  it('n’appelle le modèle que si l’analyse locale risque de se tromper', () => {
    const ask = (q: string) => needsModel(q, localParse(q))
    expect(ask('Une conversation qui parle de pharmacie')).toBe(false)
    expect(ask('une conversation avec Kilian qui parle de pharmacie')).toBe(false)
    expect(ask('pharmacie la semaine dernière')).toBe(true)
    expect(ask('la conversation où Kilian parlait de pharmacie')).toBe(true)
  })
})
