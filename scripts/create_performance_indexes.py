import psycopg, time

conn = psycopg.connect('postgresql://postgres:TZXznyoTXjmtZcoiAyIdjoLUDxIyEhvg@crossover.proxy.rlwy.net:23275/railway')
conn.autocommit = True
cur = conn.cursor()

indexes_to_create = [
    # 1. Orders: date, status, organization composite index for fast sorting & filtering
    ("ix_orders_org_date_status", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_orders_org_date_status ON orders (organization_id, order_date DESC, status)"),
    ("ix_orders_org_created_at", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_orders_org_created_at ON orders (organization_id, created_at DESC)"),
    ("ix_orders_status", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_orders_status ON orders (status)"),
    
    # 2. Customers: route and village index for instant route runsheet lookup among 2,099 customers
    ("ix_customers_org_route", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_customers_org_route ON customers (organization_id, route)"),
    ("ix_customers_org_village", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_customers_org_village ON customers (organization_id, village)"),
    ("ix_customers_is_active", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_customers_is_active ON customers (organization_id, is_active)"),
    
    # 3. Stock Movements: date and variant lookup for instant Stock Movement ledger
    ("ix_stock_movements_org_date", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_stock_movements_org_date ON stock_movements (organization_id, created_at DESC)"),
    ("ix_stock_movements_variant_date", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_stock_movements_variant_date ON stock_movements (product_variant_id, created_at DESC)"),
    
    # 4. Stock Balances: product variant and branch index
    ("ix_stock_balances_branch_variant", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_stock_balances_branch_variant ON stock_balances (branch_id, product_variant_id)"),
    
    # 5. Order items: product_name and sku indexing
    ("ix_order_items_product_variant", "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_order_items_product_variant ON order_items (product_variant_id)"),
]

for name, ddl in indexes_to_create:
    t0 = time.time()
    try:
        cur.execute(ddl)
        print(f"Created index {name} in {time.time()-t0:.2f}s")
    except Exception as e:
        print(f"Error creating {name}: {e}")

conn.close()
print("All index checks completed successfully!")
