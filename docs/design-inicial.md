# PriceDeck: design inicial

Rascunho 1, 2026-12-23. Consolida o que foi decidido até aqui e substitui `especificacao-projeto.md` e `schema.sql` onde houver diferença. Os arquivos originais ficam como histórico.

## 1. Objetivo

Comparar preços de produtos equivalentes e mostrar, na lista de compras, onde cada item está mais barato **por unidade**. Roda como app do Home Assistant, é open source e começa pela Irlanda.

Princípio principal: **o mínimo possível de cadastro manual**.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Nome e visual | PriceDeck, tema escuro/violeta |
| Abas (mobile) | Search, List, + Add, Menu |
| Idioma | Inglês por padrão, com pt-BR. Só a interface é traduzida, não os dados |
| Stack | Um container com Node/TypeScript, React e SQLite. Sem Redis |
| Dados sem schema fixo | Colunas JSON e a tabela `documents` |
| Comparação | Sempre por PPSU (preço por menor unidade), nunca pelo valor total |
| Unidades | Gravadas só em `g`, `ml` ou `un`. Unidades maiores existem apenas na UI |
| Grupos | Um grupo por produto, todos com a mesma unidade |
| Categorias | Não existem. Tags cobrem busca e sugestão de grupo |
| Lista | Mostra sempre o grupo, sem quantidade |
| Notas | De 0 a 5, com duas casas decimais. A média desempata PPSU igual |
| Offline | Não é offline-first. Alterações sem sinal entram em fila e são enviadas depois |
| Integração nativa com o HA | Ponte fina em Python, depois do MVP |

## 3. Fontes

### 3.1 Dois tipos

| | **Fonte de dados** (`is_store = 0`) | **Loja** (`is_store = 1`) |
|---|---|---|
| Responde | O que é este produto? | O que é, e quanto custa aqui? |
| Pode ter preço | Não | Sim |
| Exemplos | Open Food Facts, UPCitemdb | Lidl, Tesco, SuperValu, Aldi |

**Ser loja e ter conector são coisas independentes.** O Aldi é uma loja mesmo sem leitura automática: o preço entra à mão. Quando houver um conector, basta ligá-lo, sem mudar dados nem telas.

| Fonte | Tipo | Conector | Situação em 2026-12-23 |
|---|---|---|---|
| Open Food Facts | Dados | MVP | Funciona. Cerca de 80 mil produtos ligados à Irlanda |
| Open Beauty / Products / Pet Food Facts | Dados | MVP | Cobertas pela mesma consulta. Poucos produtos da Irlanda |
| UPCitemdb | Dados | MVP, último recurso | Funciona, mas com dados ruins. Exige confirmação |
| Lidl | Loja | MVP | Duas páginas lidas, com EAN, nome, marca e foto. Uma tinha preço |
| SuperValu | Loja | A definir | Página lida com nome, foto, preço e preço por kg. EAN não encontrado |
| Tesco | Loja | Depois | Acesso direto bloqueado. Existe projeto aberto com API não documentada |
| Aldi, Dunnes, Boots | Loja | Nenhum | Acesso direto bloqueado. Preço manual |

### 3.2 Contrato do conector

Cada fonte é um módulo que implementa este contrato. O resto do app não sabe de onde o dado veio.

```ts
interface SourceConnector {
  key: string;                       // valor usado em sources.connector
  capabilities: {
    barcodeLookup: boolean;          // busca por código de barras
    urlLookup: boolean;              // lê um link colado
    catalogSync: boolean;            // percorre o catálogo da loja
    prices: boolean;                 // só permitido em lojas
  };
  minRequestIntervalMs: number;      // ritmo máximo de acesso

  lookupByBarcode?(barcode: string): Promise<SourceProduct | null>;
  matchesUrl?(url: string): boolean;
  lookupByUrl?(url: string): Promise<SourceProduct | null>;
  refresh?(externalId: string, url?: string): Promise<SourceProduct | null>;
  syncCatalog?(): AsyncIterable<SourceProduct>;
}

interface SourceProduct {
  externalId: string;                // ID do produto na fonte
  url?: string;
  barcodes: string[];
  name?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  quantityText?: string;             // "6 x 330ml", como veio da fonte
  tags?: string[];
  price?: {                          // ignorado se a fonte não for loja
    currency: string;
    regular: number;                 // em centavos
    promo?: number;
    promoLabel?: string;
    promoEndsAt?: string;
    requiresLoyalty?: boolean;
    deposit?: number;
  };
  raw?: unknown;                     // resposta original, para diagnóstico
}
```

