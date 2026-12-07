import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function abrirBanco(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
  return db
}

export function transacao(db, executar) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const resultado = executar()
    db.exec('COMMIT')
    return resultado
  } catch (erro) {
    db.exec('ROLLBACK')
    throw erro
  }
}

export function migrar(db) {
  const pasta = new URL('../../migrations/', import.meta.url)
  transacao(db, () => {
    db.exec('CREATE TABLE IF NOT EXISTS migrations (nome TEXT PRIMARY KEY)')
    for (const nome of readdirSync(pasta).filter(nome => nome.endsWith('.sql')).sort()) {
      if (db.prepare('SELECT 1 FROM migrations WHERE nome=?').get(nome)) continue
      db.exec(readFileSync(new URL(nome, pasta), 'utf8'))
      db.prepare('INSERT INTO migrations VALUES (?)').run(nome)
    }
  })
}
