import { Router } from 'express'
import { db } from '../config/db.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth)

const fmtTx   = (tx) => ({ ...tx, amount: parseFloat(tx.amount) })
const getYYMM  = (d)  => d?.substring(0, 7)

const updateStreakAndAchievements = async (userId, date) => {
  const streak   = await db.find('streaks', s => s.user_id === userId) || { current: 0, last_date: null }
  const today    = date
  if (streak.last_date !== today) {
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    const yStr      = yesterday.toISOString().split('T')[0]
    const newCurrent = streak.last_date === yStr ? streak.current + 1 : 1
    await db.upsert('streaks', s => s.user_id === userId, { user_id: userId, current: newCurrent, last_date: today })
  }
  const txs  = await db.filter('transactions', tx => tx.user_id === userId)
  const have = new Set((await db.filter('achievements', a => a.user_id === userId)).map(a => a.achievement_id))
  const curSt = await db.find('streaks', s => s.user_id === userId)
  const defs = [
    { id: 'first', label: 'Primeiro Registo',     check: () => txs.length >= 1 },
    { id: 'week',  label: '1 Semana Consecutiva', check: () => (curSt?.current || 0) >= 7 },
    { id: '100k',  label: 'Poupou 100.000 Kz',    check: () =>
      txs.filter(t => t.type==='income' && t.category==='savings')
         .reduce((s,t) => s + parseFloat(t.amount), 0) >= 100000 },
  ]
  for (const def of defs) {
    if (!have.has(def.id) && def.check()) {
      const existing = await db.find('achievements', a => a.user_id===userId && a.achievement_id===def.id)
      if (!existing) await db.insert('achievements', { user_id: userId, achievement_id: def.id, label: def.label, unlocked_at: new Date().toISOString() })
    }
  }
}

// GET /api/transactions
router.get('/', async (req, res) => {
  try {
    const { month, limit } = req.query
    let txs = await db.filter('transactions', tx => tx.user_id === req.user.id)
    if (month) txs = txs.filter(tx => getYYMM(tx.date) === month)
    txs.sort((a, b) => b.date !== a.date ? b.date.localeCompare(a.date) : b.created_at.localeCompare(a.created_at))
    if (limit) txs = txs.slice(0, parseInt(limit))
    res.json(txs.map(fmtTx))
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao obter transacções.' }) }
})

// GET /api/transactions/balance
router.get('/balance', async (req, res) => {
  try {
    const { month } = req.query
    let txs = await db.filter('transactions', tx => tx.user_id === req.user.id)
    if (month) txs = txs.filter(tx => getYYMM(tx.date) === month)
    const income  = txs.filter(t=>t.type==='income') .reduce((s,t)=>s+parseFloat(t.amount),0)
    const expense = txs.filter(t=>t.type==='expense').reduce((s,t)=>s+parseFloat(t.amount),0)
    res.json({ income, expense, balance: income - expense })
  } catch (err) { res.status(500).json({ error: 'Erro ao calcular saldo.' }) }
})

// GET /api/transactions/dashboard
router.get('/dashboard', async (req, res) => {
  try {
    const { month } = req.query
    const userId = req.user.id
    let allTxs = await db.filter('transactions', tx => tx.user_id === userId)
    let txs    = month ? allTxs.filter(tx => getYYMM(tx.date) === month) : allTxs

    const income  = txs.filter(t=>t.type==='income') .reduce((s,t)=>s+parseFloat(t.amount),0)
    const expense = txs.filter(t=>t.type==='expense').reduce((s,t)=>s+parseFloat(t.amount),0)

    const sorted = [...allTxs].sort((a,b) => b.date!==a.date ? b.date.localeCompare(a.date) : b.created_at.localeCompare(a.created_at))
    const recent = sorted.slice(0,5).map(fmtTx)

    const settings = await db.find('settings', s=>s.user_id===userId) || {}
    const budget   = parseFloat(settings.budget || 0)
    const streak   = await db.find('streaks', s=>s.user_id===userId) || { current: 0 }
    const achievements = (await db.filter('achievements', a=>a.user_id===userId))
      .map(a => ({ id: a.achievement_id, label: a.label, unlockedAt: a.unlocked_at }))

    let alert = null
    if (budget > 0) {
      const pct = (expense / budget) * 100
      if      (pct >= 90) alert = { level: 90, color: '#E74C3C', msg: `Já gastaste ${Math.round(pct)}% do orçamento!` }
      else if (pct >= 70) alert = { level: 70, color: '#F39C12', msg: `70% do orçamento mensal gasto.` }
      else if (pct >= 50) alert = { level: 50, color: '#F39C12', msg: `Já gastaste metade do orçamento mensal.` }
    }

    res.json({
      balance: { income, expense, balance: income - expense },
      recent, settings: { ...settings, budget },
      streak: { current: streak.current || 0 },
      achievements, alert,
    })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao carregar dashboard.' }) }
})

// POST /api/transactions
router.post('/', async (req, res) => {
  const { type, amount, currency, category, description, date } = req.body
  if (!type || !amount || !date) return res.status(400).json({ error: 'type, amount e date são obrigatórios.' })
  if (!['income','expense'].includes(type)) return res.status(400).json({ error: 'type deve ser income ou expense.' })
  if (parseFloat(amount) <= 0) return res.status(400).json({ error: 'O valor deve ser positivo.' })
  try {
    const tx = await db.insert('transactions', {
      user_id: req.user.id, type, amount: parseFloat(amount), currency: currency||'KZ',
      category: category||null, description: description||null, date,
    })
    await updateStreakAndAchievements(req.user.id, date)
    res.status(201).json(fmtTx(tx))
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao guardar transacção.' }) }
})

// PUT /api/transactions/:id
router.put('/:id', async (req, res) => {
  const { type, amount, currency, category, description, date } = req.body
  try {
    const tx = await db.find('transactions', t=>t.id===req.params.id && t.user_id===req.user.id)
    if (!tx) return res.status(404).json({ error: 'Transacção não encontrada.' })
    const updated = await db.update('transactions', t=>t.id===req.params.id, {
      type, amount: parseFloat(amount), currency: currency||'KZ',
      category: category||null, description: description||null, date,
    })
    res.json(fmtTx(updated[0]))
  } catch (err) { res.status(500).json({ error: 'Erro ao actualizar transacção.' }) }
})

// DELETE /api/transactions/:id
router.delete('/:id', async (req, res) => {
  try {
    const removed = await db.remove('transactions', t=>t.id===req.params.id && t.user_id===req.user.id)
    if (!removed.length) return res.status(404).json({ error: 'Transacção não encontrada.' })
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: 'Erro ao apagar transacção.' }) }
})

export default router
