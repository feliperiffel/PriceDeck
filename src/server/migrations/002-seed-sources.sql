INSERT INTO sources (id, slug, name, is_store, connector, currency, country_code, website_url, lookup_order, needs_confirmation) VALUES
  (new_id(), 'open-facts',   'Open Food Facts', 0, 'open-facts', NULL,  NULL, 'https://world.openfoodfacts.org', 20,   0),
  (new_id(), 'upcitemdb',    'UPCitemdb',       0, 'upcitemdb',  NULL,  NULL, 'https://www.upcitemdb.com',       90,   1),
  (new_id(), 'lidl-ie',      'Lidl',            1, NULL,         'EUR', 'IE', 'https://www.lidl.ie',             NULL, 0),
  (new_id(), 'aldi-ie',      'Aldi',            1, NULL,         'EUR', 'IE', 'https://www.aldi.ie',             NULL, 0),
  (new_id(), 'tesco-ie',     'Tesco',           1, NULL,         'EUR', 'IE', 'https://www.tesco.ie',            NULL, 0),
  (new_id(), 'dunnes-ie',    'Dunnes Stores',   1, NULL,         'EUR', 'IE', 'https://www.dunnesstores.com',    NULL, 0),
  (new_id(), 'supervalu-ie', 'SuperValu',       1, NULL,         'EUR', 'IE', 'https://supervalu.ie',            NULL, 0),
  (new_id(), 'boots-ie',     'Boots',           1, NULL,         'EUR', 'IE', 'https://www.boots.ie',            NULL, 0);
