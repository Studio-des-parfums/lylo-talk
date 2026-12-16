import { describe, it, expect } from 'vitest'
import { looksEnglish, normalizeSummary, parseSummaryReply } from '../src/services/lyloTalkSummary.js'
import { parseFishResponse } from '../src/services/fishTranscription.js'

describe('normalizeSummary', () => {
  it('garde un résumé valide et met null pour qui/échéance absents', () => {
    expect(normalizeSummary({
      resume: '  Point marque Amazon ',
      decisions: ['Refaire la demande', '', 3],
      actions: [{ tache: 'Relancer Amazon', qui: 'Alex', echeance: 'vendredi' }, { tache: 'Photos' }],
    })).toEqual({
      resume: 'Point marque Amazon',
      decisions: ['Refaire la demande'],
      actions: [
        { tache: 'Relancer Amazon', qui: 'Alex', echeance: 'vendredi' },
        { tache: 'Photos', qui: null, echeance: null },
      ],
    })
  })
  it('ignore les actions sans tâche', () => {
    expect(normalizeSummary({ resume: 'x', actions: [{ qui: 'Alex' }, null, { tache: '  ' }] })?.actions).toEqual([])
  })
  it('renvoie null pour un résumé vide ou invalide', () => {
    expect(normalizeSummary(null)).toBeNull()
    expect(normalizeSummary('texte')).toBeNull()
    expect(normalizeSummary({ resume: '', decisions: [], actions: [] })).toBeNull()
  })
  it('borne les tailles (un modèle bavard ne remplit pas la base)', () => {
    const s = normalizeSummary({ resume: 'a'.repeat(10_000), decisions: Array(80).fill('d') })!
    expect(s.resume).toHaveLength(5000)
    expect(s.decisions).toHaveLength(50)
  })
})

describe('parseSummaryReply', () => {
  it('extrait le JSON entouré de texte et de balises de réflexion', () => {
    const reply = '<think>je réfléchis {pas ça}</think>Voici :\n```json\n{"resume":"OK","decisions":[],"actions":[]}\n```'
    expect(parseSummaryReply(reply)).toEqual({ resume: 'OK', decisions: [], actions: [] })
  })
  it('échoue sans JSON', () => {
    expect(() => parseSummaryReply('Désolé, je ne peux pas.')).toThrow('sans JSON')
  })
  it('échoue sur un résumé vide', () => {
    expect(() => parseSummaryReply('{"resume":""}')).toThrow('Résumé vide')
  })
})

describe('parseFishResponse', () => {
  const words = (list: [string, number][]) => list.map(([word, start]) => ({ word, start }))

  it('découpe par locuteur avec l\'heure de début de chaque prise de parole', () => {
    expect(parseFishResponse({
      text: '<|speaker:0|>Bonjour à tous.<|speaker:1|>Salut, ça va ?',
      words: words([['Bonjour', 0], ['à', 0.4], ['tous.', 0.6], ['Salut,', 4], ['ça', 4.5], ['va', 4.7], ['?', 4.9]]),
    })).toEqual([
      { speaker: 0, start: 0, text: 'Bonjour à tous.' },
      { speaker: 1, start: 4, text: 'Salut, ça va ?' },
    ])
  })
  it('accepte un texte sans balise de locuteur', () => {
    expect(parseFishResponse({ text: 'Juste une phrase.', words: words([['Juste', 1.2]]) })).toEqual([
      { speaker: 0, start: 1.2, text: 'Juste une phrase.' },
    ])
  })
  it('retire les annotations de bruit et de locuteur', () => {
    expect(parseFishResponse({ text: '[faint background talking noise] Et... [clack] pour Amazon.' })).toEqual([
      { speaker: 0, start: 0, text: 'Et... pour Amazon.' },
    ])
  })
  it('supprime une prise de parole qui n\'était qu\'une annotation', () => {
    expect(parseFishResponse({ text: '<|speaker:0|>[noise]<|speaker:1|>Pardon ?' }).map((s) => s.text)).toEqual(['Pardon ?'])
  })
  it('renvoie une liste vide sans texte', () => {
    expect(parseFishResponse({})).toEqual([])
  })
})

describe('looksEnglish', () => {
  it('détecte un résumé rédigé en anglais', () => {
    expect(looksEnglish("Dwain discusses the other person's mood, noting they were angry earlier but are now in a good mood after speaking with colleagues.")).toBe(true)
  })
  it('accepte un résumé en français', () => {
    expect(looksEnglish("Dwain parle de l'humeur de son interlocuteur, qui était en colère mais est maintenant de bonne humeur après avoir parlé avec ses collègues.")).toBe(false)
  })
  it('ignore les textes trop courts', () => {
    expect(looksEnglish('Meeting OK')).toBe(false)
  })
})