Regras:

1. **`null` significa "não encontrado".** Falhas são erros com um tipo: `BLOCKED`, `RATE_LIMITED`, `UNAVAILABLE` ou `PARSE_FAILED`.
2. **O conector não grava no banco.** Ele só devolve `SourceProduct`.
3. **O conector não converte unidades.** Ele devolve o texto, e um único normalizador do núcleo converte para `g`, `ml` ou `un`.
4. **Uma fonte com erro não derruba a busca.** O app segue para a próxima.
5. **Bloqueio não é contornado.** Se a fonte recusar acesso, ela fica com preço manual.

### 3.3 Como adicionar uma fonte

1. Criar o módulo que implementa o contrato.
2. Registrar uma linha em `sources`, com `is_store`, `connector` e `lookup_order`.
3. Passar nos testes de contrato, iguais para todas as fontes, usando respostas salvas.

Nenhuma tabela ou tela muda.

**Sem programar:** na tela Fontes, só no computador, a pessoa adiciona uma fonte com `connector = 'json-api'`. O endereço, os campos e a chave ficam em `sources.config`. Só são aceitos sites públicos em HTTPS, sem redirecionamento, e a chave nunca volta para a página nem aparece em Dados. Em 2026-12-25, as buscas do Lidl e do SuperValu não encontraram produtos pelo código de barras, então elas não servem para este tipo de fonte.

### 3.4 Ordem de busca por código

A ordem **não fica no código**. Ela vem de `sources.lookup_order` e pode ser alterada no Menu. O app só tem duas etapas fixas: começa pelos produtos já cadastrados e termina no cadastro manual. Entre elas, percorre as fontes ativas:

```text
SELECT * FROM sources
WHERE is_active = 1 AND lookup_order IS NOT NULL
ORDER BY lookup_order, slug
```

Em cada fonte, o app olha primeiro o que já está salvo em `source_listings` e só depois consulta a rede. Com `needs_confirmation = 1`, os dados aparecem como sugestão e só são usados se a pessoa confirmar.

Valores iniciais, com intervalos para encaixar fontes novas sem renumerar:

| `slug` | `connector` | `is_store` | `lookup_order` | `needs_confirmation` |
|---|---|---|---|---|
| `lidl-ie` | `lidl` | 1 | 10 | 0 |
| `open-facts` | `open-facts` | 0 | 20 | 0 |
| `upcitemdb` | `upcitemdb` | 0 | 90 | 1 |
| `aldi-ie`, `tesco-ie`, `dunnes-ie`, `supervalu-ie`, `boots-ie` | nulo | 1 | nulo | 0 |

As quatro bases Open Facts (alimentos, beleza, produtos gerais e pet) são uma fonte só: a consulta com `product_type=all` cobre todas, como testado em 2026-12-23.

A busca para quando houver **nome e quantidade**. Se vierem dados parciais, a fonte seguinte só preenche o que falta. Campos corrigidos à mão ficam em `products.locked_fields` e nunca são sobrescritos.

### 3.5 Amigos

Dois PriceDecks trocam arquivos cifrados, sem conexão entre as casas. O transporte é livre; um envio automático pode usar o mesmo arquivo depois.

