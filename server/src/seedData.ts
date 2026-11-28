import type { NewProduct } from './products/service.js';

/** Synthetic catalogue. Prices are integer paise (₹1 = 100 paise). */
export const SEED_PRODUCTS: readonly NewProduct[] = [
  { sku: 'TEE-CLASSIC-BLK', name: 'Classic Cotton T-Shirt', pricePaise: 49900, stock: 25 },
  { sku: 'JEANS-SLIM-IND', name: 'Slim Fit Indigo Jeans', pricePaise: 179900, stock: 12 },
  { sku: 'SNKR-CANVAS-WHT', name: 'White Canvas Sneakers', pricePaise: 249900, stock: 2 },
  { sku: 'CAP-BASEBALL-NVY', name: 'Navy Baseball Cap', pricePaise: 34900, stock: 0 },
  { sku: 'HOOD-PULL-GRY', name: 'Grey Pullover Hoodie', pricePaise: 129900, stock: 8 },
  { sku: 'SOCK-ANKLE-3PK', name: 'Ankle Socks (3-pack)', pricePaise: 29950, stock: 40 },
  { sku: 'BAG-DAYPACK-OLV', name: 'Everyday Daypack', pricePaise: 199900, stock: 5 },
  { sku: 'BOTL-STEEL-750', name: 'Steel Water Bottle 750ml', pricePaise: 64950, stock: 15 },
];
