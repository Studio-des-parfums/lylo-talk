// Utilisateurs via l'API interne de sdp-dashboard, seul service connecté à la base globale
// (même mécanisme que polux-back).
export interface SdpUser {
  id: number
  email: string
  first_name: string
  last_name: string
  role_name: string
}

export const PROJECT_SLUG = 'lylo-talk'

// Appelé à chaque requête : ce cache court évite un aller-retour vers SDP à chaque fois.
// Conséquence : un compte désactivé ou un accès retiré peut rester accepté jusqu'à 30 s.
const CACHE_TTL_MS = 30_000
const userCache = new Map<string, { user: SdpUser | null; expiresAt: number }>()
const accessCache = new Map<number, { allowed: boolean; expiresAt: number }>()

async function dashboardGet(path: string): Promise<Response> {
  const baseUrl = process.env.DASHBOARD_API_URL
  const key = process.env.INTERNAL_API_KEY
  if (!baseUrl || !key) throw new Error('DASHBOARD_API_URL ou INTERNAL_API_KEY manquant')
  return fetch(`${baseUrl.replace(/\/+$/, '')}/api/internal${path}`, {
    headers: { 'x-service-key': key },
    signal: AbortSignal.timeout(5000),
  })
}

export async function findActiveUserByEmail(email: string): Promise<SdpUser | null> {
  const key = email.toLowerCase()
  const cached = userCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.user
  const res = await dashboardGet(`/users/by-email?email=${encodeURIComponent(email)}`)
  if (res.status !== 404 && !res.ok) throw new Error(`API dashboard : statut ${res.status}`)
  const user = res.status === 404 ? null : ((await res.json()) as SdpUser)
  userCache.set(key, { user, expiresAt: Date.now() + CACHE_TTL_MS })
  return user
}

/** L'utilisateur a-t-il accès au projet Lylo-Talk (même règle que le portail SDP) ? */
export async function hasLyloTalkAccess(userId: number): Promise<boolean> {
  const cached = accessCache.get(userId)
  if (cached && cached.expiresAt > Date.now()) return cached.allowed
  const res = await dashboardGet(`/users/${userId}/project-access?slug=${PROJECT_SLUG}`)
  if (!res.ok) throw new Error(`API dashboard : statut ${res.status}`)
  const allowed = ((await res.json()) as { has_access?: boolean }).has_access === true
  accessCache.set(userId, { allowed, expiresAt: Date.now() + CACHE_TTL_MS })
  return allowed
}