- **Chaves:** um par Ed25519 assina e um X25519 recebe. Ficam em `/data/sharing-key.json`, fora do banco, para não aparecerem em Dados, na cópia de teste nem sumirem ao apagar os dados. O banco de teste tem as suas.
- **Arquivo:** chave X25519 de uso único, HKDF-SHA256 e AES-256-GCM. A assinatura cobre o destinatário, então o arquivo não pode ser repassado como se fosse para outra pessoa.
- **Pareamento:** os dois comparam números calculados a partir dos dois códigos. Antes disso nada é enviado nem aceito.
- **Recebimento:** o conteúdo é validado campo a campo, mesmo com assinatura certa. Fica nas tabelas `shared_*`, substituídas a cada arquivo, e um arquivo mais antigo é recusado.
- **Uso:** o amigo vira uma linha em `sources` com `connector = 'friend'`. Os preços aparecem à parte e nunca entram na comparação do grupo.
- **Limite:** não há sigilo futuro. Quem obtiver a chave privada, por exemplo de um backup, consegue abrir os arquivos já enviados para ela.

## 4. Modelo de dados

```mermaid
erDiagram
  products ||--o| product_group_members : pertence
  product_groups ||--o{ product_group_members : reune
  products ||--o{ product_tags : tem
  tags ||--o{ product_tags : marca
  products ||--o{ product_identifiers : tem
  products |o--o{ source_listings : "aparece como"
  sources ||--o{ source_listings : publica
  source_listings ||--o{ source_listing_barcodes : tem
  products ||--o{ price_observations : tem
  sources ||--o{ price_observations : pratica
  products ||--o{ product_feedback : recebe
  users ||--o{ product_feedback : escreve
  product_groups ||--o{ list_items : entra
  users ||--o{ list_items : adiciona
```

Convenções: IDs são UUID em texto, datas são texto ISO 8601 em UTC, booleanos são 0/1 e dinheiro é inteiro em centavos. `PRAGMA foreign_keys = ON` é obrigatório em cada conexão.

### 4.1 Schema

