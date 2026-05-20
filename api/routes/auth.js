// ============================================================
// Auth — login JWT pra usuárias do dashboard (dona da clínica)
// ============================================================

import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../services/memory.js';
import { logger } from '../services/logger.js';

const router = express.Router();

router.post('/login', async (req, res) => {
  const { email, senha } = req.body || {};
  if (!email || !senha) return res.status(400).json({ erro: 'email_e_senha_obrigatorios' });

  const { rows } = await pool.query(
    `SELECT id, clinica_id, senha_hash, papel, nome, ativo FROM usuarios WHERE email = $1 LIMIT 1`,
    [email]
  );
  const u = rows[0];
  if (!u || !u.ativo) return res.status(401).json({ erro: 'credenciais_invalidas' });

  const ok = await bcrypt.compare(senha, u.senha_hash);
  if (!ok) return res.status(401).json({ erro: 'credenciais_invalidas' });

  await pool.query(`UPDATE usuarios SET ultimo_login = NOW() WHERE id = $1`, [u.id]);

  const token = jwt.sign(
    { sub: u.id, clinica_id: u.clinica_id, papel: u.papel },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  logger.info({ msg: 'login_ok', usuario_id: u.id, clinica_id: u.clinica_id });
  res.json({
    token,
    usuario: { id: u.id, nome: u.nome, papel: u.papel, clinica_id: u.clinica_id },
  });
});

/** Middleware exportado para outras rotas */
export function autenticar(req, res, next) {
  const auth = req.header('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ erro: 'sem_token' });
  try {
    req.usuario = jwt.verify(auth.slice(7), process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ erro: 'token_invalido' });
  }
}

/** Garante que o usuário só acessa a própria clínica (exceto super_admin) */
export function escopoClinica(req, res, next) {
  const clinicaParam = req.params.clinicaId;
  if (req.usuario.papel === 'super_admin') return next();
  if (req.usuario.clinica_id !== clinicaParam) {
    return res.status(403).json({ erro: 'fora_do_escopo' });
  }
  next();
}

export default router;
