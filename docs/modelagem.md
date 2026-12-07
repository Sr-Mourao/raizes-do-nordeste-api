# Modelagem

## DER

```mermaid
erDiagram
  UNIDADES ||--o{ USUARIOS : vincula_equipe
  UNIDADES ||--o{ ESTOQUE : possui
  PRODUTOS ||--o{ ESTOQUE : compoe_cardapio
  UNIDADES ||--o{ PEDIDOS : atende
  USUARIOS ||--o{ PEDIDOS : cliente
  PEDIDOS ||--|{ ITENS : contem
  PRODUTOS ||--o{ ITENS : precificado
  PEDIDOS ||--o{ PAGAMENTOS : tentativas
  ESTOQUE ||--o{ MOVIMENTOS : varia
  PEDIDOS o|--o{ MOVIMENTOS : origina
  USUARIOS ||--o{ MOVIMENTOS : executa
  USUARIOS ||--o{ AUDITORIA : atua
  UNIDADES o|--o{ AUDITORIA : escopo
  UNIDADES {
    int id PK
    string nome
  }
  USUARIOS {
    int id PK
    string email UK
    string senha_hash
    string perfil
    int unidade_id FK
  }
  ESTOQUE {
    int unidade_id PK,FK
    int produto_id PK,FK
    int saldo
    int preco_centavos
  }
  PRODUTOS {
    int id PK
    string nome
  }
  PEDIDOS {
    int id PK
    int unidade_id FK
    int cliente_id FK
    string canal
    string status
    int total_centavos
  }
  ITENS {
    int pedido_id PK,FK
    int produto_id PK,FK
    int quantidade
    int preco_centavos
  }
  PAGAMENTOS {
    int id PK
    int pedido_id FK
    string chave
    string resultado
    int valor_centavos
  }
  MOVIMENTOS {
    int id PK
    int unidade_id FK
    int produto_id FK
    int pedido_id FK
    int usuario_id FK
    int quantidade
    string motivo
  }
  AUDITORIA {
    int id PK
    int unidade_id FK
    int usuario_id FK
    string acao
    int recurso_id
  }
```

Usuários clientes não têm unidade. Pedidos exigem um cliente, uma unidade e ao menos um item por regra de aplicação. A chave de pagamento é única por pedido e apenas uma tentativa pode ser aprovada. Estoque e itens usam chaves primárias compostas. Datas são registradas em UTC.

## Fluxo

```mermaid
sequenceDiagram
  actor Cliente
  participant API as API Express
  participant DB as SQLite
  participant Mock as Simulador
  actor Cozinha
  actor Atendente
  Cliente->>API: POST /pedidos
  API->>DB: Reservar e registrar em transação
  DB-->>API: Pedido aguardando pagamento
  Cliente->>API: POST /pedidos/id/pagamentos
  API->>Mock: Resultado simulado
  API->>DB: Registrar tentativa e auditar
  alt Aprovação
    Cozinha->>API: EM_PREPARO e PRONTO
    Atendente->>API: ENTREGUE
  else Recusa
    API-->>Cliente: Aguardando nova tentativa
  end
```

## Extensões previstas

- **Fidelidade.** Registrar adesão com versão do termo e data, conceder pontos na entrega e contabilizar resgates em um extrato. A revogação interrompe novos usos. O pedido regular funciona sem adesão.
- **Promoções.** Cadastrar período, unidades e produtos elegíveis. Calcular o desconto no servidor e gravar o valor aplicado junto ao pedido.
- **Privacidade.** Definir prazo por finalidade, controlar o acesso aos registros e remover ou anonimizar identificadores ao término da retenção aplicável. O protótipo opera com dados fictícios.
- **Expansão.** CRUD gerencial de unidades e cardápio, expiração automática de reservas e monitoramento de volume e contenção de escrita.
