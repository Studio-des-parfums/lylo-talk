import { afterEach, describe, expect, it, vi } from 'vitest'

const fish = vi.hoisted(() => ({ transcribeWithFish: vi.fn() }))
vi.mock('../src/services/fishTranscription.js', () => fish)

import { parseDeepgramResponse } from '../src/services/deepgramTranscription.js'
import { transcribe } from '../src/services/transcription.js'

const w = (word: string, start: number, speaker: number) => ({ word, punctuated_word: word, start, speaker })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Deepgram', () => {
  it('coupe une prise de parole quand le locuteur change', () => {
    const data = { results: { utterances: [{ words: [w('Bonjour', 0, 0), w('Marie.', 0.5, 0), w('Salut.', 1, 1)] }] } }
    expect(parseDeepgramResponse(data)).toEqual([
      { speaker: 0, start: 0, text: 'Bonjour Marie.' },
      { speaker: 1, start: 1, text: 'Salut.' },
    ])
  })

  it('repasse sur Fish si Deepgram échoue', async () => {
    vi.stubEnv('DEEPGRAM_API_KEY', 'test')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('crédit épuisé', { status: 402 })))
    fish.transcribeWithFish.mockResolvedValue([{ speaker: 0, start: 0, text: 'secours' }])
    expect(await transcribe(Buffer.from('wav'), 'fr')).toEqual([{ speaker: 0, start: 0, text: 'secours' }])
  })

  it('n’appelle pas Deepgram si Fish est forcé', async () => {
    vi.stubEnv('DEEPGRAM_API_KEY', 'test')
    vi.stubEnv('TRANSCRIBE_PROVIDER', 'fish')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    fish.transcribeWithFish.mockResolvedValue([])
    await transcribe(Buffer.from('wav'), 'fr')
    expect(fetch).not.toHaveBeenCalled()
  })
})
