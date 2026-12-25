-- A group can be registered on its own, with a photo and a description.
ALTER TABLE product_groups ADD COLUMN description TEXT;
ALTER TABLE product_groups ADD COLUMN image_url TEXT;
-- 1: a person registered it, so it stays even without products.
ALTER TABLE product_groups ADD COLUMN is_registered INTEGER NOT NULL DEFAULT 0 CHECK (is_registered IN (0, 1));

-- Photos now belong to a product or to a group.
ALTER TABLE product_photos RENAME TO photos;
ALTER TABLE photos RENAME COLUMN product_id TO owner_id;
