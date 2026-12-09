# Raízes do Nordeste

API REST de uma rede de lanchonetes. O Fluxo A registra pedidos multicanal, reserva estoque na unidade, simula pagamento e controla o preparo e a entrega.

## Execução

Requer Node.js **22.13+ da série 22** e npm. O SQLite vem no Node pelo módulo `node:sqlite`. O arquivo de dados é criado localmente, sem serviço de banco separado.

```sh
npm ci
cp .env.example .env
node -p '"JWT_SECRET=" + require("node:crypto").randomBytes(32).toString("hex")' >> .env
npm run db:migrate
npm run db:seed
npm start
```

O último valor de `JWT_SECRET` no arquivo é o utilizado pelo Node. O seed preserva registros já existentes. Para começar com dados limpos, aponte `DB_PATH` para um novo arquivo antes de rodar migrations e seed. A API escuta por padrão em `localhost:3000`.

- Repositório público: [Sr-Mourao/raizes-do-nordeste-api](https://github.com/Sr-Mourao/raizes-do-nordeste-api).
- Swagger local: [http://localhost:3000/docs/](http://localhost:3000/docs/)
- Contrato: [OpenAPI versionado](docs/openapi.json) e [JSON servido pela API](http://localhost:3000/openapi.json).
- Coleção: [raizes.postman_collection.json](postman/raizes.postman_collection.json).
- Modelagem: [DER em PDF](docs/der.pdf) e [diagramas e decisões](docs/modelagem.md).

## Demonstração

Use os e-mails fictícios `cliente@raizes.example`, `atendente@raizes.example`, `cozinha@raizes.example` e `gerente@raizes.example`, todos com a senha local `RaizesDemo2026!`. A equipe está vinculada à unidade 1. Use o JWT retornado por `POST /auth/login` no botão **Authorize** do Swagger ou no cabeçalho `Authorization: Bearer <token>`. A coleção guarda os tokens e os IDs automaticamente.

1. Consulte o cardápio da unidade 1 e crie um pedido como cliente, com `unidadeId`, `canalPedido` e `itens`. O saldo é reservado e o total é calculado em centavos.
2. Registre `RECUSADO` para verificar a permanência em `AGUARDANDO_PAGAMENTO`. Use uma nova `Idempotency-Key` com `APROVADO` para avançar a `PAGO`.
3. Como cozinha, avance para `EM_PREPARO` e `PRONTO`. Como atendente, finalize em `ENTREGUE`. Como gerente, confira o evento na auditoria da unidade.

## Cadastro de produtos e estoque

Faça login como gerente. Use `POST /produtos` com `{"nome":"Cuscuz"}` e guarde o ID retornado. Em seguida, use `POST /unidades/1/cardapio` com `{"produtoId":4,"precoCentavos":900}`, substituindo 4 pelo ID. O vínculo começa com saldo zero.

Use `POST /unidades/1/estoque/movimentos` com `{"produtoId":4,"quantidade":3}` para registrar uma entrada. Uma quantidade negativa registra saída, desde que haja saldo. O gerente consulta o saldo em `GET /unidades/1/estoque` e o histórico em `GET /unidades/1/estoque/movimentos`.

## Fidelidade

O cliente consulta a finalidade, a versão do termo e o saldo em `GET /fidelidade`. Para aderir, envia `{"consentido":true,"versao":"1"}` em `PUT /fidelidade/consentimento`. Para revogar, envia `{"consentido":false}` na mesma rota.

Cada pedido entregue enquanto o consentimento está ativo rende **1 ponto por real inteiro pago**. Envie `"resgatarFidelidade":true` na criação do próprio pedido para usar **10 pontos** e ganhar **R$ 5 de desconto**, desde que o subtotal seja maior que o desconto. O total enviado ao pagamento mock já inclui o desconto. Cancelar antes da aprovação devolve os pontos uma vez. Consulte o extrato em `GET /fidelidade/extrato`.

A revogação interrompe novos créditos e resgates. O histórico e o saldo continuam consultáveis pelo próprio cliente, inclusive para conferir estornos.

## Testes

Com a API rodando, importe a coleção no Postman e execute todas as pastas na ordem. A variável `baseUrl` aponta por padrão para localhost na porta 3000. Também é possível rodar localmente com o Postman CLI.

```sh
postman collection run postman/raizes.postman_collection.json
npm test
```

A suíte Node cria um banco temporário e abre portas locais efêmeras. Ela confere rollback de reserva parcial, duas requisições disputando a última unidade, restauração única no cancelamento e idempotência do pagamento. A coleção foi executada com **53 requisições e 53 asserções aprovadas**, incluindo a pasta Fidelidade (T37–T53). Use um banco recém-populado para a execução completa, pois os saldos dos testes são persistidos.

| ID | Requisição na coleção | Contrato | Resultado |
| --- | --- | --- | --- |
| T01 | Autenticação / Cadastrar cliente | `POST /usuarios` | 201 |
| T02 | Autenticação / Login cliente | `POST /auth/login` | 200 |
| T03 | Autenticação / Login cozinha | `POST /auth/login` | 200 |
| T04 | Autenticação / Login atendente | `POST /auth/login` | 200 |
| T05 | Autenticação / Login gerente | `POST /auth/login` | 200 |
| T06 | Catálogo / Listar unidades | `GET /unidades?page=1&limit=1` | 200 |
| T07 | Catálogo / Consultar cardápio | `GET /unidades/1/cardapio` | 200 |
| T08 | Pedidos / Criar pedido TOTEM | `POST /pedidos` | 201 |
| T09 | Pedidos / Filtrar pedidos por canal e status | `GET /pedidos?canalPedido=TOTEM&status=AGUARDANDO_PAGAMENTO` | 200 |
| T10 | Pedidos / Consultar pedido | `GET /pedidos/{{pedido}}` | 200 |
| T11 | Pagamento e entrega / Recusar pagamento | `POST /pedidos/{{pedido}}/pagamentos` | 201 |
| T12 | Pagamento e entrega / Aprovar pagamento | `POST /pedidos/{{pedido}}/pagamentos` | 201 |
| T13 | Pagamento e entrega / Repetir aprovação | `POST /pedidos/{{pedido}}/pagamentos` | 200 |
| T14 | Pagamento e entrega / EM_PREPARO | `PATCH /pedidos/{{pedido}}/status` | 200 |
| T15 | Pagamento e entrega / PRONTO | `PATCH /pedidos/{{pedido}}/status` | 200 |
| T16 | Pagamento e entrega / ENTREGUE | `PATCH /pedidos/{{pedido}}/status` | 200 |
| T17 | Estoque e auditoria / Auditar entrega | `GET /unidades/1/auditoria` | 200 |
| T18 | Estoque e auditoria / Consultar saldo | `GET /unidades/1/estoque` | 200 |
| T19 | Estoque e auditoria / Registrar entrada | `POST /unidades/1/estoque/movimentos` | 201 |
| T20 | Erros / Sem token | `GET /pedidos` | 401 · `NAO_AUTENTICADO` |
| T21 | Erros / Cliente sem permissão no estoque | `GET /unidades/1/estoque` | 403 · `SEM_PERMISSAO` |
| T22 | Erros / Canal ausente | `POST /pedidos` | 422 · `DADOS_INVALIDOS` |
| T23 | Erros / Quantidade negativa | `POST /pedidos` | 422 · `DADOS_INVALIDOS` |
| T24 | Erros / Unidade inexistente | `POST /pedidos` | 404 · `UNIDADE_INEXISTENTE` |
| T25 | Erros / Estoque insuficiente | `POST /pedidos` | 409 · `ESTOQUE_INSUFICIENTE` |
| T26 | Erros / Chave de pagamento com outro resultado | `POST /pedidos/{{pedido}}/pagamentos` | 409 · `CHAVE_REUTILIZADA` |
| T27 | Gestão de produtos e estoque / Cadastrar produto | `POST /produtos` | 201 com ID |
| T28 | Consultar produto | `GET /produtos/{id}` | 200 com nome |
| T29 | Vincular produto ao cardápio | `POST /unidades/1/cardapio` | 201 com saldo zero |
| T30 | Rejeitar vínculo duplicado | `POST /unidades/1/cardapio` | 409 · `PRODUTO_JA_VINCULADO` |
| T31 | Registrar entrada | `POST /unidades/1/estoque/movimentos` | 201 com saldo 3 |
| T32 | Registrar saída | `POST /unidades/1/estoque/movimentos` | 201 com saldo 2 |
| T33 | Consultar histórico | `GET /unidades/1/estoque/movimentos` | 200 com saída registrada |
| T34 | Bloquear cadastro pelo cliente | `POST /produtos` | 403 · `SEM_PERMISSAO` |
| T35 | Listar produtos com paginação | `GET /produtos?page=1&limit=1` | 200 com um produto |
| T36 | Consultar produto inexistente | `GET /produtos/999999` | 404 · `PRODUTO_INEXISTENTE` |

## Decisões

- O SQLite usa WAL, chaves estrangeiras, timeout de bloqueio e transações de escrita imediatas. A reserva, os itens e a auditoria são confirmados juntos.
- O serviço envia pedido, valor e cenário ao adaptador local de pagamento e persiste o retorno. O cenário explícito permite reproduzir aprovação e recusa. Uma chave repetida com o mesmo resultado devolve a tentativa original. Chave repetida com resultado diferente retorna `409`.
- A senha usa scrypt com sal. O JWT expira em uma hora e a API consulta o perfil atual no banco a cada rota protegida. Auditoria armazena IDs, evento e data.
- Promoções, política de retenção e gestão de unidades são extensões descritas na modelagem.
