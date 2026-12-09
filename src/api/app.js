import express from 'express'
import jwt from 'jsonwebtoken'
import swaggerUi from 'swagger-ui-express'
import { readFileSync } from 'node:fs'
import { Falha, exigir, validar } from '../domain/regras.js'
import { idValido, pedidos } from '../application/pedidos.js'
import { fidelidade } from '../application/fidelidade.js'
import { solicitarPagamentoMock } from '../infrastructure/pagamento-mock.js'
import { hashSenha, verificarSenha } from '../infrastructure/senhas.js'

const contrato = JSON.parse(readFileSync(new URL('../../docs/openapi.json', import.meta.url), 'utf8'))
const perfilSql = 'id,nome,email,perfil,unidade_id unidadeId'
const publica = ['CLIENTE', 'ATENDENTE']
const emissor = 'raizes-do-nordeste'

export function criarApp(db, segredo, solicitarPagamento = solicitarPagamentoMock) {
  if (Buffer.byteLength(segredo ?? '') < 32) throw new Error('Configure JWT_SECRET com pelo menos 32 bytes.')
  const app = express()
  const programa = fidelidade(db)
  const servico = pedidos(db, solicitarPagamento, programa)
  app.disable('x-powered-by')
  app.use(express.json({ limit: '32kb' }))
  app.get('/openapi.json', (_, res) => res.json(contrato))
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(contrato))

  const porEmail = db.prepare('SELECT ' + perfilSql + ',senha_hash FROM usuarios WHERE email=?')
  function autenticar(req, _, next) {
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1]
    let payload
    try {
      payload = jwt.verify(token, segredo, { algorithms: ['HS256'], issuer: emissor })
    } catch {
      throw new Falha(401, 'NAO_AUTENTICADO', 'Token ausente, inválido ou expirado.')
    }
    req.usuario = db.prepare('SELECT ' + perfilSql + ' FROM usuarios WHERE id=?').get(Number(payload.sub))
    exigir(req.usuario, 401, 'NAO_AUTENTICADO', 'Usuário do token indisponível.')
    next()
  }

  function perfis(...permitidos) {
    return (req, _, next) => {
      exigir(permitidos.includes(req.usuario.perfil), 403, 'SEM_PERMISSAO', 'Perfil sem permissão.')
      next()
    }
  }

  app.post('/usuarios', async (req, res) => {
    const nome = typeof req.body?.nome === 'string' ? req.body.nome.trim() : ''
    const { email, senha } = credenciais(req.body)
    validar(nome.length >= 2 && nome.length <= 100, 'Informe nome de 2 a 100 caracteres.')
    validar(req.body.perfil === undefined && req.body.unidadeId === undefined, 'Cadastro público cria apenas clientes.')
    const hash = await hashSenha(senha)
    const registro = db.prepare(`
      INSERT INTO usuarios(nome,email,senha_hash,perfil) VALUES (?,?,?,'CLIENTE')
      ON CONFLICT(email) DO NOTHING RETURNING ${perfilSql}
    `).get(nome, email, hash)
    exigir(registro, 409, 'EMAIL_CADASTRADO', 'E-mail já cadastrado.')
    res.status(201).json(registro)
  })

  app.post('/auth/login', async (req, res) => {
    const { email, senha } = credenciais(req.body, false)
    const registro = porEmail.get(email)
    exigir(await verificarSenha(senha, registro?.senha_hash), 401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.')
    const { senha_hash, ...usuario } = registro
    const accessToken = jwt.sign({}, segredo, { algorithm: 'HS256', issuer: emissor, subject: String(usuario.id), expiresIn: '1h' })
    res.json({ accessToken, tokenType: 'Bearer', expiresIn: 3600, usuario })
  })

  app.get('/produtos', (req, res) => listar(res, req, db, 'SELECT id,nome FROM produtos ORDER BY id'))
  app.get('/produtos/:id', (req, res) => {
    const produto = db.prepare('SELECT id,nome FROM produtos WHERE id=?').get(idDaRota(req))
    exigir(produto, 404, 'PRODUTO_INEXISTENTE', 'Produto inexistente.')
    res.json(produto)
  })
  app.post('/produtos', autenticar, perfis('GERENTE'), (req, res) => {
    const nome = typeof req.body?.nome === 'string' ? req.body.nome.trim() : ''
    validar(nome.length >= 2 && nome.length <= 100, 'Informe nome de 2 a 100 caracteres.')
    const produto = db.prepare('INSERT INTO produtos(nome) VALUES (?) RETURNING id,nome').get(nome)
    res.status(201).location('/produtos/' + produto.id).json(produto)
  })

  app.get('/unidades', (req, res) => listar(res, req, db, 'SELECT id,nome FROM unidades ORDER BY id'))
  app.get('/unidades/:id/cardapio', (req, res) => {
    const id = idDaRota(req)
    exigir(db.prepare('SELECT 1 FROM unidades WHERE id=?').get(id), 404, 'UNIDADE_INEXISTENTE', 'Unidade inexistente.')
    listar(res, req, db, `
      SELECT p.id produtoId,p.nome,e.preco_centavos precoCentavos,(e.saldo>0) disponivel
      FROM estoque e JOIN produtos p ON p.id=e.produto_id WHERE e.unidade_id=? ORDER BY p.id
    `, id)
  })

  const gerente = [autenticar, perfis('GERENTE'), (req, _, next) => {
    exigir(req.usuario.unidadeId === idDaRota(req), 403, 'SEM_PERMISSAO', 'Unidade fora do escopo.')
    next()
  }]
  app.post('/unidades/:id/cardapio', ...gerente, (req, res) => {
    const { produtoId, precoCentavos } = req.body ?? {}
    res.status(201).json(servico.vincularProduto(req.usuario, idDaRota(req), produtoId, precoCentavos))
  })
  app.get('/unidades/:id/estoque/movimentos', ...gerente, (req, res) => listar(res, req, db, `
    SELECT id, produto_id produtoId, quantidade, motivo, pedido_id pedidoId,
           usuario_id usuarioId, criado_em criadoEm FROM movimentos WHERE unidade_id=? ORDER BY id DESC
  `, idDaRota(req)))
  app.get('/unidades/:id/estoque', ...gerente, (req, res) => listar(res, req, db,
    'SELECT produto_id produtoId,saldo,preco_centavos precoCentavos FROM estoque WHERE unidade_id=? ORDER BY produto_id', idDaRota(req)))
  app.post('/unidades/:id/estoque/movimentos', ...gerente, (req, res) => {
    const { produtoId, quantidade } = req.body ?? {}
    res.status(201).json(servico.movimentar(req.usuario, idDaRota(req), produtoId, quantidade))
  })
  app.get('/unidades/:id/auditoria', ...gerente, (req, res) => listar(res, req, db,
    'SELECT id,usuario_id usuarioId,acao,recurso_id recursoId,criado_em criadoEm FROM auditoria WHERE unidade_id=? ORDER BY id DESC', idDaRota(req)))

  const cliente = [autenticar, perfis('CLIENTE')]
  app.get('/fidelidade', ...cliente, (req, res) => res.json(programa.consultar(req.usuario.id)))
  app.put('/fidelidade/consentimento', ...cliente, (req, res) =>
    res.json(programa.consentir(req.usuario.id, req.body ?? {})))
  app.get('/fidelidade/extrato', ...cliente, (req, res) =>
    res.json(programa.extrato(req.usuario.id, paginacao(req))))

  app.post('/pedidos', autenticar, perfis(...publica), (req, res) =>
    res.status(201).json(servico.criar(req.usuario, req.body ?? {})))
  app.get('/pedidos', autenticar, (req, res) =>
    res.json(servico.listar(req.usuario, req.query, paginacao(req))))
  app.get('/pedidos/:id', autenticar, (req, res) =>
    res.json(servico.consultar(req.usuario, idDaRota(req))))
  app.post('/pedidos/:id/pagamentos', autenticar, perfis(...publica), (req, res) => {
    const { criado, pagamento } = servico.pagar(req.usuario, idDaRota(req), req.get('Idempotency-Key'), req.body?.resultado)
    res.status(criado ? 201 : 200).json(pagamento)
  })
  app.patch('/pedidos/:id/status', autenticar, perfis('COZINHA', 'ATENDENTE'), (req, res) =>
    res.json(servico.atualizar(req.usuario, idDaRota(req), req.body?.status)))
  app.post('/pedidos/:id/cancelamento', autenticar, perfis(...publica), (req, res) =>
    res.json(servico.cancelar(req.usuario, idDaRota(req))))

  app.use((_, __, next) => next(new Falha(404, 'ROTA_INEXISTENTE', 'Rota inexistente.')))
  app.use((erro, _, res, next) => {
    if (res.headersSent) return next(erro)
    if (erro.status === 401) res.set('WWW-Authenticate', 'Bearer')
    if (erro instanceof Falha) return enviarErro(res, erro.status, erro.codigo, erro.message)
    if (erro.type === 'entity.parse.failed') return enviarErro(res, 400, 'JSON_INVALIDO', 'JSON malformado.')
    if (erro.type === 'entity.too.large') return enviarErro(res, 413, 'CORPO_EXCEDIDO', 'Corpo acima do limite.')
    if (erro instanceof URIError) return enviarErro(res, 400, 'URI_INVALIDA', 'URI inválida.')
    if (erro.errcode === 5) return enviarErro(res, 503, 'BANCO_OCUPADO', 'Banco ocupado. Tente novamente.')
    console.error('Falha interna:', erro.name, erro.code)
    enviarErro(res, 500, 'ERRO_INTERNO', 'Erro interno.')
  })
  return app
}

