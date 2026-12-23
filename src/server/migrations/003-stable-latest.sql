-- When two rows have the same time, the last one saved wins (it was decided by a random id).
DROP VIEW group_prices;
DROP VIEW current_prices;
DROP VIEW product_ratings;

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
