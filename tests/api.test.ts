import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'

// Identité et accès simulés (normalement fournis par l'API interne de sdp-dashboard).
const users = vi.hoisted(() => ({
  findActiveUserByEmail: vi.fn(),
  hasLyloTalkAccess: vi.fn(),
}))
vi.mock('../src/services/sdpUsers.js', () => users)
// Aucune requête Postgres réelle : query() renvoie directement les lignes.
const query = vi.hoisted(() => vi.fn())
vi.mock('../src/db.js', () => ({ default: { query }, query, pool: {} }))
const ai = vi.hoisted(() => ({ translateText: vi.fn() }))
vi.mock('../src/services/translation.js', async (orig) => ({ ...(await orig<object>()), translateText: ai.translateText }))

import { app } from '../src/app.js'

const ALICE = { id: 7, email: 'alice@example.com', first_name: 'Alice', last_name: 'A', role_name: 'employee' }
const asAlice = (r: request.Test) => r.set('x-user-email', ALICE.email)

beforeEach(() => {
  vi.clearAllMocks()
  users.findActiveUserByEmail.mockResolvedValue(ALICE)
  users.hasLyloTalkAccess.mockResolvedValue(true)
})

describe('accès', () => {
  it('répond à /health sans identité', async () => {
    await request(app).get('/health').expect(200, { status: 'ok' })
  })
  it('refuse sans identité', async () => {
    await request(app).get('/api/lylo-talk/folders').expect(401)
    expect(users.findActiveUserByEmail).not.toHaveBeenCalled()
  })
  it('refuse un utilisateur inconnu ou inactif', async () => {
    users.findActiveUserByEmail.mockResolvedValue(null)
    await asAlice(request(app).get('/api/lylo-talk/folders')).expect(401)
  })
  it('refuse un utilisateur sans accès au projet Lylo-Talk', async () => {
    users.hasLyloTalkAccess.mockResolvedValue(false)
    await asAlice(request(app).get('/api/lylo-talk/folders')).expect(403)
    expect(query).not.toHaveBeenCalled()
  })
  it('répond 503 si SDP est injoignable (pas 500 ni accès accordé)', async () => {
    users.findActiveUserByEmail.mockRejectedValue(new Error('timeout'))
    await asAlice(request(app).get('/api/lylo-talk/folders')).expect(503)
  })
})

describe('sauvegardes', () => {
  it('ne lit que les dossiers de l\'utilisateur', async () => {
    query.mockResolvedValue([{ id: 1, parentId: null, name: 'Clients' }])
    const res = await asAlice(request(app).get('/api/lylo-talk/folders')).expect(200)
    expect(res.body).toEqual([{ id: 1, parentId: null, name: 'Clients' }])
    expect(query.mock.calls[0][1]).toEqual([ALICE.id])
  })
  it('refuse une sauvegarde sans contenu', async () => {
    await asAlice(request(app).post('/api/lylo-talk/saved').send({ name: 'Réunion', text: '  ' })).expect(400)
    expect(query).not.toHaveBeenCalled()
  })
  it('refuse de ranger dans le dossier d\'un autre', async () => {
    query.mockResolvedValueOnce([]) // dossier 99 introuvable pour Alice
    await asAlice(request(app).post('/api/lylo-talk/saved').send({ name: 'Réunion', text: 'Bonjour', folderId: 99 })).expect(404)
  })
})

describe('recherche', () => {
  it('sans q : liste simple, sans recherche plein texte', async () => {
    query.mockResolvedValue([])
    await asAlice(request(app).get('/api/lylo-talk/saved')).expect(200)
    expect(query.mock.calls[0][0]).not.toContain('tsquery')
    expect(query.mock.calls[0][1]).toEqual([ALICE.id])
  })
  it('avec q : recherche limitée à l\'utilisateur, requête paramétrée', async () => {
    query.mockResolvedValue([{ id: 3, name: 'Réunion', excerpt: '… le ⟦prix⟧ du flacon …' }])
    const res = await asAlice(request(app).get('/api/lylo-talk/saved').query({ q: "prix'; DROP TABLE x" })).expect(200)
    expect(res.body[0].excerpt).toContain('⟦prix⟧')
    expect(query.mock.calls[0][0]).toContain('websearch_to_tsquery')
    expect(query.mock.calls[0][1]).toEqual([ALICE.id, "prix'; DROP TABLE x"])
  })
})

describe('traduction', () => {
  it('valide les langues', async () => {
    await asAlice(request(app).post('/api/lylo-talk/translate').send({ text: 'Bonjour', source: 'fr', target: 'xx' })).expect(400)
  })
  it('traduit', async () => {
    ai.translateText.mockResolvedValue('Hello')
    await asAlice(request(app).post('/api/lylo-talk/translate').send({ text: 'Bonjour', source: 'fr', target: 'en' })).expect(200, { translation: 'Hello' })
  })
  it('répond 502 quand le modèle échoue', async () => {
    ai.translateText.mockRejectedValue(new Error('OpenRouter 429'))
    await asAlice(request(app).post('/api/lylo-talk/translate').send({ text: 'Bonjour', source: 'fr', target: 'en' })).expect(502)
  })
})

describe('recherche en langage naturel', () => {
  it('sans IA disponible : analyse locale puis recherche limitée à l\'utilisateur', async () => {
    const key = process.env.OPENROUTER_API_KEY
    delete process.env.OPENROUTER_API_KEY
    query.mockResolvedValue([{ id: 3, name: 'Point pharmacie' }])
    const res = await asAlice(request(app).post('/api/lylo-talk/saved/search').send({ q: 'une conversation avec Kilian qui parle de pharmacie' })).expect(200)
    process.env.OPENROUTER_API_KEY = key
    expect(res.body.filters).toEqual({ topic: 'pharmacie', people: ['Kilian'], from: null, to: null })
    expect(res.body.results).toEqual([{ id: 3, name: 'Point pharmacie' }])
    expect(query.mock.calls[0][1][0]).toBe(ALICE.id)
  })

  it('étiquette retirée : filtres seuls, aucun filtre → aucun résultat ni requête', async () => {
    const res = await asAlice(request(app).post('/api/lylo-talk/saved/search').send({ filters: { topic: null, people: [] } })).expect(200)
    expect(res.body).toEqual({ filters: { topic: null, people: [], from: null, to: null }, results: [] })
    expect(query).not.toHaveBeenCalled()
  })
})
