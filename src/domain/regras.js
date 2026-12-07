export const canais = ['APP', 'TOTEM', 'BALCAO', 'PICKUP', 'WEB']
export const transicoes = { PAGO: 'EM_PREPARO', EM_PREPARO: 'PRONTO', PRONTO: 'ENTREGUE' }
export const estados = ['AGUARDANDO_PAGAMENTO', ...Object.keys(transicoes), 'ENTREGUE', 'CANCELADO']

export class Falha extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem)
    this.status = status
    this.codigo = codigo
  }
}

export function validar(ok, mensagem) {
  if (!ok) throw new Falha(422, 'DADOS_INVALIDOS', mensagem)
}

export function exigir(ok, status, codigo, mensagem) {
  if (!ok) throw new Falha(status, codigo, mensagem)
}
