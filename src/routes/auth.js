import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import nodemailer from 'nodemailer'
import { db } from '../config/db.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

const code6   = () => Math.floor(100000 + Math.random() * 900000).toString()
const signJWT = (user) => jwt.sign(
  { id: user.id, email: user.email },
  process.env.JWT_SECRET,
  { expiresIn: '30d' }
)

const sendVerifyEmail = async (email, code) => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return null
  try {
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT || '587'),
      secure: false, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
    await t.sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER, to: email,
      subject: 'Controla KZ — Código de verificação',
      html: `<div style="font-family:sans-serif;max-width:400px;margin:0 auto;padding:24px">
        <h2 style="color:#1B4F72">Controla KZ</h2>
        <p>O teu código de verificação é:</p>
        <div style="font-size:40px;font-weight:bold;letter-spacing:8px;color:#1B4F72;margin:16px 0">${code}</div>
        <p style="color:#7F8C8D;font-size:13px">Válido por 15 minutos.</p></div>`,
    })
    return true
  } catch (err) { console.error('Email error:', err.message); return null }
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { email, password } = req.body
  if (!email || !password) return res.status(400).json({ error: 'Email e senha são obrigatórios.' })
  if (password.length < 6)  return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' })
  try {
    const norm     = email.toLowerCase().trim()
    const existing = await db.find('users', u => u.email === norm)
    if (existing) return res.status(409).json({ error: 'Este email já está registado.' })

    const hash       = await bcrypt.hash(password, 10)
    const verifyCode = code6()
    const verifyExp  = new Date(Date.now() + 15 * 60 * 1000).toISOString()

    const user = await db.insert('users', {
      email: norm, password_hash: hash, verified: false, is_active: true,
      verify_code: verifyCode, verify_exp: verifyExp, login_count: 0, last_login_at: null,
    })
    await db.upsert('settings', s => s.user_id === user.id, {
      user_id: user.id, name: '', budget: 0, currency: 'KZ', plan: 'free',
      alert_at_50: true, alert_at_70: true, alert_at_90: true,
    })
    await db.upsert('streaks', s => s.user_id === user.id, { user_id: user.id, current: 0, last_date: null })

    const emailSent = await sendVerifyEmail(user.email, verifyCode)
    res.status(201).json({
      userId: user.id, email: user.email,
      verifyCode: emailSent ? undefined : verifyCode,
      message: emailSent ? 'Conta criada! Verifica o teu email.' : 'Conta criada! Usa o código abaixo para verificar.',
    })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao criar conta.' }) }
})

// POST /api/auth/verify
router.post('/verify', async (req, res) => {
  const { userId, code } = req.body
  if (!userId || !code) return res.status(400).json({ error: 'userId e code são obrigatórios.' })
  try {
    const user = await db.find('users', u => u.id === userId)
    if (!user) return res.status(404).json({ error: 'Utilizador não encontrado.' })
    if (user.verified) return res.json({ token: signJWT(user), email: user.email })
    if (user.verify_code !== code.trim())       return res.status(400).json({ error: 'Código inválido.' })
    if (new Date() > new Date(user.verify_exp)) return res.status(400).json({ error: 'Código expirado. Clica em "Reenviar".' })
    await db.update('users', u => u.id === userId, { verified: true, verify_code: null })
    res.json({ token: signJWT(user), email: user.email, message: 'Conta verificada com sucesso!' })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao verificar conta.' }) }
})

// POST /api/auth/resend
router.post('/resend', async (req, res) => {
  const { userId } = req.body
  if (!userId) return res.status(400).json({ error: 'userId é obrigatório.' })
  try {
    const user = await db.find('users', u => u.id === userId)
    if (!user) return res.status(404).json({ error: 'Utilizador não encontrado.' })
    const verifyCode = code6()
    const verifyExp  = new Date(Date.now() + 15 * 60 * 1000).toISOString()
    await db.update('users', u => u.id === userId, { verify_code: verifyCode, verify_exp: verifyExp })
    const emailSent = await sendVerifyEmail(user.email, verifyCode)
    res.json({ message: 'Novo código gerado.', verifyCode: emailSent ? undefined : verifyCode })
  } catch (err) { res.status(500).json({ error: 'Erro ao reenviar código.' }) }
})

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body
  if (!email || !password) return res.status(400).json({ error: 'Email e senha são obrigatórios.' })
  try {
    const norm = email.toLowerCase().trim()
    const user = await db.find('users', u => u.email === norm)
    if (!user) return res.status(401).json({ error: 'Email ou senha incorrectos.' })
    const ok = await bcrypt.compare(password, user.password_hash)
    if (!ok) return res.status(401).json({ error: 'Email ou senha incorrectos.' })
    if (!user.is_active) return res.status(403).json({ error: 'Conta desactivada. Contacta o suporte.' })
    if (!user.verified) {
      const verifyCode = code6()
      const verifyExp  = new Date(Date.now() + 15 * 60 * 1000).toISOString()
      await db.update('users', u => u.id === user.id, { verify_code: verifyCode, verify_exp: verifyExp })
      await sendVerifyEmail(user.email, verifyCode)
      return res.status(403).json({
        error: 'Conta não verificada.', needsVerify: true, userId: user.id,
        verifyCode: process.env.SMTP_HOST ? undefined : verifyCode,
      })
    }
    await db.update('users', u => u.id === user.id, {
      login_count: (user.login_count || 0) + 1, last_login_at: new Date().toISOString(),
    })
    res.json({ token: signJWT(user), email: user.email })
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erro ao fazer login.' }) }
})

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  const user = await db.find('users', u => u.id === req.user.id)
  if (!user) return res.status(404).json({ error: 'Utilizador não encontrado.' })
  const { password_hash, verify_code, verify_exp, ...safe } = user
  res.json(safe)
})

export default router
