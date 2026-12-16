import { createHmac, timingSafeEqual } from 'crypto'

// Vérification du jeton de session signé délivré par sdp-dashboard (/auth/login), avec la
// même AUTH_TOKEN_SECRET (variable partagée Railway). Copie de
// sdp-dashboard/server/utils/authToken.ts (vérification seule) : garder les deux identiques.
export interface AuthTokenPayload {
  sub: number
  email: string
  iat: number
  exp: number
}

const sign = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('base64url')

function getSecret(): string | null {
  return process.env.AUTH_TOKEN_SECRET || null
}

export function isAuthTokenConfigured(): boolean {
  return getSecret() !== null
}

export function verifyAuthToken(token: string, now = Date.now()): AuthTokenPayload | null {
  const secret = getSecret()
  if (!secret) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, signature] = parts
  const expected = Buffer.from(sign(`${header}.${payload}`, secret))
  const provided = Buffer.from(signature)
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null
  try {
    if (JSON.parse(Buffer.from(header, 'base64url').toString()).alg !== 'HS256') return null
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as AuthTokenPayload
    if (typeof data.email !== 'string' || typeof data.exp !== 'number') return null
    if (data.exp <= Math.floor(now / 1000)) return null
    return data
  } catch {
    return null
  }
}
