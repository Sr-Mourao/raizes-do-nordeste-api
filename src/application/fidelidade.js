import { exigir, validar } from '../domain/regras.js'
import { transacao } from '../infrastructure/db.js'

const versaoTermo = '1'
const finalidade = 'Usar seu identificador e os valores dos seus pedidos para calcular pontos e registrar resgates.'
const custoResgate = 10
const descontoCentavos = 500

export function fidelidade(db) {
  const ultimoConsentimento = db.prepare(`
    SELECT consentido, versao_termo versaoTermo, registrado_em registradoEm
    FROM consentimentos_fidelidade WHERE cliente_id=? ORDER BY id DESC LIMIT 1
  `)
  const consultarSaldo = db.prepare('SELECT COALESCE(sum(pontos),0) saldo FROM pontos_fidelidade WHERE cliente_id=?')
  const lancar = db.prepare('INSERT INTO pontos_fidelidade(cliente_id,pedido_id,tipo,pontos) VALUES (?,?,?,?)')
  const ativo = cliente => {
    const registro = ultimoConsentimento.get(cliente)
    return registro?.consentido === 1 && registro.versaoTermo === versaoTermo
  }

  function consultar(cliente) {
    const registro = ultimoConsentimento.get(cliente)
    return {
      ativo: ativo(cliente), saldo: consultarSaldo.get(cliente).saldo,
      termo: { versao: versaoTermo, finalidade },
      consentimento: registro ? { ...registro, consentido: Boolean(registro.consentido) } : null,
      regra: { pontosPorRealCompleto: 1, custoResgate, descontoCentavos }
    }
  }

  return {
    consultar,
    consentir(cliente, { consentido, versao }) {
      validar(typeof consentido === 'boolean', 'Informe consentido como true ou false.')
      validar(!consentido || versao === versaoTermo, 'Informe a versão atual do termo para aderir.')
      return transacao(db, () => {
        const anterior = ultimoConsentimento.get(cliente)
        if (anterior?.consentido !== Number(consentido) || anterior.versaoTermo !== versaoTermo) {
          db.prepare('INSERT INTO consentimentos_fidelidade(cliente_id,consentido,versao_termo) VALUES (?,?,?)')
            .run(cliente, Number(consentido), versaoTermo)
        }
        return consultar(cliente)
      })
    },
    extrato(cliente, { page, limit, offset }) {
      const dados = db.prepare(`
        SELECT id,pedido_id pedidoId,tipo,pontos,criado_em criadoEm FROM pontos_fidelidade
        WHERE cliente_id=? ORDER BY id DESC LIMIT ? OFFSET ?
      `).all(cliente, limit, offset)
      return { dados, page, limit }
    },
    calcularDesconto(cliente, subtotal) {
      exigir(ativo(cliente), 409, 'FIDELIDADE_INATIVA', 'É necessário aderir ao programa de fidelidade.')
      exigir(consultarSaldo.get(cliente).saldo >= custoResgate, 409, 'PONTOS_INSUFICIENTES', 'Saldo de pontos insuficiente.')
      exigir(subtotal > descontoCentavos, 409, 'PEDIDO_ABAIXO_DO_MINIMO', 'O subtotal deve ser maior que o desconto.')
      return descontoCentavos
    },
    resgatar(cliente, pedido) {
      lancar.run(cliente, pedido, 'RESGATE', -custoResgate)
    },
    creditar(cliente, pedido, total) {
      const pontos = Math.floor(total / 100)
      if (pontos > 0 && ativo(cliente)) lancar.run(cliente, pedido, 'CREDITO', pontos)
    },
    estornar(cliente, pedido) {
      const resgate = db.prepare("SELECT pontos FROM pontos_fidelidade WHERE pedido_id=? AND tipo='RESGATE'").get(pedido)
      if (resgate) lancar.run(cliente, pedido, 'ESTORNO', -resgate.pontos)
    }
  }
}
