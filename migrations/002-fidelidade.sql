CREATE TABLE consentimentos_fidelidade (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES usuarios(id),
  consentido INTEGER NOT NULL CHECK(consentido IN (0,1)),
  versao_termo TEXT NOT NULL,
  registrado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX consentimentos_fidelidade_cliente ON consentimentos_fidelidade(cliente_id,id);

CREATE TABLE pontos_fidelidade (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES usuarios(id),
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  tipo TEXT NOT NULL CHECK(tipo IN ('CREDITO','RESGATE','ESTORNO')),
  pontos INTEGER NOT NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((tipo='RESGATE' AND pontos<0) OR (tipo IN ('CREDITO','ESTORNO') AND pontos>0)),
  UNIQUE(pedido_id,tipo)
);
CREATE INDEX pontos_fidelidade_cliente ON pontos_fidelidade(cliente_id,id);
ALTER TABLE pedidos ADD COLUMN desconto_fidelidade_centavos INTEGER NOT NULL DEFAULT 0
  CHECK(desconto_fidelidade_centavos>=0);
