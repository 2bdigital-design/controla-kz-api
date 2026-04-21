import { Router } from 'express'
import { db } from '../config/db.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth)

const fmt = (g) => ({
  ...g,
  targetAmount:  parseFloat(g.target_amount  || g.targetAmount  || 0),
  currentAmount: parseFloat(g.current_amount || g.currentAmount || 0),
  isCompleted:   g.is_completed || g.isCompleted || false,
})

router.get('/', async (req, res) => {
  try {
    const goals = await db.filter('goals', g => g.user_id === req.user.id)
    goals.sort((a, b) => b.created_at.localeCompare(a.created_at))
    res.json(goals.map(fmt))
  } catch (err) { res.status(500).json({ error: 'Erro ao obter metas.' }) }
})

router.post('/', async (req, res) => {
  const { title, targetAmount, deadline } = req.body
  if (!title || !targetAmount) return res.status(400).json({ error: 'Título e valor alvo são obrigatórios.' })
  try {
    const g = await db.insert('goals', {
      user_id: req.user.id, title, target_amount: parseFloat(targetAmount),
      current_amount: 0, deadline: deadline || null, is_completed: false,
    })
    res.status(201).json(fmt(g))
  } catch (err) { res.status(500).json({ error: 'Erro ao criar meta.' }) }
})

router.post('/:id/savings', async (req, res) => {
  const { amount, date } = req.body
  if (!amount || !date) return res.status(400).json({ error: 'amount e date são obrigatórios.' })
  try {
    const goal = await db.find('goals', g => g.id === req.params.id && g.user_id === req.user.id)
    if (!goal) return res.status(404).json({ error: 'Meta não encontrada.' })
    const newAmount = parseFloat(goal.current_amount || 0) + parseFloat(amount)
    const completed = newAmount >= parseFloat(goal.target_amount)
    const updated   = await db.update('goals', g => g.id === req.params.id, { current_amount: newAmount, is_completed: completed })
    await db.insert('transactions', {
      user_id: req.user.id, type: 'income', amount: parseFloat(amount),
      currency: 'KZ', category: 'savings', description: 'Poupança para meta', date,
    })
    res.json(fmt(updated[0]))
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao adicionar poupança.' }) }
})

router.delete('/:id', async (req, res) => {
  try {
    const removed = await db.remove('goals', g => g.id === req.params.id && g.user_id === req.user.id)
    if (!removed.length) return res.status(404).json({ error: 'Meta não encontrada.' })
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: 'Erro ao apagar meta.' }) }
})

export default router
