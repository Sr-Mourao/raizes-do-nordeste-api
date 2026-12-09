// O cenário é explícito para que a demonstração seja reproduzível.
export function solicitarPagamentoMock({ pedidoId, valorCentavos, cenario }) {
  return {
    pedidoId,
    valorCentavos,
    resultado: cenario,
    mensagem: cenario === 'APROVADO' ? 'Pagamento simulado aprovado.' : 'Pagamento simulado recusado.'
  }
}
