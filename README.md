# lylo-talk-back

Backend de **Lylo-Talk** (enregistrement, transcription, traduction en direct et sauvegardes), appelé par le front `sdp-dashboard` via `VITE_LYLO_TALK_API_URL`.

- Express + TypeScript, base MySQL dédiée (`lylo_talk`), migrations SQL (`migrations/`) appliquées au démarrage.
- Identité : jeton de session SDP (`AUTH_TOKEN_SECRET` partagé) ou header `x-user-email` pendant la transition ; utilisateur actif et accès au projet `lylo-talk` vérifiés par l'API interne de sdp-dashboard (`DASHBOARD_API_URL`, `INTERNAL_API_KEY`).
- IA via OpenRouter (`OPENROUTER_API_KEY`) : transcription et voix Fish Audio, résumé, traduction.

## Routes (`/api`, toutes authentifiées)

| Route | Rôle |
|---|---|
| `GET/POST/PATCH/DELETE /lylo-talk/folders` | Dossiers de l'utilisateur |
| `GET/POST/PATCH/DELETE /lylo-talk/saved` | Sauvegardes (texte, traduction, résumé) |
| `POST /lylo-talk/summary` | Résumé IA (résumé, décisions, actions) |
| `POST /lylo-talk/speak` | Voix naturelle (MP3) |
| `POST /lylo-talk/transcribe` | Transcription d'un morceau WAV (Fish Audio) |
| `POST /lylo-talk/translate` | Traduction de texte |

## Local (Docker)

```sh
cp .env.example .env.local   # renseigner INTERNAL_API_KEY, AUTH_TOKEN_SECRET, OPENROUTER_API_KEY
docker compose -f docker-compose.local.yml up -d
```

Backend sur http://localhost:3004, MySQL sur 3312. Le back SDP local (port 3001) doit tourner pour vérifier l'identité.

Tests : `docker exec lylo-talk-back npm test`.

## Production (Railway)

Build `npm run build`, démarrage `npm start`. Variables : voir `.env.example`.
