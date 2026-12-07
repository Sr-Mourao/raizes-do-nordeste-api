import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { criarApp } from '../src/api/app.js'
import { abrirBanco } from '../src/infrastructure/db.js'

test('reserva atômica, escopo, concorrência e idempotência do Fluxo A', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'raizes-'))
  const caminho = join(pasta, 'teste.sqlite')
  execFileSync(process.execPath, ['src/infrastructure/setup.js', '--seed'], {
    env: { ...process.env, DB_PATH: caminho }
  })
  const db = abrirBanco(caminho)
  const segredo = 'segredo exclusivo do teste local de integração'
  // Duas instâncias independentes compartilham o mesmo arquivo SQLite.
  const db2 = abrirBanco(caminho)
  const servidor = criarApp(db, segredo).listen(0, '127.0.0.1')
  const servidor2 = criarApp(db2, segredo).listen(0, '127.0.0.1')
  t.after(async () => {
    await Promise.all([servidor, servidor2].map(s => new Promise(resolve => s.close(resolve))))
    db.close()
    db2.close()
    rmSync(pasta, { recursive: true, force: true })
  })
  await Promise.all([servidor, servidor2].map(s => new Promise(resolve => s.once('listening', resolve))))
  async function chamar(path, { metodo = 'GET', token, body, chave, destino = servidor } = {}) {
    const headers = {}
    if (token) headers.Authorization = 'Bearer ' + token
    if (body) headers['Content-Type'] = 'application/json'
    if (chave) headers['Idempotency-Key'] = chave
    const resposta = await fetch('http://127.0.0.1:' + destino.address().port + path, {
      method: metodo, headers, body: body && JSON.stringify(body)
    })
    return { status: resposta.status, dados: await resposta.json() }
  }

  const login = await chamar('/auth/login', { metodo: 'POST', body: {
    email: 'cliente@raizes.example', senha: 'RaizesDemo2026!'
  } })
  assert.equal(login.status, 200)
  const token = login.dados.accessToken
  const criar = (itens, destino) => chamar('/pedidos', { metodo: 'POST', token, destino, body: {
    unidadeId: 1, canalPedido: 'APP', itens
  } })
  const saldo = produto => db.prepare('SELECT saldo FROM estoque WHERE unidade_id=1 AND produto_id=?').get(produto).saldo
  const contar = tabela => db.prepare('SELECT count(*) total FROM ' + tabela).get().total
  assert.equal((await chamar('/pedidos')).status, 401)
  assert.equal((await chamar('/unidades/1/estoque', { token })).status, 403)

  const rejeitado = await criar([{ produtoId: 1, quantidade: 1 }, { produtoId: 3, quantidade: 2 }])
  assert.equal(rejeitado.status, 409)
  assert.equal(saldo(1), 50)
  assert.equal(contar('pedidos'), 0)
  assert.equal(contar('movimentos'), 0)

  const pedidos = await Promise.all([criar([{ produtoId: 3, quantidade: 1 }]),
    criar([{ produtoId: 3, quantidade: 1 }], servidor2)])
  assert.deepEqual(pedidos.map(x => x.status).sort(), [201, 409])
  assert.equal(saldo(3), 0)
  const id = pedidos.find(x => x.status === 201).dados.id
  const cancelar = () => chamar('/pedidos/' + id + '/cancelamento', { metodo: 'POST', token })
  assert.equal((await cancelar()).dados.status, 'CANCELADO')
  assert.equal((await cancelar()).dados.status, 'CANCELADO')
  assert.equal(saldo(3), 1)
  assert.equal(contar('movimentos'), 2)

  const outro = await criar([{ produtoId: 3, quantidade: 1 }])
  const pagar = (chave, resultado) => chamar('/pedidos/' + outro.dados.id + '/pagamentos', {
    metodo: 'POST', token, chave, body: { resultado }
  })
  assert.equal((await pagar('recusa', 'RECUSADO')).dados.statusPedidoAposTentativa, 'AGUARDANDO_PAGAMENTO')
  const aprovado = await pagar('aprova', 'APROVADO')
  const repetido = await pagar('aprova', 'APROVADO')
  assert.equal(aprovado.status, 201)
  assert.equal(repetido.status, 200)
  assert.deepEqual(aprovado.dados, repetido.dados)
  assert.equal((await pagar('aprova', 'RECUSADO')).status, 409)
  assert.equal((await pagar('nova', 'APROVADO')).status, 409)
  assert.equal(contar('pagamentos'), 2)
})
