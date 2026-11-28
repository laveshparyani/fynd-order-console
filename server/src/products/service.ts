import type { DB } from '../db.js';

export interface Product {
  id: number;
  sku: string;
  name: string;
  pricePaise: number;
  stock: number;
}

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  price_paise: number;
  stock: number;
}

const toProduct = (r: ProductRow): Product => ({
  id: r.id,
  sku: r.sku,
  name: r.name,
  pricePaise: r.price_paise,
  stock: r.stock,
});

export function listProducts(db: DB): Product[] {
  const rows = db
    .prepare('SELECT id, sku, name, price_paise, stock FROM products ORDER BY name COLLATE NOCASE, id')
    .all() as ProductRow[];
  return rows.map(toProduct);
}

export function getProductStock(db: DB, id: number): number | undefined {
  const row = db.prepare('SELECT stock FROM products WHERE id = ?').get(id) as { stock: number } | undefined;
  return row?.stock;
}

export interface NewProduct {
  sku: string;
  name: string;
  pricePaise: number;
  stock: number;
}

/**
 * Insert products by SKU; existing SKUs are left untouched so that re-running
 * the seed is idempotent and never clobbers live stock levels.
 * Returns the number of rows actually inserted.
 */
export function upsertProducts(db: DB, products: readonly NewProduct[]): number {
  const insert = db.prepare(
    `INSERT INTO products (sku, name, price_paise, stock)
     VALUES (@sku, @name, @pricePaise, @stock)
     ON CONFLICT(sku) DO NOTHING`,
  );
  const run = db.transaction((items: readonly NewProduct[]) => {
    let inserted = 0;
    for (const p of items) inserted += insert.run(p).changes;
    return inserted;
  });
  return run(products);
}
