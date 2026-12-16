import { Request, Response, NextFunction } from 'express'
import { findActiveUserByEmail, hasLyloTalkAccess, type SdpUser } from '../services/sdpUsers.js'
import { getRequestEmail } from '../utils/requestIdentity.js'

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sdpUser?: SdpUser
    }
  }
}

// Jeton signé par sdp-dashboard (ou header x-user-email pendant la transition), utilisateur
// actif vérifié par l'API interne de sdp-dashboard.
export async function requireUser(req: Request, res: Response, next: NextFunction) {
  try {
    const email = getRequestEmail(req)
    const user = email ? await findActiveUserByEmail(email) : null
    if (!user) {
      res.status(401).json({ error: 'Authentification requise' })
      return
    }
    req.sdpUser = user
    next()
  } catch (err) {
    console.error('Vérification de l\'identité :', err instanceof Error ? err.message : err)
    res.status(503).json({ error: "Vérification de l'identité impossible, réessaie dans un instant" })
  }
}

/** Accès au projet Lylo-Talk dans le portail SDP (après requireUser). */
export async function requireLyloTalkAccess(req: Request, res: Response, next: NextFunction) {
  try {
    if (!(await hasLyloTalkAccess(req.sdpUser!.id))) {
      res.status(403).json({ error: "Tu n'as pas accès à Lylo-Talk" })
      return
    }
    next()
  } catch (err) {
    console.error('Vérification de l\'accès :', err instanceof Error ? err.message : err)
    res.status(503).json({ error: "Vérification de l'accès impossible, réessaie dans un instant" })
  }
}
