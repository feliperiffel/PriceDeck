-- Friends with their own PriceDeck. The code holds only their public keys.
CREATE TABLE contacts (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  code         TEXT NOT NULL UNIQUE,
  is_verified  INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)), -- both people compared the numbers
  show_prices  INTEGER NOT NULL DEFAULT 1 CHECK (show_prices IN (0, 1)),
  received_at  TEXT,                            -- when the last file accepted was made
  created_at   TEXT NOT NULL
);

-- What they sent. Kept apart from the products here, and replaced by each new file.
CREATE TABLE shared_products (
  contact_id   TEXT NOT NULL REFERENCES contacts (id) ON DELETE CASCADE,
  remote_id    TEXT NOT NULL,
  name         TEXT NOT NULL,
  brand        TEXT,
  base_unit    TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'un')),
  package_qty  REAL NOT NULL CHECK (package_qty > 0),
  pack_count   INTEGER NOT NULL CHECK (pack_count > 0),
  group_name   TEXT,
  tags         TEXT NOT NULL CHECK (json_valid(tags)),
  PRIMARY KEY (contact_id, remote_id)
);

CREATE TABLE shared_barcodes (
  contact_id   TEXT NOT NULL,
  barcode      TEXT NOT NULL,
  remote_id    TEXT NOT NULL,
  PRIMARY KEY (contact_id, barcode),
  FOREIGN KEY (contact_id, remote_id) REFERENCES shared_products (contact_id, remote_id) ON DELETE CASCADE
);
CREATE INDEX idx_shared_barcodes ON shared_barcodes (barcode);

CREATE TABLE shared_prices (
  contact_id        TEXT NOT NULL,
  remote_id         TEXT NOT NULL,
  store_name        TEXT NOT NULL,
  currency          TEXT NOT NULL CHECK (length(currency) = 3),
  price_regular     INTEGER NOT NULL CHECK (price_regular >= 0),
  price_promo       INTEGER CHECK (price_promo >= 0),
  promo_ends_at     TEXT,
  requires_loyalty  INTEGER NOT NULL CHECK (requires_loyalty IN (0, 1)),
  base_qty          REAL NOT NULL CHECK (base_qty > 0),
  observed_on       TEXT NOT NULL,
  PRIMARY KEY (contact_id, remote_id, store_name),
  FOREIGN KEY (contact_id, remote_id) REFERENCES shared_products (contact_id, remote_id) ON DELETE CASCADE
);

CREATE TABLE shared_photos (
  id           TEXT PRIMARY KEY,
  contact_id   TEXT NOT NULL,
  remote_id    TEXT NOT NULL,
  type         TEXT NOT NULL,
  data         BLOB NOT NULL,
  UNIQUE (contact_id, remote_id),
  FOREIGN KEY (contact_id, remote_id) REFERENCES shared_products (contact_id, remote_id) ON DELETE CASCADE
);
