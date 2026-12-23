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
                            ORDER BY recorded_at DESC, id DESC) AS rn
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
                            ORDER BY observed_at DESC, id DESC) AS rn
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
