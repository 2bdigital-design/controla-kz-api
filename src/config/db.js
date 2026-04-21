/**
 * db.js — Base de dados dual-mode
 *
 * - Se DATABASE_URL estiver definido → usa PostgreSQL (Neon.tech / produção)
 * - Caso contrário              → usa ficheiros JSON (desenvolvimento local)
 *
 * A API pública (db.all, db.find, db.insert, etc.) é idêntica nos dois modos.
 * Os routes não precisam saber qual motor está a ser usado.
 */

import 'dotenv/config'
import { randomUUID } from 'crypto'

export { randomUUID }

// ─────────────────────────────────────────────────────────────────────────────
// MODO JSON (local / demo sem base de dados)
// ─────────────────────────────────────────────────────────────────────────────
const makeJsonDB = async () => {
  const { readFileSync, writeFileSync, mkdirSync, existsSync } = await import('fs')
  const { join, dirname } = await import('path')
  const { fileURLToPath } = await import('url')

  const __dir = dirname(fileURLToPath(import.meta.url))
  const DATA  = join(__dir, '..', '..', 'data')
  if (!existsSync(DATA)) mkdirSync(DATA, { recursive: true })

  const fp    = (name) => join(DATA, `${name}.json`)
  const read  = (name) => { try { return JSON.parse(readFileSync(fp(name), 'utf8')) } catch { return [] } }
  const write = (name, data) => writeFileSync(fp(name), JSON.stringify(data, null, 2), 'utf8')

  return {
    all:    (col)          => read(col),
    find:   (col, pred)    => read(col).find(pred) || null,
    filter: (col, pred)    => read(col).filter(pred),
    count:  (col, pred)    => pred ? read(col).filter(pred).length : read(col).length,

    insert: (col, data) => {
      const rows = read(col)
      const row  = { id: randomUUID(), created_at: new Date().toISOString(), ...data }
      rows.push(row)
      write(col, rows)
      return row
    },

    update: (col, pred, patch) => {
      const rows = read(col), updated = []
      const next = rows.map(r => { if (pred(r)) { const u = { ...r, ...patch }; updated.push(u); return u } return r })
      write(col, next)
      return updated
    },

    upsert: (col, pred, data) => {
      const rows = read(col)
      const idx  = rows.findIndex(pred)
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...data, updated_at: new Date().toISOString() }
        write(col, rows)
        return rows[idx]
      }
      const row = { id: randomUUID(), created_at: new Date().toISOString(), ...data }
      rows.push(row)
      write(col, rows)
      return row
    },

    remove: (col, pred) => {
      const rows = read(col), removed = rows.filter(pred)
      write(col, rows.filter(r => !pred(r)))
      return removed
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MODO POSTGRESQL (produção — Neon.tech / AngoeWeb / qualquer Postgres)
// Estratégia: guarda cada colecção como um array JSONB numa tabela kv_store.
// Mantém a API idêntica ao modo JSON. Perfeito para demos e até ~10.000 users.
// ─────────────────────────────────────────────────────────────────────────────
const makePgDB = async () => {
  const pgModule = await import('pg')
  const { Pool } = pgModule.default || pgModule

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
  })

  pool.on('error', (err) => console.error('Pool error:', err.message))

  // Garante que a tabela existe
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kv_store (
      collection VARCHAR(60) PRIMARY KEY,
      data       JSONB        NOT NULL DEFAULT '[]'
    )
  `)

  const readPg = async (col) => {
    const r = await pool.query('SELECT data FROM kv_store WHERE collection=$1', [col])
    return r.rows.length ? r.rows[0].data : []
  }

  const writePg = async (col, data) => {
    await pool.query(
      `INSERT INTO kv_store (collection, data) VALUES ($1, $2)
       ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data`,
      [col, JSON.stringify(data)]
    )
  }

  return {
    all:    async (col)       => readPg(col),
    find:   async (col, pred) => (await readPg(col)).find(pred) || null,
    filter: async (col, pred) => (await readPg(col)).filter(pred),
    count:  async (col, pred) => { const r = await readPg(col); return pred ? r.filter(pred).length : r.length },

    insert: async (col, data) => {
      const rows = await readPg(col)
      const row  = { id: randomUUID(), created_at: new Date().toISOString(), ...data }
      rows.push(row)
      await writePg(col, rows)
      return row
    },

    update: async (col, pred, patch) => {
      const rows = await readPg(col), updated = []
      const next = rows.map(r => { if (pred(r)) { const u = { ...r, ...patch }; updated.push(u); return u } return r })
      await writePg(col, next)
      return updated
    },

    upsert: async (col, pred, data) => {
      const rows = await readPg(col)
      const idx  = rows.findIndex(pred)
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...data, updated_at: new Date().toISOString() }
        await writePg(col, rows)
        return rows[idx]
      }
      const row = { id: randomUUID(), created_at: new Date().toISOString(), ...data }
      rows.push(row)
      await writePg(col, rows)
      return row
    },

    remove: async (col, pred) => {
      const rows    = await readPg(col)
      const removed = rows.filter(pred)
      await writePg(col, rows.filter(r => !pred(r)))
      return removed
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Instância global — resolvida no initDB()
// ─────────────────────────────────────────────────────────────────────────────
let _db = null

/**
 * Proxy assíncrono: qualquer chamada a db.xxx() espera que _db esteja pronto.
 * As routes podem importar { db } e usá-la directamente sem await extra.
 */
export const db = new Proxy({}, {
  get: (_, method) => (...args) => {
    if (!_db) throw new Error('DB não inicializado — chama initDB() primeiro')
    return _db[method](...args)
  }
})

export const initDB = async () => {
  if (process.env.DATABASE_URL) {
    console.log('🐘 PostgreSQL detectado — modo produção (Neon/Postgres)')
    _db = await makePgDB()
    console.log('✅ PostgreSQL inicializado com kv_store')
  } else {
    console.log('📁 Sem DATABASE_URL — modo JSON local')
    _db = await makeJsonDB()
    console.log('✅ Base de dados JSON inicializada')
  }
}
