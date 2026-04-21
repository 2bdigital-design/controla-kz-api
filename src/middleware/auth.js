import jwt from 'jsonwebtoken'

// Middleware: verifica JWT do utilizador
export const requireAuth = (req, res, next) => {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autenticado.' })
  }
  try {
    const token   = header.slice(7)
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    req.user = payload
    next()
  } catch {
    return res.status(401).json({ error: 'Token inválido ou expirado. Faz login novamente.' })
  }
}

// Middleware: verifica JWT de admin
export const requireAdmin = (req, res, next) => {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autenticado.' })
  }
  try {
    const token   = header.slice(7)
    const payload = jwt.verify(token, process.env.JWT_ADMIN_SECRET)
    if (!payload.isAdmin) return res.status(403).json({ error: 'Acesso negado.' })
    req.admin = payload
    next()
  } catch {
    return res.status(401).json({ error: 'Token de admin inválido ou expirado.' })
  }
}

// Middleware: só owner pode aceder
export const requireOwner = (req, res, next) => {
  if (req.admin?.role !== 'owner') {
    return res.status(403).json({ error: 'Acesso restrito ao Owner.' })
  }
  next()
}
