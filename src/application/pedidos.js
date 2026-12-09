import { canais, estados, exigir, transicoes, validar } from '../domain/regras.js'
import { transacao } from '../infrastructure/db.js'

export const idValido = id => Number.isSafeInteger(id) && id > 0

export function pedidos(db, solicitarPagamento, fidelidade) {
  const buscar = db.prepare(`
    SELECT id, unidade_id unidadeId, cliente_id clienteId, canal canalPedido,
           status, total_centavos totalCentavos, desconto_fidelidade_centavos descontoFidelidadeCentavos, criado_em criadoEm
    FROM pedidos WHERE id=?
  `)
  const itens = db.prepare('SELECT produto_id produtoId, quantidade, preco_centavos precoCentavos FROM itens WHERE pedido_id=?')
  const saldo = db.prepare('SELECT saldo, preco_centavos precoCentavos FROM estoque WHERE unidade_id=? AND produto_id=?')
  const alterarSaldo = db.prepare('UPDATE estoque SET saldo=saldo+? WHERE unidade_id=? AND produto_id=?')
  const registrarMovimento = db.prepare('INSERT INTO movimentos(unidade_id,produto_id,quantidade,motivo,pedido_id,usuario_id) VALUES (?,?,?,?,?,?)')

  function auditar(usuario, unidade, acao, recurso) {
    db.prepare('INSERT INTO auditoria(unidade_id,usuario_id,acao,recurso_id) VALUES (?,?,?,?)')
      .run(unidade, usuario.id, acao, recurso)
  }

  function consultar(usuario, id) {
    const pedido = buscar.get(id)
    exigir(pedido, 404, 'PEDIDO_INEXISTENTE', 'Pedido inexistente.')
    const permitido = usuario.perfil === 'CLIENTE' ? pedido.clienteId === usuario.id : pedido.unidadeId === usuario.unidadeId
    exigir(permitido, 403, 'SEM_PERMISSAO', 'Pedido fora do escopo do usuário.')
    return { ...pedido, itens: itens.all(id) }
  }

  function mover(usuario, unidade, produto, quantidade, motivo, pedidoId = null) {
    const estoque = saldo.get(unidade, produto)
    exigir(estoque, 404, 'PRODUTO_INEXISTENTE', 'Produto indisponível no catálogo da unidade.')
    exigir(estoque.saldo + quantidade >= 0, 409, 'ESTOQUE_INSUFICIENTE', 'Saldo insuficiente na unidade.')
    alterarSaldo.run(quantidade, unidade, produto)
    const { lastInsertRowid: id } = registrarMovimento.run(unidade, produto, quantidade, motivo, pedidoId, usuario.id)
    return { id, unidadeId: unidade, produtoId: produto, quantidade, saldo: estoque.saldo + quantidade }
  }

  return {
    criar(usuario, body) {
      const { unidadeId, canalPedido, itens: entrada, resgatarFidelidade = false } = body
      validar(typeof resgatarFidelidade === 'boolean', 'Informe resgatarFidelidade como true ou false.')
      exigir(!resgatarFidelidade || usuario.perfil === 'CLIENTE', 403, 'SEM_PERMISSAO', 'Somente o cliente pode resgatar seus pontos.')
      validar(idValido(unidadeId), 'unidadeId deve ser um inteiro positivo.')
      validar(canais.includes(canalPedido), 'canalPedido deve ser APP, TOTEM, BALCAO, PICKUP ou WEB.')
      validar(Array.isArray(entrada) && entrada.length > 0 && entrada.length <= 50, 'Informe de 1 a 50 itens.')
      validar(entrada.every(item => idValido(item?.produtoId) && idValido(item?.quantidade) && item.quantidade <= 10000), 'Informe produtoId e quantidade válidos.')
      validar(new Set(entrada.map(item => item.produtoId)).size === entrada.length, 'Informe cada produto apenas uma vez.')
      const clienteId = usuario.perfil === 'CLIENTE' ? usuario.id : body.clienteId
      validar(idValido(clienteId), 'clienteId deve ser informado pelo atendente.')
      exigir(usuario.perfil === 'CLIENTE' || usuario.unidadeId === unidadeId, 403, 'SEM_PERMISSAO', 'Unidade fora do escopo.')
      return transacao(db, () => {
        exigir(db.prepare('SELECT 1 FROM unidades WHERE id=?').get(unidadeId), 404, 'UNIDADE_INEXISTENTE', 'Unidade inexistente.')
        exigir(db.prepare("SELECT 1 FROM usuarios WHERE id=? AND perfil='CLIENTE'").get(clienteId), 404, 'CLIENTE_INEXISTENTE', 'Cliente inexistente.')
        const precificados = entrada.map(item => {
          const estoque = saldo.get(unidadeId, item.produtoId)
          exigir(estoque, 404, 'PRODUTO_INEXISTENTE', 'Produto indisponível no catálogo da unidade.')
          return { ...item, precoCentavos: estoque.precoCentavos }
        })
        const subtotal = precificados.reduce((soma, item) => soma + item.precoCentavos * item.quantidade, 0)
        const desconto = resgatarFidelidade ? fidelidade.calcularDesconto(clienteId, subtotal) : 0
        const { lastInsertRowid: id } = db.prepare(`
          INSERT INTO pedidos(unidade_id,cliente_id,canal,status,total_centavos,desconto_fidelidade_centavos)
          VALUES (?,?,?,'AGUARDANDO_PAGAMENTO',?,?)
        `).run(unidadeId, clienteId, canalPedido, subtotal - desconto, desconto)
        if (resgatarFidelidade) fidelidade.resgatar(clienteId, id)
        const inserir = db.prepare('INSERT INTO itens VALUES (?,?,?,?)')
        for (const item of precificados) {
          mover(usuario, unidadeId, item.produtoId, -item.quantidade, 'RESERVA', id)
          inserir.run(id, item.produtoId, item.quantidade, item.precoCentavos)
        }
        auditar(usuario, unidadeId, 'PEDIDO_CRIADO', id)
        return consultar(usuario, id)
      })
    },
    consultar,
    listar(usuario, { canalPedido, status }, { page, limit, offset }) {
      validar(canalPedido === undefined || canais.includes(canalPedido), 'canalPedido inválido.')
      validar(status === undefined || estados.includes(status), 'status inválido.')
      const coluna = usuario.perfil === 'CLIENTE' ? 'cliente_id' : 'unidade_id'
      const escopo = usuario.perfil === 'CLIENTE' ? usuario.id : usuario.unidadeId
      const rows = db.prepare(`
        SELECT id, unidade_id unidadeId, cliente_id clienteId, canal canalPedido, status, total_centavos totalCentavos,
               desconto_fidelidade_centavos descontoFidelidadeCentavos
        FROM pedidos WHERE ${coluna}=? AND (? IS NULL OR canal=?) AND (? IS NULL OR status=?)
        ORDER BY id DESC LIMIT ? OFFSET ?
      `).all(escopo, canalPedido ?? null, canalPedido ?? null, status ?? null, status ?? null, limit, offset)
      return { dados: rows, page, limit }
    },
    pagar(usuario, id, chave, resultado) {
      validar(typeof chave === 'string' && /^[\w.-]{1,100}$/.test(chave), 'Informe Idempotency-Key com 1 a 100 caracteres válidos.')
      validar(['APROVADO', 'RECUSADO'].includes(resultado), 'Informe resultado APROVADO ou RECUSADO.')
      return transacao(db, () => {
        const pedido = consultar(usuario, id)
        const anterior = db.prepare(`
          SELECT id, resultado, valor_centavos valorCentavos FROM pagamentos WHERE pedido_id=? AND chave=?
        `).get(id, chave)
        if (anterior) {
          exigir(anterior.resultado === resultado, 409, 'CHAVE_REUTILIZADA', 'A chave já foi usada com outro resultado.')
          return { criado: false, pagamento: respostaPagamento(id, anterior) }
        }
        exigir(pedido.status === 'AGUARDANDO_PAGAMENTO', 409, 'ESTADO_INVALIDO', 'Pedido não aguarda pagamento.')
        const tentativa = solicitarPagamento({ pedidoId: id, valorCentavos: pedido.totalCentavos, cenario: resultado })
        const { lastInsertRowid } = db.prepare('INSERT INTO pagamentos(pedido_id,chave,resultado,valor_centavos) VALUES (?,?,?,?)')
          .run(id, chave, tentativa.resultado, tentativa.valorCentavos)
        if (tentativa.resultado === 'APROVADO') db.prepare("UPDATE pedidos SET status='PAGO' WHERE id=?").run(id)
        auditar(usuario, pedido.unidadeId, 'PAGAMENTO_' + tentativa.resultado, id)
        return { criado: true, pagamento: respostaPagamento(id, { ...tentativa, id: lastInsertRowid }) }
      })
    },
    atualizar(usuario, id, status) {
      validar(['EM_PREPARO', 'PRONTO', 'ENTREGUE'].includes(status), 'Informe EM_PREPARO, PRONTO ou ENTREGUE.')
      exigir(status === 'ENTREGUE' ? usuario.perfil === 'ATENDENTE' : usuario.perfil === 'COZINHA',
        403, 'SEM_PERMISSAO', 'Perfil sem permissão para esta etapa.')
      return transacao(db, () => {
        const pedido = consultar(usuario, id)
        exigir(transicoes[pedido.status] === status, 409, 'ESTADO_INVALIDO', 'Transição de status inválida.')
        db.prepare('UPDATE pedidos SET status=? WHERE id=?').run(status, id)
        if (status === 'ENTREGUE') fidelidade.creditar(pedido.clienteId, id, pedido.totalCentavos)
        auditar(usuario, pedido.unidadeId, 'PEDIDO_' + status, id)
        return { ...pedido, status }
      })
    },
    cancelar(usuario, id) {
      return transacao(db, () => {
        const pedido = consultar(usuario, id)
        if (pedido.status === 'CANCELADO') return pedido
        exigir(pedido.status === 'AGUARDANDO_PAGAMENTO', 409, 'ESTADO_INVALIDO', 'Apenas pedidos aguardando pagamento podem ser cancelados.')
        for (const item of pedido.itens) mover(usuario, pedido.unidadeId, item.produtoId, item.quantidade, 'CANCELAMENTO', id)
        db.prepare("UPDATE pedidos SET status='CANCELADO' WHERE id=?").run(id)
        fidelidade.estornar(pedido.clienteId, id)
        auditar(usuario, pedido.unidadeId, 'PEDIDO_CANCELADO', id)
        return { ...pedido, status: 'CANCELADO' }
      })
    },
    vincularProduto(usuario, unidade, produtoId, precoCentavos) {
      validar(idValido(produtoId) && idValido(precoCentavos) && precoCentavos <= 100000000,
        'Informe produtoId e preço em centavos entre 1 e 100000000.')
      return transacao(db, () => {
        exigir(db.prepare('SELECT 1 FROM produtos WHERE id=?').get(produtoId),
          404, 'PRODUTO_INEXISTENTE', 'Produto inexistente.')
        const registro = db.prepare(`
          INSERT INTO estoque(unidade_id,produto_id,saldo,preco_centavos) VALUES (?,?,0,?)
          ON CONFLICT(unidade_id,produto_id) DO NOTHING
          RETURNING unidade_id unidadeId, produto_id produtoId, saldo, preco_centavos precoCentavos
        `).get(unidade, produtoId, precoCentavos)
        exigir(registro, 409, 'PRODUTO_JA_VINCULADO', 'Produto já vinculado ao cardápio da unidade.')
        auditar(usuario, unidade, 'PRODUTO_VINCULADO', produtoId)
        return registro
      })
    },
    movimentar(usuario, unidade, produto, quantidade) {
      validar(idValido(produto) && Number.isSafeInteger(quantidade) && quantidade !== 0 && Math.abs(quantidade) <= 10000,
        'Informe produtoId e quantidade inteira entre -10000 e 10000, diferente de zero.')
      return transacao(db, () => {
        const movimento = mover(usuario, unidade, produto, quantidade, 'AJUSTE')
        auditar(usuario, unidade, 'ESTOQUE_AJUSTADO', movimento.id)
        return movimento
      })
    }
  }
}

function respostaPagamento(pedidoId, tentativa) {
  const aprovado = tentativa.resultado === 'APROVADO'
  return {
    ...tentativa, pedidoId, statusPedidoAposTentativa: aprovado ? 'PAGO' : 'AGUARDANDO_PAGAMENTO',
    mensagem: aprovado ? 'Pagamento simulado aprovado.' : 'Pagamento simulado recusado.'
  }
}