```sql
-- Pessoas e fontes ---------------------------------------------------------

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  ha_user_id    TEXT UNIQUE,
  display_name  TEXT NOT NULL,
  avatar_url    TEXT,                          -- nulo: a UI mostra as iniciais
  locale        TEXT NOT NULL DEFAULT 'en',
  created_at    TEXT NOT NULL
);

CREATE TABLE sources (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,          -- 'lidl-ie'
  name          TEXT NOT NULL,
  is_store      INTEGER NOT NULL CHECK (is_store IN (0, 1)),
  connector     TEXT,                          -- nulo: sem leitura automática
  config        TEXT CHECK (config IS NULL OR json_valid(config)), -- ex.: URL base
  lookup_order  INTEGER,                       -- menor busca antes; nulo: fora da busca
  needs_confirmation INTEGER NOT NULL DEFAULT 0 CHECK (needs_confirmation IN (0, 1)),
  currency      TEXT CHECK (length(currency) = 3),
  country_code  TEXT CHECK (length(country_code) = 2),
  website_url   TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  CHECK (is_store = 0 OR currency IS NOT NULL),
  CHECK (lookup_order IS NULL OR connector IS NOT NULL)
);

-- Catálogo -----------------------------------------------------------------

CREATE TABLE products (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  brand           TEXT,
  description     TEXT,
  image_url       TEXT,
  base_unit       TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'un')),
  package_qty     REAL NOT NULL CHECK (package_qty > 0),   -- granel: 1000 g
  pack_count      INTEGER NOT NULL DEFAULT 1 CHECK (pack_count > 0),
  sold_by_weight  INTEGER NOT NULL DEFAULT 0 CHECK (sold_by_weight IN (0, 1)),
  locked_fields   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(locked_fields)),
  metadata        TEXT CHECK (metadata IS NULL OR json_valid(metadata)),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  archived_at     TEXT,
  UNIQUE (id, base_unit)
);

CREATE TABLE product_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE,
  base_unit   TEXT CHECK (base_unit IN ('g', 'ml', 'un')), -- nulo até o 1º produto
  description TEXT,
  image_url   TEXT,                            -- foto própria, opcional
  is_registered INTEGER NOT NULL DEFAULT 0,    -- 1: cadastrado no Menu, fica mesmo sem produtos
  created_at  TEXT NOT NULL,
  UNIQUE (id, base_unit)
);

-- UNIQUE em product_id garante um grupo por produto. Para permitir vários no
-- futuro, basta trocar por UNIQUE (product_id, group_id).
CREATE TABLE product_group_members (
  product_id  TEXT NOT NULL UNIQUE,
  group_id    TEXT NOT NULL,
  base_unit   TEXT NOT NULL,
  FOREIGN KEY (product_id, base_unit) REFERENCES products (id, base_unit),
  FOREIGN KEY (group_id, base_unit) REFERENCES product_groups (id, base_unit)
);
CREATE INDEX idx_members_group ON product_group_members (group_id);

CREATE TABLE tags (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL COLLATE NOCASE UNIQUE
);

CREATE TABLE product_tags (
  product_id  TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  tag_id      TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, tag_id)
);

CREATE TABLE product_identifiers (
  id          TEXT PRIMARY KEY,
  product_id  TEXT NOT NULL REFERENCES products (id),
  type        TEXT NOT NULL CHECK (type IN ('BARCODE', 'QR')),
  value       TEXT NOT NULL,                   -- UPC-A vira EAN-13 com zero à esquerda
  UNIQUE (type, value)
);
CREATE INDEX idx_identifiers_product ON product_identifiers (product_id);

-- Produto como a fonte o publica -------------------------------------------

-- product_id nulo: item do catálogo da loja que ninguém cadastrou ainda.
CREATE TABLE source_listings (
  id               TEXT PRIMARY KEY,
  source_id        TEXT NOT NULL REFERENCES sources (id),
  product_id       TEXT REFERENCES products (id),
  external_id      TEXT NOT NULL,
  url              TEXT,
  data             TEXT NOT NULL CHECK (json_valid(data)), -- SourceProduct
  last_fetched_at  TEXT NOT NULL,
  last_error       TEXT,
  UNIQUE (source_id, external_id)
);
CREATE INDEX idx_listings_product ON source_listings (product_id);

CREATE TABLE source_listing_barcodes (
  listing_id  TEXT NOT NULL REFERENCES source_listings (id) ON DELETE CASCADE,
  barcode     TEXT NOT NULL,
  PRIMARY KEY (listing_id, barcode)
);
CREATE INDEX idx_listing_barcodes ON source_listing_barcodes (barcode);

CREATE TABLE data_conflicts (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,                  -- 'BARCODE_IN_USE', ...
  details      TEXT NOT NULL CHECK (json_valid(details)),
  created_at   TEXT NOT NULL,
  resolved_at  TEXT
);

-- Preços e notas -----------------------------------------------------------

-- Histórico: nunca é editado. Um erro de digitação é anulado com voided_at.
CREATE TABLE price_observations (
  id                TEXT PRIMARY KEY,
  product_id        TEXT NOT NULL REFERENCES products (id),
  source_id         TEXT NOT NULL REFERENCES sources (id),
  created_by        TEXT REFERENCES users (id),  -- nulo: leitura automática
  currency          TEXT NOT NULL CHECK (length(currency) = 3),
  price_regular     INTEGER NOT NULL CHECK (price_regular >= 0),
  price_promo       INTEGER CHECK (price_promo >= 0),
  promo_label       TEXT,                        -- texto original: '3 for €5'
  promo_ends_at     TEXT,                        -- AAAA-MM-DD
  requires_loyalty  INTEGER NOT NULL DEFAULT 0 CHECK (requires_loyalty IN (0, 1)),
  deposit           INTEGER NOT NULL DEFAULT 0 CHECK (deposit >= 0), -- fora do PPSU
  base_qty          REAL NOT NULL CHECK (base_qty > 0), -- quantidade na data
  capture_method    TEXT NOT NULL CHECK (capture_method IN ('MANUAL', 'CONNECTOR', 'LABEL', 'RECEIPT')),
  observed_at       TEXT NOT NULL,
  voided_at         TEXT
);
CREATE INDEX idx_prices_latest ON price_observations (product_id, source_id, observed_at DESC);

CREATE TRIGGER price_only_from_store
BEFORE INSERT ON price_observations
WHEN (SELECT is_store FROM sources WHERE id = NEW.source_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'source is not a store');
END;

-- Depois de gravado, só voided_at pode mudar.
CREATE TRIGGER price_is_immutable
BEFORE UPDATE OF id, product_id, source_id, created_by, currency, price_regular,
  price_promo, promo_label, promo_ends_at, requires_loyalty, deposit, base_qty,
  capture_method, observed_at ON price_observations
BEGIN
  SELECT RAISE(ABORT, 'price observations are immutable');
END;

CREATE TABLE product_feedback (
  id           TEXT PRIMARY KEY,
  product_id   TEXT NOT NULL REFERENCES products (id),
  user_id      TEXT NOT NULL REFERENCES users (id),
  rating       REAL NOT NULL CHECK (rating BETWEEN 0 AND 5 AND rating = round(rating, 2)),
  note         TEXT,
  recorded_at  TEXT NOT NULL
);
CREATE INDEX idx_feedback_latest ON product_feedback (product_id, user_id, recorded_at DESC);

-- Lista --------------------------------------------------------------------

-- Itens removidos ficam no histórico e alimentam as sugestões de uso.
CREATE TABLE list_items (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES product_groups (id),
  added_by    TEXT NOT NULL REFERENCES users (id),
  added_at    TEXT NOT NULL,
  checked_at  TEXT,
  checked_by  TEXT REFERENCES users (id),
  removed_at  TEXT,
  version     INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX uq_list_open_group ON list_items (group_id)
  WHERE checked_at IS NULL AND removed_at IS NULL;

-- Apoio --------------------------------------------------------------------

-- Uma foto salva por produto ou grupo: image_url = 'api/photos/<id>'. Fotos das fontes são copiadas depois de salvar.
CREATE TABLE photos (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,                   -- a product or a group; a new product does not exist yet, so not a reference
  is_saved    INTEGER NOT NULL CHECK (is_saved IN (0, 1)),
  type        TEXT NOT NULL,                   -- 'image/jpeg'
  data        BLOB NOT NULL,
  source_url  TEXT,                            -- where it was copied from; null: taken by a person
  created_by  TEXT REFERENCES users (id),      -- null: copied automatically
  created_at  TEXT NOT NULL,
  UNIQUE (owner_id, is_saved)
);

CREATE TABLE documents (                       -- preferências, cache, rascunhos
  collection  TEXT NOT NULL,
  key         TEXT NOT NULL,
  data        TEXT NOT NULL CHECK (json_valid(data)),
  expires_at  TEXT,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (collection, key)
);

CREATE TABLE processed_ops (                   -- evita gravar duas vezes no reenvio
  op_id         TEXT PRIMARY KEY,
  processed_at  TEXT NOT NULL
);

-- Consultas calculadas -----------------------------------------------------

CREATE VIEW product_ratings AS
WITH latest AS (
  SELECT product_id, rating,
         row_number() OVER (PARTITION BY product_id, user_id
                            ORDER BY recorded_at DESC, rowid DESC) AS rn
  FROM product_feedback
)
SELECT product_id, round(avg(rating), 2) AS avg_rating, count(*) AS rating_count
FROM latest WHERE rn = 1
GROUP BY product_id;

-- Preços e PPSU em centavos.
CREATE VIEW current_prices AS
WITH latest AS (
  SELECT p.*,
         row_number() OVER (PARTITION BY product_id, source_id
                            ORDER BY observed_at DESC, p.rowid DESC) AS rn
  FROM price_observations p
  WHERE voided_at IS NULL
), priced AS (
  SELECT *,
         (price_promo IS NOT NULL
          AND (promo_ends_at IS NULL OR promo_ends_at >= date('now'))) AS promo_active
  FROM latest WHERE rn = 1
)
SELECT id AS observation_id, product_id, source_id, currency, base_qty, deposit,
       observed_at, promo_active,
       CASE WHEN promo_active THEN requires_loyalty ELSE 0 END AS needs_loyalty,
       CASE WHEN promo_active THEN price_promo ELSE price_regular END AS price,
       (CASE WHEN promo_active THEN price_promo ELSE price_regular END) / base_qty AS ppsu
FROM priced;

-- rank_in_group = 1 é o melhor preço do grupo.
CREATE VIEW group_prices AS
SELECT m.group_id, c.*, r.avg_rating,
       row_number() OVER (PARTITION BY m.group_id, c.currency
                          ORDER BY c.ppsu, r.avg_rating DESC NULLS LAST,
                                   c.observed_at DESC, c.observation_id) AS rank_in_group
FROM current_prices c
JOIN product_group_members m ON m.product_id = c.product_id
JOIN products p ON p.id = c.product_id AND p.archived_at IS NULL
JOIN sources s ON s.id = c.source_id AND s.is_active = 1
LEFT JOIN product_ratings r ON r.product_id = c.product_id;
```

