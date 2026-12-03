const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const { REFEICOES, TREINOS, FOCOS, NIVEIS, BANCO } = require('./catalogo');

const SEGREDO = process.env.JWT_SECRET || 'troque-este-segredo-em-producao';
const PORT = process.env.PORT || 3000;
if (!process.env.DATABASE_URL) { console.error('Defina DATABASE_URL (veja o arquivo .env.example).'); process.exit(1); }

/* ===== Banco de dados (PostgreSQL na nuvem) ===== */
const isLocal = /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false }
});
const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
const um = async (sql, p) => (await q(sql, p))[0];
async function tx(f) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await f(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuario(
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, senha TEXT NOT NULL,
  nome TEXT, peso DOUBLE PRECISION, altura DOUBLE PRECISION, idade INTEGER, sexo TEXT, atividade TEXT, objetivo TEXT);
CREATE TABLE IF NOT EXISTS historico_diario(
  usuario_id INTEGER REFERENCES usuario(id), data TEXT, agua_ml INTEGER NOT NULL DEFAULT 0, meta_agua INTEGER,
  deitar TEXT NOT NULL DEFAULT '23:00', levantar TEXT NOT NULL DEFAULT '07:30', PRIMARY KEY(usuario_id, data));
CREATE TABLE IF NOT EXISTS marcacao(
  usuario_id INTEGER REFERENCES usuario(id), data TEXT, tipo TEXT, item TEXT, PRIMARY KEY(usuario_id, data, tipo, item));

ALTER TABLE usuario ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'comum';
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS plano TEXT NOT NULL DEFAULT 'gratis';
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS treinador_id INTEGER REFERENCES usuario(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_usuario_treinador ON usuario(treinador_id);

CREATE TABLE IF NOT EXISTS ficha_aluno(
  usuario_id INTEGER PRIMARY KEY REFERENCES usuario(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL, observacoes TEXT NOT NULL DEFAULT '', frequencia INTEGER NOT NULL DEFAULT 3, foco TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS exercicio_aluno(
  usuario_id INTEGER REFERENCES usuario(id) ON DELETE CASCADE, ex_id TEXT, grupo TEXT NOT NULL, nome TEXT NOT NULL,
  info TEXT NOT NULL DEFAULT '', kcal INTEGER NOT NULL DEFAULT 0, video TEXT NOT NULL DEFAULT '', ordem INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(usuario_id, ex_id));

CREATE TABLE IF NOT EXISTS pagamento(
  id SERIAL PRIMARY KEY, usuario_id INTEGER REFERENCES usuario(id) ON DELETE CASCADE, treinador_id INTEGER,
  plano TEXT NOT NULL, valor_centavos INTEGER NOT NULL, ultimos4 TEXT, status TEXT NOT NULL, criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW());

-- Refeições personalizadas consumidas no dia (além das marcações do catálogo)
CREATE TABLE IF NOT EXISTS refeicao_consumida(
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER REFERENCES usuario(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  bloco TEXT NOT NULL DEFAULT 'Refeição livre',
  descricao TEXT NOT NULL,
  kcal INTEGER NOT NULL CHECK (kcal > 0 AND kcal <= 10000),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS idx_refeicao_consumida_user_data ON refeicao_consumida(usuario_id, data);`;

/* ===== Regras de negócio ===== */
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const FATOR = { sedentario: 1.2, leve: 1.375, moderado: 1.55, intenso: 1.725 };
const AJUSTE = { perder: -400, ganhar: 400, manter: 0 };
const OBJETIVO_TXT = { perder: 'perder peso', ganhar: 'ganhar massa', manter: 'manter a saúde' };
const GRUPOS = TREINOS.map(t => ({ id: t.id, nome: t.nome }));
const BLOCOS_REFEICAO = ['Café da manhã', 'Almoço', 'Lanches', 'Jantar', 'Refeição livre'];
const FICHA_PADRAO = { titulo: 'Ficha padrão', observacoes: '', frequencia: 3, foco: 'Treino equilibrado' };
const PRECO_TREINADOR = 4990;
const metaAgua = u => Math.round(u.peso * 35);

function metaKcal(u) {
  const tmb = 10 * u.peso + 6.25 * u.altura - 5 * u.idade + (u.sexo === 'm' ? 5 : -161);
  return Math.max(1200, Math.round(tmb * FATOR[u.atividade] + AJUSTE[u.objetivo]));
}
function planoRefeicao(r, meta) {
  const alvo = meta * r.parte;
  const base = r.itens.reduce((s, [, k, g]) => s + k * g / 100, 0);
  const f = Math.min(2.5, Math.max(0.5, alvo / base));
  const itens = r.itens.map(([nome, k, g]) => {
    const gr = Math.max(5, Math.round(g * f / 5) * 5);
    return { nome, g: gr, kcal: Math.round(k * gr / 100) };
  });
  return { id: r.id, bloco: r.bloco, alvo: Math.round(alvo), itens, kcal: itens.reduce((s, i) => s + i.kcal, 0) };
}
const min = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
function sono(deitar, levantar) {
  const a = min(deitar), dur = (min(levantar) - a + 1440) % 1440;
  const desvio = Math.min(Math.abs(a - 1380), 1440 - Math.abs(a - 1380));
  return { dur, score: Math.max(0, Math.round(100 - Math.abs(dur - 510) * 0.3 - desvio * 0.15)) };
}
async function diaDe(u, data) {
  await q('INSERT INTO historico_diario(usuario_id, data, meta_agua) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [u.id, data, metaAgua(u)]);
  return um('SELECT * FROM historico_diario WHERE usuario_id=$1 AND data=$2', [u.id, data]);
}
async function atualizarAgua(u) {
  await diaDe(u, hoje());
  await q('UPDATE historico_diario SET meta_agua=$1 WHERE usuario_id=$2 AND data=$3', [metaAgua(u), u.id, hoje()]);
}

const perfilValido = p => !!(p && p.nome && p.peso >= 30 && p.peso <= 300 && p.altura >= 100 && p.altura <= 250 &&
  p.idade >= 12 && p.idade <= 100 && ['m', 'f'].includes(p.sexo) && Object.hasOwn(FATOR, p.atividade) && Object.hasOwn(AJUSTE, p.objetivo));
async function gravarPerfil(id, p) {
  const u = await um('UPDATE usuario SET nome=$1, peso=$2, altura=$3, idade=$4, sexo=$5, atividade=$6, objetivo=$7 WHERE id=$8 RETURNING *',
    [String(p.nome).slice(0, 40), +p.peso, +p.altura, +p.idade, p.sexo, p.atividade, p.objetivo, id]);
  await atualizarAgua(u);
  return u;
}

async function fichaDe(id) {
  const f = await um('SELECT titulo, observacoes, frequencia, foco FROM ficha_aluno WHERE usuario_id=$1', [id]);
  return f ? { ...f, personalizada: true } : { ...FICHA_PADRAO, personalizada: false };
}
async function treinosDe(id, incluirVazios = false) {
  const f = await um('SELECT 1 AS ok FROM ficha_aluno WHERE usuario_id=$1', [id]);
  let grupos;
  if (!f) {
    grupos = TREINOS.map(t => ({ id: t.id, nome: t.nome, exercicios: t.exercicios.map(e => ({ id: e.id, nome: e.nome, info: e.info, kcal: e.kcal, video: e.video || '' })) }));
  } else {
    const rows = await q('SELECT ex_id, grupo, nome, info, kcal, video FROM exercicio_aluno WHERE usuario_id=$1 ORDER BY ordem, ex_id', [id]);
    grupos = GRUPOS.map(g => ({ ...g, exercicios: rows.filter(r => r.grupo === g.id).map(r => ({ id: r.ex_id, nome: r.nome, info: r.info, kcal: r.kcal, video: r.video })) }));
  }
  return incluirVazios ? grupos : grupos.filter(g => g.exercicios.length);
}
async function materializar(c, id) {
  const r = await c.query('INSERT INTO ficha_aluno(usuario_id, titulo, observacoes, frequencia, foco) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING usuario_id',
    [id, FICHA_PADRAO.titulo, FICHA_PADRAO.observacoes, FICHA_PADRAO.frequencia, FICHA_PADRAO.foco]);
  if (!r.rowCount) return;
  let ordem = 0;
  for (const t of TREINOS) for (const e of t.exercicios)
    await c.query('INSERT INTO exercicio_aluno(usuario_id, ex_id, grupo, nome, info, kcal, video, ordem) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
      [id, e.id, t.id, e.nome, e.info, e.kcal, e.video || '', ++ordem]);
}
function exercicioValido(b) {
  b = b || {};
  const nome = String(b.nome || '').trim().slice(0, 60), info = String(b.info || '').trim().slice(0, 60), video = String(b.video || '').trim().slice(0, 300);
  const kcal = Math.round(+b.kcal);
  if (!nome || !GRUPOS.some(g => g.id === b.grupo) || !(kcal >= 0 && kcal <= 1500)) return null;
  if (video && !/^(https?:\/\/|videos\/)[^\s"'<>]+$/.test(video)) return null;
  return { grupo: b.grupo, nome, info, kcal, video };
}

async function estado(u) {
  if (u.tipo === 'treinador') return { usuario: { tipo: 'treinador', nome: u.nome, email: u.email } };
  if (!u.peso) return { usuario: null };
  const data = hoje(), d = await diaDe(u, data), meta = metaKcal(u);
  const marc = await q('SELECT tipo, item FROM marcacao WHERE usuario_id=$1 AND data=$2', [u.id, data]);
  const feito = (t, i) => marc.some(m => m.tipo === t && m.item === i);
  const refeicoes = REFEICOES.map(r => ({ ...planoRefeicao(r, meta), feito: feito('ref', r.id) }));
  const refeicoesExtras = await q('SELECT id, bloco, descricao, kcal FROM refeicao_consumida WHERE usuario_id=$1 AND data=$2 ORDER BY id DESC', [u.id, data]);
  const treinos = (await treinosDe(u.id)).map(t => ({ id: t.id, nome: t.nome, exercicios: t.exercicios.map(e => ({ ...e, feito: feito('ex', e.id) })) }));
  const exs = treinos.flatMap(t => t.exercicios);
  const consumoCatalogo = refeicoes.filter(r => r.feito).reduce((s, r) => s + r.kcal, 0);
  const consumoExtras = refeicoesExtras.reduce((s, r) => s + Number(r.kcal || 0), 0);
  const consumo = consumoCatalogo + consumoExtras;
  const gasto = exs.filter(e => e.feito).reduce((s, e) => s + e.kcal, 0);
  const historico = (await q('SELECT data, agua_ml, meta_agua FROM historico_diario WHERE usuario_id=$1 ORDER BY data DESC LIMIT 7', [u.id]))
    .map(h => ({ data: h.data, pct: Math.round(h.agua_ml / h.meta_agua * 100) }));
  const treinador = u.treinador_id ? await um('SELECT id, nome FROM usuario WHERE id=$1', [u.treinador_id]) : null;
  return {
    usuario: {
      tipo: 'comum', nome: u.nome, peso: u.peso, altura: u.altura, idade: u.idade, sexo: u.sexo, atividade: u.atividade, objetivo: u.objetivo,
      plano: u.plano, treinador: treinador || null
    },
    ficha: await fichaDe(u.id),
    dia: {
      data, aguaMl: d.agua_ml, metaAgua: d.meta_agua, metaKcal: meta, consumo, gasto, saldo: meta - consumo + gasto,
      refeicoes, refeicoesExtras, treinos, exFeitos: exs.filter(e => e.feito).length, exTotal: exs.length,
      sono: { deitar: d.deitar, levantar: d.levantar, ...sono(d.deitar, d.levantar) }
    },
    historico
  };
}

/* ===== API ===== */
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const wrap = f => (req, res) => f(req, res).catch(e => { console.error(e); res.status(500).json({ erro: 'Erro interno do servidor.' }); });
const token = id => jwt.sign({ id }, SEGREDO, { expiresIn: '7d' });
async function auth(req, res, next) {
  try {
    const { id } = jwt.verify((req.headers.authorization || '').slice(7), SEGREDO);
    req.u = await um('SELECT * FROM usuario WHERE id=$1', [id]);
    if (!req.u) throw new Error('sem usuário');
    next();
  } catch (_) { res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' }); }
}
const perfil = (req, res, next) => req.u.tipo === 'treinador'
  ? res.status(403).json({ erro: 'Disponível apenas para contas de usuário comum.' })
  : (req.u.peso ? next() : res.status(400).json({ erro: 'Complete o perfil primeiro.' }));
const treinador = (req, res, next) => req.u.tipo === 'treinador' ? next() : res.status(403).json({ erro: 'Acesso exclusivo para treinadores.' });
async function alunoGerido(req, res, next) {
  try {
    const id = Number(req.params.id);
    req.aluno = Number.isInteger(id) ? await um("SELECT * FROM usuario WHERE id=$1 AND treinador_id=$2 AND tipo='comum'", [id, req.u.id]) : null;
    if (!req.aluno) return res.status(404).json({ erro: 'Aluno não encontrado entre os seus alunos.' });
    next();
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno do servidor.' }); }
}
const semTreinador = (req, res, next) => req.u.treinador_id
  ? res.status(403).json({ erro: 'Você já tem um treinador vinculado. Peça os ajustes a ele.' }) : next();

app.post('/api/registro', wrap(async (req, res) => {
  const { email, senha, nome } = req.body || {};
  const tipo = (req.body || {}).tipo === 'treinador' ? 'treinador' : 'comum';
  if (!/^\S+@\S+\.\S+$/.test(email || '') || (senha || '').length < 6)
    return res.status(400).json({ erro: 'Informe um e-mail válido e uma senha com no mínimo 6 caracteres.' });
  if (tipo === 'treinador' && !String(nome || '').trim())
    return res.status(400).json({ erro: 'Informe o seu nome para criar uma conta de treinador.' });
  try {
    const r = await um('INSERT INTO usuario(email, senha, tipo, nome) VALUES($1,$2,$3,$4) RETURNING id',
      [email.toLowerCase(), bcrypt.hashSync(senha, 10), tipo, tipo === 'treinador' ? String(nome).trim().slice(0, 40) : null]);
    res.json({ token: token(r.id), tipo });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
    throw e;
  }
}));

app.post('/api/login', wrap(async (req, res) => {
  const b = req.body || {};
  const u = await um('SELECT * FROM usuario WHERE email=$1', [String(b.email || '').toLowerCase()]);
  if (!u || !bcrypt.compareSync(String(b.senha || ''), u.senha)) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
  res.json({ token: token(u.id), tipo: u.tipo });
}));

app.get('/api/estado', auth, wrap(async (req, res) => res.json(await estado(req.u))));

app.put('/api/perfil', auth, wrap(async (req, res) => {
  if (req.u.tipo === 'treinador') return res.status(403).json({ erro: 'Contas de treinador não têm perfil de aluno.' });
  if (!perfilValido(req.body)) return res.status(400).json({ erro: 'Dados do perfil inválidos.' });
  res.json(await estado(await gravarPerfil(req.u.id, req.body)));
}));

// Hidratação dinâmica: aceita ml personalizado (1..5000), desfaz (-250) ou define total do dia (definirMl: 0..10000)
app.post('/api/agua', auth, perfil, wrap(async (req, res) => {
  const b = req.body || {};
  await diaDe(req.u, hoje());

  if (b.definirMl !== undefined && b.definirMl !== null && b.definirMl !== '') {
    const total = Math.round(+b.definirMl);
    if (!Number.isFinite(total) || total < 0 || total > 10000) {
      return res.status(400).json({ erro: 'Informe um total de água válido entre 0 e 10.000 ml.' });
    }
    await q('UPDATE historico_diario SET agua_ml=$1 WHERE usuario_id=$2 AND data=$3', [total, req.u.id, hoje()]);
    return res.json(await estado(req.u));
  }

  const ml = Math.round(+b.ml);
  const ehDesfazer = ml === -250;
  const ehAdicaoValida = Number.isFinite(ml) && ml >= 1 && ml <= 5000;
  if (!ehDesfazer && !ehAdicaoValida) {
    return res.status(400).json({ erro: 'Informe uma quantidade de água entre 1 e 5.000 ml (ou -250 para desfazer).' });
  }
  await q('UPDATE historico_diario SET agua_ml = GREATEST(0, agua_ml + $1) WHERE usuario_id=$2 AND data=$3', [ml, req.u.id, hoje()]);
  res.json(await estado(req.u));
}));

// Refeições dinâmicas consumidas no dia (além de marcar/desmarcar itens do catálogo)
app.post('/api/nutricao/refeicoes', auth, perfil, wrap(async (req, res) => {
  const b = req.body || {};
  const bloco = BLOCOS_REFEICAO.includes(b.bloco) ? b.bloco : 'Refeição livre';
  const descricao = String(b.descricao || '').trim().slice(0, 160);
  const kcal = Math.round(+b.kcal);
  if (!descricao) return res.status(400).json({ erro: 'Descreva os alimentos ou a refeição consumida.' });
  if (!Number.isFinite(kcal) || kcal <= 0 || kcal > 10000) {
    return res.status(400).json({ erro: 'Informe uma quantidade de calorias entre 1 e 10.000 kcal.' });
  }
  await diaDe(req.u, hoje());
  await q('INSERT INTO refeicao_consumida(usuario_id, data, bloco, descricao, kcal) VALUES($1,$2,$3,$4,$5)',
    [req.u.id, hoje(), bloco, descricao, kcal]);
  res.json(await estado(req.u));
}));

app.delete('/api/nutricao/refeicoes/:id', auth, perfil, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ erro: 'Registro inválido.' });
  await q('DELETE FROM refeicao_consumida WHERE id=$1 AND usuario_id=$2 AND data=$3', [id, req.u.id, hoje()]);
  res.json(await estado(req.u));
}));

app.post('/api/marcar', auth, perfil, wrap(async (req, res) => {
  const { tipo, item, feito } = req.body;
  const ids = tipo === 'ref' ? REFEICOES.map(r => r.id) : tipo === 'ex' ? (await treinosDe(req.u.id)).flatMap(t => t.exercicios.map(e => e.id)) : [];
  if (!ids.includes(item)) return res.status(400).json({ erro: 'Item inválido.' });
  const sql = feito ? 'INSERT INTO marcacao(usuario_id, data, tipo, item) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING'
                    : 'DELETE FROM marcacao WHERE usuario_id=$1 AND data=$2 AND tipo=$3 AND item=$4';
  await q(sql, [req.u.id, hoje(), tipo, item]);
  res.json(await estado(req.u));
}));

app.put('/api/sono', auth, perfil, wrap(async (req, res) => {
  const { deitar, levantar } = req.body, h = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!h.test(deitar) || !h.test(levantar)) return res.status(400).json({ erro: 'Horário inválido.' });
  await diaDe(req.u, hoje());
  await q('UPDATE historico_diario SET deitar=$1, levantar=$2 WHERE usuario_id=$3 AND data=$4', [deitar, levantar, req.u.id, hoje()]);
  res.json(await estado(req.u));
}));

/* ----- Plano e pagamento figurativo (usuário comum) ----- */
app.get('/api/treinadores', auth, perfil, wrap(async (req, res) =>
  res.json(await q("SELECT id, nome FROM usuario WHERE tipo='treinador' ORDER BY nome"))));

app.post('/api/pagamento', auth, perfil, wrap(async (req, res) => {
  const b = req.body || {}, c = b.cartao || {};
  if (b.plano !== 'treinador') return res.status(400).json({ erro: 'Plano inválido.' });
  if (req.u.treinador_id) return res.status(409).json({ erro: 'Você já possui um treinador. Cancele o acompanhamento atual para trocar.' });
  const tid = Number(b.treinadorId);
  const t = Number.isInteger(tid) ? await um("SELECT id, nome FROM usuario WHERE id=$1 AND tipo='treinador'", [tid]) : null;
  if (!t) return res.status(400).json({ erro: 'Escolha um treinador disponível.' });
  const num = String(c.numero || '').replace(/\D/g, '');
  if (!String(c.nome || '').trim() || num.length < 13 || num.length > 19 || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(c.validade || '').trim()) || !/^\d{3,4}$/.test(String(c.cvv || '')))
    return res.status(400).json({ erro: 'Dados do cartão inválidos (simulação). Exemplo: 4242 4242 4242 4242, validade 12/30, CVV 123.' });
  const aprovado = !num.endsWith('0000');
  await q('INSERT INTO pagamento(usuario_id, treinador_id, plano, valor_centavos, ultimos4, status) VALUES($1,$2,$3,$4,$5,$6)',
    [req.u.id, t.id, 'treinador', PRECO_TREINADOR, num.slice(-4), aprovado ? 'aprovado_simulado' : 'recusado_simulado']);
  if (!aprovado) return res.status(402).json({ erro: 'Pagamento simulado recusado (cartão terminado em 0000). Use outro número de teste.' });
  const u = await um("UPDATE usuario SET plano='treinador', treinador_id=$1 WHERE id=$2 RETURNING *", [t.id, req.u.id]);
  res.json(await estado(u));
}));

app.post('/api/plano/cancelar', auth, perfil, wrap(async (req, res) => {
  const u = await um("UPDATE usuario SET plano='gratis', treinador_id=NULL WHERE id=$1 RETURNING *", [req.u.id]);
  res.json(await estado(u));
}));

/* ----- Área do treinador ----- */
async function detalheAluno(a) {
  let resumo = null;
  if (a.peso) {
    const { dia } = await estado(a);
    resumo = { aguaMl: dia.aguaMl, metaAgua: dia.metaAgua, consumo: dia.consumo, metaKcal: dia.metaKcal, exFeitos: dia.exFeitos, exTotal: dia.exTotal, sono: dia.sono.score };
  }
  return {
    aluno: { id: a.id, email: a.email, nome: a.nome, peso: a.peso, altura: a.altura, idade: a.idade, sexo: a.sexo, atividade: a.atividade, objetivo: a.objetivo },
    ficha: await fichaDe(a.id), grupos: await treinosDe(a.id, true), resumo
  };
}
const G = [auth, treinador, alunoGerido];

app.get('/api/treinador/alunos', auth, treinador, wrap(async (req, res) =>
  res.json(await q("SELECT id, email, nome, objetivo, peso FROM usuario WHERE treinador_id=$1 AND tipo='comum' ORDER BY nome NULLS LAST, email", [req.u.id]))));

app.get('/api/treinador/alunos/:id', ...G, wrap(async (req, res) => res.json(await detalheAluno(req.aluno))));

app.put('/api/treinador/alunos/:id/dados', ...G, wrap(async (req, res) => {
  if (!perfilValido(req.body)) return res.status(400).json({ erro: 'Dados do aluno inválidos.' });
  res.json(await detalheAluno(await gravarPerfil(req.aluno.id, req.body)));
}));

app.put('/api/treinador/alunos/:id/ficha', ...G, wrap(async (req, res) => {
  const b = req.body || {}, titulo = String(b.titulo || '').trim().slice(0, 60), foco = String(b.foco || '').trim().slice(0, 40);
  const obs = String(b.observacoes || '').trim().slice(0, 500), freq = Math.round(+b.frequencia);
  if (!titulo || !(freq >= 1 && freq <= 7)) return res.status(400).json({ erro: 'Informe o título e de 1 a 7 dias por semana.' });
  await tx(async c => {
    await materializar(c, req.aluno.id);
    await c.query('UPDATE ficha_aluno SET titulo=$1, observacoes=$2, frequencia=$3, foco=$4 WHERE usuario_id=$5', [titulo, obs, freq, foco, req.aluno.id]);
  });
  res.json(await detalheAluno(req.aluno));
}));

app.post('/api/treinador/alunos/:id/exercicios', ...G, wrap(async (req, res) => {
  const ex = exercicioValido(req.body);
  if (!ex) return res.status(400).json({ erro: 'Exercício inválido. Confira nome, kcal (0 a 1500) e o link do vídeo (http/https).' });
  await tx(async c => {
    await materializar(c, req.aluno.id);
    const o = (await c.query('SELECT COALESCE(MAX(ordem),0)+1 AS n FROM exercicio_aluno WHERE usuario_id=$1', [req.aluno.id])).rows[0].n;
    await c.query('INSERT INTO exercicio_aluno(usuario_id, ex_id, grupo, nome, info, kcal, video, ordem) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [req.aluno.id, 'x' + crypto.randomBytes(4).toString('hex'), ex.grupo, ex.nome, ex.info, ex.kcal, ex.video, o]);
  });
  res.json(await detalheAluno(req.aluno));
}));

app.put('/api/treinador/alunos/:id/exercicios/:exId', ...G, wrap(async (req, res) => {
  const ex = exercicioValido(req.body);
  if (!ex) return res.status(400).json({ erro: 'Exercício inválido. Confira nome, kcal (0 a 1500) e o link do vídeo (http/https).' });
  const n = await tx(async c => {
    await materializar(c, req.aluno.id);
    return (await c.query('UPDATE exercicio_aluno SET grupo=$1, nome=$2, info=$3, kcal=$4, video=$5 WHERE usuario_id=$6 AND ex_id=$7',
      [ex.grupo, ex.nome, ex.info, ex.kcal, ex.video, req.aluno.id, req.params.exId])).rowCount;
  });
  if (!n) return res.status(404).json({ erro: 'Exercício não encontrado.' });
  res.json(await detalheAluno(req.aluno));
}));

app.delete('/api/treinador/alunos/:id/exercicios/:exId', ...G, wrap(async (req, res) => {
  const n = await tx(async c => {
    await materializar(c, req.aluno.id);
    return (await c.query('DELETE FROM exercicio_aluno WHERE usuario_id=$1 AND ex_id=$2', [req.aluno.id, req.params.exId])).rowCount;
  });
  if (!n) return res.status(404).json({ erro: 'Exercício não encontrado.' });
  res.json(await detalheAluno(req.aluno));
}));

/* ----- Treinador virtual (chatbot) para quem não tem treinador ----- */
const ROTEIRO = [
  { id: 'objetivo', pergunta: 'Qual é o seu objetivo principal?', opcoes: [{ v: 'perder', t: 'Perder peso' }, { v: 'ganhar', t: 'Ganhar massa' }, { v: 'manter', t: 'Manter a saúde' }] },
  { id: 'foco', pergunta: 'Em que você quer focar nos treinos?', opcoes: Object.entries(FOCOS).map(([v, f]) => ({ v, t: f.nome })) },
  { id: 'frequencia', pergunta: 'Quantos dias por semana você consegue treinar?', opcoes: [2, 3, 4, 5, 6].map(n => ({ v: String(n), t: n + ' dias' })) },
  { id: 'nivel', pergunta: 'Qual é o seu nível de experiência?', opcoes: Object.entries(NIVEIS).map(([v, n]) => ({ v, t: n.rotulo })) },
  { id: 'peso', pergunta: 'Quer atualizar seu peso atual (kg)? Digite o valor ou pule.', numero: { min: 30, max: 300, step: 0.1 } }
];
const ativPorDias = d => (d >= 6 ? 'intenso' : d >= 4 ? 'moderado' : 'leve');

function montarFicha({ objetivo, foco, frequencia, nivel }) {
  const n = NIVEIS[nivel], qtd = { ...FOCOS[foco].qtd };
  if (objetivo === 'perder') qtd.cardio++;
  if (objetivo === 'ganhar') qtd.musc++;
  const lista = [];
  for (const g of GRUPOS) BANCO.filter(b => b.grupo === g.id).slice(0, qtd[g.id]).forEach(b => lista.push({
    ex_id: b.id, grupo: b.grupo, nome: b.nome, video: b.video || '',
    info: b.grupo === 'musc' ? n.series : (b.grupo === 'cardio' ? Math.round(b.min * n.mult / 5) * 5 : b.min) + ' minutos',
    kcal: b.grupo === 'along' ? b.kcal : Math.round(b.kcal * n.mult)
  }));
  return {
    exercicios: lista,
    titulo: `Ficha ${FOCOS[foco].nome} · ${n.rotulo}`,
    observacoes: `Plano criado pelo treinador virtual: objetivo de ${OBJETIVO_TXT[objetivo]}, ${frequencia} dias por semana. Respeite o descanso entre as séries.`
  };
}

app.get('/api/chatbot', auth, perfil, semTreinador, wrap(async (req, res) => res.json({
  saudacao: `Olá, ${req.u.nome}! Sou o seu treinador virtual. Vou fazer algumas perguntas e, ao final, ajusto seus dados, sua ficha e seus exercícios.`,
  roteiro: ROTEIRO
})));

app.post('/api/chatbot/aplicar', auth, perfil, semTreinador, wrap(async (req, res) => {
  const r = req.body || {};
  const ok = ROTEIRO.filter(p => p.opcoes).every(p => p.opcoes.some(o => o.v === String(r[p.id])));
  const peso = r.peso === undefined || r.peso === null || r.peso === '' ? req.u.peso : +r.peso;
  if (!ok || !(peso >= 30 && peso <= 300)) return res.status(400).json({ erro: 'Respostas inválidas. Refaça a conversa.' });
  const resp = { objetivo: r.objetivo, foco: r.foco, nivel: r.nivel, frequencia: Number(r.frequencia) };
  const plano = montarFicha(resp);
  const u = await tx(async c => {
    const u = (await c.query('UPDATE usuario SET objetivo=$1, atividade=$2, peso=$3 WHERE id=$4 RETURNING *',
      [resp.objetivo, ativPorDias(resp.frequencia), peso, req.u.id])).rows[0];
    await c.query(`INSERT INTO ficha_aluno(usuario_id, titulo, observacoes, frequencia, foco) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT (usuario_id) DO UPDATE SET titulo=EXCLUDED.titulo, observacoes=EXCLUDED.observacoes, frequencia=EXCLUDED.frequencia, foco=EXCLUDED.foco`,
      [u.id, plano.titulo, plano.observacoes, resp.frequencia, FOCOS[resp.foco].nome]);
    await c.query('DELETE FROM exercicio_aluno WHERE usuario_id=$1', [u.id]);
    let ordem = 0;
    for (const e of plano.exercicios)
      await c.query('INSERT INTO exercicio_aluno(usuario_id, ex_id, grupo, nome, info, kcal, video, ordem) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [u.id, e.ex_id, e.grupo, e.nome, e.info, e.kcal, e.video, ++ordem]);
    return u;
  });
  await atualizarAgua(u);
  const e = await estado(u);
  res.json({
    ...e,
    mensagem: `Pronto, ${u.nome}! Atualizei seus dados (objetivo: ${OBJETIVO_TXT[u.objetivo]}, atividade: ${u.atividade}, peso: ${u.peso} kg), ` +
      `criei a ficha "${plano.titulo}" com ${plano.exercicios.length} exercícios e recalculei suas metas: ${e.dia.metaKcal} kcal e ${e.dia.metaAgua} ml de água por dia.`
  });
}));

pool.query(SCHEMA)
  .then(() => app.listen(PORT, () => console.log(`VitalSync rodando em http://localhost:${PORT}`)))
  .catch(e => { console.error('Falha ao conectar no banco:', e.message); process.exit(1); });
