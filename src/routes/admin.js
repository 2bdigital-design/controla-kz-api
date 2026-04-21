import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { db } from '../config/db.js'
import { requireAdmin, requireOwner } from '../middleware/auth.js'

const router = Router()

const signAdminJWT = (admin) => jwt.sign(
  { id: admin.id, email: admin.email, name: admin.name, role: admin.role, isAdmin: true },
  process.env.JWT_ADMIN_SECRET,
  { expiresIn: '8h' }
)

// POST /api/admin/setup
router.post('/setup', async (req, res) => {
  try {
    const admins = await db.all('admins')
    if (admins.length > 0) return res.status(409).json({ error: 'Administrador já configurado.' })
    const { email, password, name } = req.body
    if (!email || !password || !name) return res.status(400).json({ error: 'Todos os campos são obrigatórios.' })
    if (password.length < 8) return res.status(400).json({ error: 'Senha mínima de 8 caracteres.' })
    const hash  = await bcrypt.hash(password, 10)
    const admin = await db.insert('admins', {
      email: email.toLowerCase().trim(), password_hash: hash,
      name, role: 'owner', is_active: true, last_login_at: null,
    })
    res.status(201).json({ token: signAdminJWT(admin), admin: { id: admin.id, email: admin.email, name, role: 'owner' } })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao configurar administrador.' }) }
})

// GET /api/admin/has-setup
router.get('/has-setup', async (_, res) => {
  const admins = await db.all('admins')
  res.json({ hasAdmins: admins.length > 0 })
})

// POST /api/admin/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body
  try {
    const norm  = email?.toLowerCase().trim()
    const admin = await db.find('admins', a => a.email === norm)
    if (!admin) return res.status(401).json({ error: 'Email ou senha incorrectos.' })
    const ok = await bcrypt.compare(password, admin.password_hash)
    if (!ok) return res.status(401).json({ error: 'Email ou senha incorrectos.' })
    if (!admin.is_active) return res.status(403).json({ error: 'Conta desactivada.' })
    await db.update('admins', a => a.id === admin.id, { last_login_at: new Date().toISOString() })
    res.json({ token: signAdminJWT(admin), admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } })
  } catch (err) { res.status(500).json({ error: 'Erro ao fazer login.' }) }
})

router.use(requireAdmin)

// GET /api/admin/stats
router.get('/stats', async (req, res) => {
  try {
    const users = await db.all('users')
    const txs   = await db.all('transactions')
    const sets  = await db.all('settings')

    const today   = new Date().toISOString().split('T')[0]
    const weekAgo = new Date(Date.now() - 7  * 86400000).toISOString().split('T')[0]
    const monAgo  = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0]
    const getPlan = (uid) => sets.find(s => s.user_id === uid)?.plan || 'free'

    const total       = users.length
    const verified    = users.filter(u => u.verified).length
    const active      = users.filter(u => u.is_active).length
    const inactive    = users.filter(u => !u.is_active).length
    const pro         = users.filter(u => getPlan(u.id) === 'pro').length
    const newToday    = users.filter(u => u.created_at?.startsWith(today)).length
    const newWeek     = users.filter(u => u.created_at?.substring(0,10) >= weekAgo).length
    const newMonth    = users.filter(u => u.created_at?.substring(0,10) >= monAgo).length
    const loggedToday = users.filter(u => u.last_login_at?.startsWith(today)).length
    const totalTxs    = txs.length
    const totalVol    = txs.filter(t=>t.type==='income').reduce((s,t)=>s+parseFloat(t.amount),0)

    res.json({ total, verified, active, inactive, pro, free: total - pro, newToday, newWeek, newMonth, loggedToday, totalTxs, totalVol })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao obter estatísticas.' }) }
})

