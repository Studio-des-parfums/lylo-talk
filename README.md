# lylo-talk-back

Backend de **Lylo-Talk** (enregistrement, transcription, traduction en direct et sauvegardes), appelé par le front `sdp-dashboard` via `VITE_LYLO_TALK_API_URL`.

- Express + TypeScript, base PostgreSQL dédiée (`DATABASE_URL`), migrations SQL (`migrations/`) appliquées au démarrage.
- Transcription : Deepgram Nova-3 si `DEEPGRAM_API_KEY` est renseignée (intervenants séparés), sinon Fish gratuit via OpenRouter ; Fish prend aussi le relais si Deepgram échoue. `TRANSCRIBE_PROVIDER=fish` pour forcer Fish.
- Recherche plein texte en français, insensible aux accents : `GET /lylo-talk/saved?q=…` (titre, résumé, transcription, traduction).
- Recherche en langage naturel : `POST /lylo-talk/saved/search` `{ q, filters? }` → `{ filters, results }`. La demande (« une conversation avec Kilian qui parle de pharmacie ») devient des filtres : sujet cherché par le sens (pgvector, passages de ~1–2 min vectorisés via OpenRouter), personnes et période filtrées exactement. `filters` permet d'affiner ou de retirer un filtre. Index recalculé à chaque sauvegarde, rattrapé au démarrage et toutes les 15 min.
- Identité : jeton de session SDP (`AUTH_TOKEN_SECRET` partagé) ou header `x-user-email` pendant la transition ; utilisateur actif et accès au projet `lylo-talk` vérifiés par l'API interne de sdp-dashboard (`DASHBOARD_API_URL`, `INTERNAL_API_KEY`).
- IA via OpenRouter (`OPENROUTER_API_KEY`) : transcription et voix Fish Audio, résumé, traduction.

## Routes (`/api`, toutes authentifiées)

| Route | Rôle |
|---|---|
| `GET/POST/PATCH/DELETE /lylo-talk/folders` | Dossiers de l'utilisateur |
| `GET/POST/PATCH/DELETE /lylo-talk/saved` | Sauvegardes (texte, traduction, résumé) ; `?q=` pour chercher |
| `POST /lylo-talk/summary` | Résumé IA (résumé, décisions, actions) |
| `POST /lylo-talk/speak` | Voix naturelle (MP3) |
| `POST /lylo-talk/transcribe` | Transcription d'un morceau WAV (Fish Audio) |
| `POST /lylo-talk/translate` | Traduction de texte |

## Local (Docker)

```sh
cp .env.example .env.local   # renseigner INTERNAL_API_KEY, AUTH_TOKEN_SECRET, OPENROUTER_API_KEY
docker compose -f docker-compose.local.yml up -d
```

Backend sur http://localhost:3004, Postgres sur 5434 (dev/dev, base `lylo_talk`). Le back SDP local (port 3001) doit tourner pour vérifier l'identité.

Tests : `docker exec lylo-talk-back npm test`.

## Production (Railway)

Service `lylo-talk-back` (projet `sdp-dashboard`), base `BDD LYLO-TALK` (Postgres 18).
Build `npm run build`, démarrage `npm start`, healthcheck `/health`. Variables : voir `.env.example`
(`DATABASE_URL=${{BDD LYLO-TALK.DATABASE_URL}}`, clés en référence à `SDP DASHBOARD BACK`).

### Reprise des anciennes données (tables `lylo_talk_*` du MySQL de SDP)

Une seule fois, base cible vide (le script refuse sinon), mêmes `user_id` :

```sh
MYSQL_URL='mysql://…/railway' DATABASE_URL='postgresql://…' npm run import:mysql
```
