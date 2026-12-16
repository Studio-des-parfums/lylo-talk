import mysql from 'mysql2/promise'

export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'lylo_talk',
  // Sans TLS, MySQL 8 envoie sa clé publique pour le mot de passe : à n'autoriser que sur un
  // réseau sûr (Docker local, réseau privé Railway) — DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true.
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
})

export default pool