// GET /api/admin/users
router.get('/users', async (req, res) => {
  try {
    const { search, filter, page = 1, limit = 50 } = req.query
    const txs  = await db.all('transactions')
    const sets = await db.all('settings')
    let users  = await db.all('users')

    if (search) { const s = search.toLowerCase(); users = users.filter(u => u.email.includes(s)) }
    const getPlan = (uid) => sets.find(s => s.user_id === uid)?.plan || 'free'
    if (filter === 'pro')        users = users.filter(u => getPlan(u.id) === 'pro')
    if (filter === 'free')       users = users.filter(u => getPlan(u.id) === 'free')
    if (filter === 'active')     users = users.filter(u => u.is_active && u.verified)
    if (filter === 'inactive')   users = users.filter(u => !u.is_active)
    if (filter === 'unverified') users = users.filter(u => !u.verified)

    users.sort((a, b) => b.created_at.localeCompare(a.created_at))
    const offset = (parseInt(page) - 1) * parseInt(limit)
    const paged  = users.slice(offset, offset + parseInt(limit))

    res.json(paged.map(u => {
      const userTxs      = txs.filter(t => t.user_id === u.id)
      const { password_hash, verify_code, verify_exp, ...safe } = u
      return {
        ...safe, plan: getPlan(u.id), txCount: userTxs.length,
        totalIncome:  userTxs.filter(t=>t.type==='income') .reduce((s,t)=>s+parseFloat(t.amount),0),
        totalExpense: userTxs.filter(t=>t.type==='expense').reduce((s,t)=>s+parseFloat(t.amount),0),
      }
    }))
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao listar utilizadores.' }) }
})

// PUT /api/admin/users/:id/toggle-active
router.put('/users/:id/toggle-active', async (req, res) => {
  try {
    const user = await db.find('users', u => u.id === req.params.id)
    if (!user) return res.status(404).json({ error: 'Utilizador não encontrado.' })
    await db.update('users', u => u.id === req.params.id, { is_active: !user.is_active })
    res.json({ ok: true, isActive: !user.is_active })
  } catch (err) { res.status(500).json({ error: 'Erro ao alterar estado.' }) }
})

// PUT /api/admin/users/:id/plan
router.put('/users/:id/plan', async (req, res) => {
  const { plan } = req.body
  if (!['free','pro'].includes(plan)) return res.status(400).json({ error: 'Plano deve ser free ou pro.' })
  try {
    await db.upsert('settings', s => s.user_id === req.params.id, { user_id: req.params.id, plan })
    res.json({ ok: true, plan })
  } catch (err) { res.status(500).json({ error: 'Erro ao alterar plano.' }) }
})

// DELETE /api/admin/users/:id
router.delete('/users/:id', async (req, res) => {
  try {
    const removed = await db.remove('users', u => u.id === req.params.id)
    if (!removed.length) return res.status(404).json({ error: 'Utilizador não encontrado.' })
    await db.remove('settings',     s => s.user_id === req.params.id)
    await db.remove('transactions', t => t.user_id === req.params.id)
    await db.remove('goals',        g => g.user_id === req.params.id)
    await db.remove('achievements', a => a.user_id === req.params.id)
    await db.remove('streaks',      s => s.user_id === req.params.id)
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: 'Erro ao apagar utilizador.' }) }
})

// GET /api/admin/team
router.get('/team', async (req, res) => {
  try {
    const admins = (await db.all('admins')).map(a => { const { password_hash, ...safe } = a; return safe })
    admins.sort((a, b) => a.created_at.localeCompare(b.created_at))
    res.json(admins)
  } catch (err) { res.status(500).json({ error: 'Erro ao listar equipa.' }) }
})

// POST /api/admin/team
router.post('/team', requireOwner, async (req, res) => {
  const { email, password, name, role = 'admin' } = req.body
  if (!email || !password || !name) return res.status(400).json({ error: 'Todos os campos são obrigatórios.' })
  if (password.length < 8) return res.status(400).json({ error: 'Senha mínima de 8 caracteres.' })
  if (!['admin','viewer'].includes(role)) return res.status(400).json({ error: 'Função inválida.' })
  try {
    const norm = email.toLowerCase().trim()
    if (await db.find('admins', a => a.email === norm)) return res.status(409).json({ error: 'Email já registado como admin.' })
    const hash  = await bcrypt.hash(password, 10)
    const admin = await db.insert('admins', { email: norm, password_hash: hash, name, role, is_active: true, last_login_at: null })
    const { password_hash, ...safe } = admin
    res.status(201).json(safe)
  } catch (err) { res.status(500).json({ error: 'Erro ao criar administrador.' }) }
})

// PUT /api/admin/team/:id/toggle
router.put('/team/:id/toggle', requireOwner, async (req, res) => {
  if (req.params.id === req.admin.id) return res.status(400).json({ error: 'Não podes alterar a tua própria conta.' })
  try {
    const admin = await db.find('admins', a => a.id === req.params.id)
    if (!admin) return res.status(404).json({ error: 'Admin não encontrado.' })
    await db.update('admins', a => a.id === req.params.id, { is_active: !admin.is_active })
    res.json({ ok: true, isActive: !admin.is_active })
  } catch (err) { res.status(500).json({ error: 'Erro ao alterar estado.' }) }
})

// PUT /api/admin/team/:id/role
router.put('/team/:id/role', requireOwner, async (req, res) => {
  const { role } = req.body
  if (!['admin','viewer'].includes(role)) return res.status(400).json({ error: 'Função inválida.' })
  try { await db.update('admins', a => a.id === req.params.id, { role }); res.json({ ok: true }) }
  catch (err) { res.status(500).json({ error: 'Erro ao alterar função.' }) }
})

// DELETE /api/admin/team/:id
router.delete('/team/:id', requireOwner, async (req, res) => {
  if (req.params.id === req.admin.id) return res.status(400).json({ error: 'Não podes apagar a tua própria conta.' })
  try { await db.remove('admins', a => a.id === req.params.id); res.json({ ok: true }) }
  catch (err) { res.status(500).json({ error: 'Erro ao apagar administrador.' }) }
})

export default router
