import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { initDB } from './config/db.js'
import authRoutes         from './routes/auth.js'
import transactionRoutes  from './routes/transactions.js'
import settingsRoutes     from './routes/settings.js'
import goalsRoutes        from './routes/goals.js'
import adminRoutes        from './routes/admin.js'

const app = express()

// ─── Middlewares ──────────────────────────────────────────────────────────────
app.use(cors({
  origin:  process.env.CORS_ORIGIN || '*',
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
}))
app.use(express.json({ limit: '1mb' }))

// ─── Rotas ────────────────────────────────────────────────────────────────────
app.use('/api/auth',         authRoutes)
app.use('/api/transactions', transactionRoutes)
app.use('/api/settings',     settingsRoutes)
app.use('/api/goals',        goalsRoutes)
app.use('/api/admin',        adminRoutes)

// Health check
app.get('/api/health', (_, res) =>
  res.json({ ok: true, version: '1.0.0-demo', db: 'json', timestamp: new Date() })
)

// 404
app.use((_, res) => res.status(404).json({ error: 'Rota não encontrada.' }))

// Error handler
app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: 'Erro interno do servidor.' })
})

// ─── Iniciar ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 4000

initDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n🚀 Controla KZ API (demo JSON) a correr na porta ${PORT}`)
      console.log(`   Health: http://localhost:${PORT}/api/health`)
      console.log(`   Modo:   ${process.env.NODE_ENV || 'development'}\n`)
    })
  })
  .catch(err => {
    console.error('❌ Falha ao iniciar:', err.message)
    process.exit(1)
  })