function enviarErro(res, status, codigo, mensagem) {
  return res.status(status).json({ erro: { codigo, mensagem } })
}

function credenciais(body, cadastro = true) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const senha = body?.senha
  validar(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Informe um e-mail válido.')
  validar(typeof senha === 'string' && senha.length >= (cadastro ? 8 : 1) && senha.length <= 128, 'Comprimento de senha inválido.')
  return { email, senha }
}

function idDaRota(req) {
  validar(/^\d+$/.test(req.params.id) && idValido(Number(req.params.id)), 'ID inválido.')
  return Number(req.params.id)
}

function paginacao(req) {
  const { page = '1', limit = '10' } = req.query
  validar(typeof page === 'string' && /^\d+$/.test(page) && idValido(Number(page)) && Number(page) <= 1000000, 'page inválida.')
  validar(typeof limit === 'string' && /^\d+$/.test(limit) && idValido(Number(limit)) && Number(limit) <= 100, 'limit deve estar entre 1 e 100.')
  return { page: Number(page), limit: Number(limit), offset: (Number(page) - 1) * Number(limit) }
}

function listar(res, req, db, sql, ...params) {
  const { page, limit, offset } = paginacao(req)
  res.json({ dados: db.prepare(sql + ' LIMIT ? OFFSET ?').all(...params, limit, offset), page, limit })
}
