import { Router } from 'express'
import { db } from '../config/db.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth)

router.get('/', async (req, res) => {
  try {
    const s = await db.find('settings', s => s.user_id === req.user.id) || {}
    res.json({ ...s, budget: parseFloat(s.budget || 0) })
  } catch (err) { res.status(500).json({ error: 'Erro ao obter configurações.' }) }
})

router.put('/', async (req, res) => {
  const { name, budget, currency, plan, alert_at_50, alert_at_70, alert_at_90 } = req.body
  try {
    const s = await db.upsert('settings', s => s.user_id === req.user.id, {
      user_id: req.user.id, name: name ?? '', budget: parseFloat(budget) || 0,
      currency: currency || 'KZ', plan: plan || 'free',
      alert_at_50: alert_at_50 !== false, alert_at_70: alert_at_70 !== false, alert_at_90: alert_at_90 !== false,
    })
    res.json({ ...s, budget: parseFloat(s.budget || 0) })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao guardar configurações.' }) }
})

export default router
