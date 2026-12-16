import { Request } from 'express'
import { verifyAuthToken } from './authToken.js'

// Ancienne identification par le header x-user-email, gardée pendant la transition
// vers le jeton signé. AUTH_ALLOW_LEGACY_EMAIL_HEADER=false la coupe : c'est ce qui
// ferme réellement la faille.
function legacyHeaderAllowed(): boolean {
  return process.env.AUTH_ALLOW_LEGACY_EMAIL_HEADER !== 'false'
}

/** Email de l'utilisateur authentifié, ou undefined s'il n'est pas prouvé. */
export function getRequestEmail(req: Request): string | undefined {
  const authorization = req.headers.authorization
  if (authorization?.startsWith('Bearer ')) {
    // Un jeton présent mais invalide n'est jamais rattrapé par le header.
    return verifyAuthToken(authorization.slice('Bearer '.length).trim())?.email
  }
  if (!legacyHeaderAllowed()) return undefined
  const email = req.headers['x-user-email']
  return typeof email === 'string' && email ? email : undefined
}