### 4.2 Regras que ficam no código

- **Quantidade:** `base_qty = package_qty × pack_count`. Um pack 6 x 330 ml grava `1980`.
- **Exibição:** €/L e €/kg são `ppsu × 1000 / 100`; €/un é `ppsu / 100`.
- **Grupo novo:** digitar "pilhas" na lista cria um grupo sem unidade nem preço. O primeiro produto define a unidade.
- **Produto novo:** o app só preenche um grupo que já existe. Um grupo novo é criado pela pessoa, depois de procurar.
- **Loja nova:** é criada pela pessoa junto com o primeiro preço, em euro. O mesmo nome, escrito de outro jeito, é a mesma loja.
- **Conflito de código:** se o código já pertence a outro produto, nada é sobrescrito. O segundo produto é salvo sem o código e o caso vai para `data_conflicts` (`barcode` e `productId`). Os dois produtos mostram um aviso, e em Menu > Códigos duplicados a pessoa escolhe quem fica com o código. O que foi resolvido ao editar os produtos some do relatório.
- **Foto:** é enviada quando é tirada. A que nenhum produto usa é apagada depois de 24 horas.
- **Celular e desktop:** a partir de 900 px de largura, fora de telefones, o app usa o layout de desktop. Páginas criadas para o desktop, como Dados, não aparecem no celular.
- **Preço antigo:** depois de 30 dias, aparece com aviso.
- **Leitura automática:** só cria uma observação nova se o preço mudou ou se a última já for antiga.

