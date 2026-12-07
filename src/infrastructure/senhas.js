import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derivar = promisify(scrypt)

export async function hashSenha(senha) {
  const sal = randomBytes(16).toString('hex')
  return sal + ':' + (await derivar(senha, sal, 64)).toString('hex')
}

export async function verificarSenha(senha, hash) {
  // O custo da derivação também se aplica a e-mails desconhecidos.
  const [sal, valor] = (hash ?? ('0'.repeat(32) + ':' + '0'.repeat(128))).split(':')
  const calculado = await derivar(senha, sal, 64)
  return timingSafeEqual(calculado, Buffer.from(valor, 'hex')) && Boolean(hash)
}
