-- Each product has one photo. While it is being edited there may be another one waiting to be saved.
CREATE TABLE product_photos (
  id          TEXT PRIMARY KEY,
  product_id  TEXT NOT NULL,                   -- a new product does not exist yet, so not a reference
  is_saved    INTEGER NOT NULL CHECK (is_saved IN (0, 1)),
  type        TEXT NOT NULL,                   -- 'image/jpeg'
  data        BLOB NOT NULL,
  source_url  TEXT,                            -- where it was copied from; null: taken by a person
  created_by  TEXT REFERENCES users (id),      -- null: copied automatically
  created_at  TEXT NOT NULL,
  UNIQUE (product_id, is_saved)
);
INSERT OR IGNORE INTO product_photos (id, product_id, is_saved, type, data, created_by, created_at)
SELECT f.id, p.id, 1, 'image/jpeg', f.data, f.created_by, f.created_at
FROM products p JOIN photos f ON p.image_url = 'api/photos/' || f.id;
DROP TABLE photos;