## 5. Fluxos

### + Add
1. Escanear um código, colar um link ou digitar.
2. O app busca na ordem da seção 3.4 e preenche os dados.
3. A pessoa confere e confirma o grupo. Se faltar a quantidade, o app pede.
4. Preço, nota e anotação são opcionais.

### List
1. Adicionar um produto ou grupo sempre adiciona o **grupo**.
2. Cada linha mostra o melhor preço do grupo e o produto que o oferece.
3. Escolher uma loja no título **Source** não muda nenhum valor: os itens com o melhor preço nela vão para o topo e os outros ficam apagados.
4. Tocar na foto marca o item, que fica riscado e desce para o fim. Tocar no resto da linha abre a comparação do grupo, com o botão para remover da lista.
5. A lista é uma só para todos. As mudanças vão pelo nome do grupo, com um identificador próprio, então podem esperar sem conexão e ser reenviadas sem repetir.

### Banco de teste
1. Existem dois bancos em `/data`: `pricedeck.db` (real) e `pricedeck-test.db` (teste), com as mesmas rotas em `api/` e `test/api/`.
2. Cada aparelho escolhe qual usar. Só o de teste mostra a faixa amarela e pode receber uma cópia do real.
3. Apagar limpa só o banco em uso e mantém as pessoas e as lojas que vêm com o app.

## 6. Em aberto

1. **Câmera ao vivo no iPhone** pelo endereço HTTPS. No Android ela já funciona dentro do app do HA. Em HTTP, o app usa a foto.
2. **Cobertura real** das fontes, a medir com 20 a 30 produtos da casa.
3. **Quantidade no Lidl:** não apareceu nos dados estruturados das páginas lidas.
4. **Termos de uso** de cada loja, antes de escrever o conector.
5. **Promoções** do tipo "3 por €5": `promo_label` guarda o texto até haver casos reais.
6. **Lojas com conector no MVP** além do Lidl.
