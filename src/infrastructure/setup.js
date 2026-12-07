import { abrirBanco, migrar, transacao } from './db.js'
import { hashSenha } from './senhas.js'

const db = abrirBanco(process.env.DB_PATH || 'data/raizes.sqlite')
try {
  migrar(db)
  if (process.argv.includes('--seed')) {
    const hash = await hashSenha('RaizesDemo2026!')
    transacao(db, () => {
      db.exec(`
        INSERT OR IGNORE INTO unidades VALUES (1,'Recife Centro'),(2,'Olinda');
        INSERT OR IGNORE INTO produtos VALUES (1,'Tapioca de queijo'),(2,'Suco de cajá'),(3,'Bolo de rolo');
        INSERT OR IGNORE INTO estoque VALUES (1,1,50,1500),(1,2,50,800),(1,3,1,1200),(2,1,40,1600);
      `)
      const inserir = db.prepare('INSERT OR IGNORE INTO usuarios(nome,email,senha_hash,perfil,unidade_id) VALUES (?,?,?,?,?)')
      for (const perfil of ['CLIENTE', 'ATENDENTE', 'COZINHA', 'GERENTE']) {
        inserir.run(perfil, perfil.toLowerCase() + '@raizes.example', hash, perfil, perfil === 'CLIENTE' ? null : 1)
      }
    })
  }
} finally {
  db.close()
}
