CREATE TABLE unidades (id INTEGER PRIMARY KEY, nome TEXT NOT NULL);
CREATE TABLE usuarios (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL, perfil TEXT NOT NULL, unidade_id INTEGER REFERENCES unidades(id),
  CHECK ((perfil='CLIENTE' AND unidade_id IS NULL) OR
         (perfil IN ('ATENDENTE','COZINHA','GERENTE') AND unidade_id IS NOT NULL))
);
CREATE TABLE produtos (id INTEGER PRIMARY KEY, nome TEXT NOT NULL);
CREATE TABLE estoque (
  unidade_id INTEGER REFERENCES unidades(id), produto_id INTEGER REFERENCES produtos(id),
  saldo INTEGER NOT NULL CHECK(saldo>=0), preco_centavos INTEGER NOT NULL CHECK(preco_centavos>0),
  PRIMARY KEY (unidade_id, produto_id)
) WITHOUT ROWID;
CREATE TABLE pedidos (
  id INTEGER PRIMARY KEY, unidade_id INTEGER NOT NULL REFERENCES unidades(id),
  cliente_id INTEGER NOT NULL REFERENCES usuarios(id), canal TEXT NOT NULL
    CHECK(canal IN ('APP','TOTEM','BALCAO','PICKUP','WEB')),
  status TEXT NOT NULL CHECK(status IN ('AGUARDANDO_PAGAMENTO','PAGO','EM_PREPARO','PRONTO','ENTREGUE','CANCELADO')),
  total_centavos INTEGER NOT NULL CHECK(total_centavos>0),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX pedidos_cliente ON pedidos(cliente_id,id);
CREATE INDEX pedidos_unidade ON pedidos(unidade_id,id);
CREATE TABLE itens (
  pedido_id INTEGER REFERENCES pedidos(id), produto_id INTEGER REFERENCES produtos(id),
  quantidade INTEGER NOT NULL CHECK(quantidade>0), preco_centavos INTEGER NOT NULL CHECK(preco_centavos>0),
  PRIMARY KEY(pedido_id,produto_id)
) WITHOUT ROWID;
CREATE TABLE pagamentos (
  id INTEGER PRIMARY KEY, pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  chave TEXT NOT NULL, resultado TEXT NOT NULL CHECK(resultado IN ('APROVADO','RECUSADO')),
  valor_centavos INTEGER NOT NULL, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(pedido_id,chave)
);
CREATE UNIQUE INDEX pagamento_aprovado ON pagamentos(pedido_id) WHERE resultado='APROVADO';
CREATE TABLE movimentos (
  id INTEGER PRIMARY KEY, unidade_id INTEGER NOT NULL, produto_id INTEGER NOT NULL,
  quantidade INTEGER NOT NULL CHECK(quantidade<>0), motivo TEXT NOT NULL,
  pedido_id INTEGER REFERENCES pedidos(id), usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(unidade_id,produto_id) REFERENCES estoque(unidade_id,produto_id)
);
CREATE TABLE auditoria (
  id INTEGER PRIMARY KEY, unidade_id INTEGER REFERENCES unidades(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  acao TEXT NOT NULL, recurso_id INTEGER NOT NULL, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX auditoria_unidade ON auditoria(unidade_id,id);
