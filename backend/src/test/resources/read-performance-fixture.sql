-- Only for the disposable cluster owned by ReadPerformanceTests.
TRUNCATE sale_idempotency, sale_items, sales, product_variants, products,
    customers, users, colors, brands, categories RESTART IDENTITY CASCADE;

INSERT INTO brands (id, name) SELECT i, 'Marca ' || i FROM generate_series(1, 10) i;
INSERT INTO categories (id, description) SELECT i, 'Categoria ' || i FROM generate_series(1, 5) i;
INSERT INTO colors (id, name) VALUES (1, 'Negro'), (2, 'Marron');
INSERT INTO users (id, username, role, active)
VALUES (101, 'perf-cashier-a', 'CASHIER', true), (102, 'perf-cashier-b', 'CASHIER', true);
INSERT INTO customers (id, name, total_purchases)
SELECT i, 'Cliente sintetico ' || i, 0 FROM generate_series(1, 25) i;

INSERT INTO products (id, name, status, created_at, category_id, brand_id)
SELECT i, 'Calzado sintetico ' || i, i % 10 <> 0,
    (current_timestamp AT TIME ZONE 'America/Lima') - interval '60 days',
    (i - 1) % 5 + 1, (i - 1) % 10 + 1
FROM generate_series(1, PRODUCT_COUNT) i;
INSERT INTO product_variants (id, product_id, color_id, size, catalog_price, stock, created_at)
SELECT (p.id - 1) * 8 + v, p.id, (v - 1) / 4 + 1, (v - 1) % 4 + 37, 10, 10, p.created_at
FROM products p CROSS JOIN generate_series(1, 8) v;

INSERT INTO sales (id, user_id, customer_id, customer_name, total, payment_type, status, created_at)
SELECT i, 101 + i % 2, (i - 1) % 25 + 1, 'Cliente sintetico', 20, 'CASH',
    CASE WHEN i % 10 = 0 THEN 'CANCELLED' ELSE 'COMPLETED' END,
    (current_timestamp AT TIME ZONE 'America/Lima') - (i % 30) * interval '1 day' - interval '1 minute'
FROM generate_series(1, PRODUCT_COUNT * 20) i;
INSERT INTO sale_items (id, sale_id, variant_id, unit_price, quantity, subtotal)
SELECT (s.id - 1) * 2 + v, s.id, ((s.id - 1) * 2 + v - 1) % ((PRODUCT_COUNT - 1) * 8) + 1, 10, 1, 10
FROM sales s CROSS JOIN generate_series(1, 2) v;

ANALYZE;
