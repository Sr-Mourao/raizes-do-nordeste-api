import { criarApp } from './api/app.js'
import { abrirBanco, migrar } from './infrastructure/db.js'

const db = abrirBanco(process.env.DB_PATH || 'data/raizes.sqlite')
migrar(db)
const host = process.env.HOST || 'localhost'
const port = Number(process.env.PORT || 3000)
const server = criarApp(db, process.env.JWT_SECRET).listen(port, host, () => {
  console.log('Swagger: http://' + host + ':' + server.address().port + '/docs')
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()))
}
