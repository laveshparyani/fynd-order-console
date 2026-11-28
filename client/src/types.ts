// Mirrors the server's response shapes. Money is always integer paise.

export const ORDER_STATUSES = ['PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface Product {
  id: number;
  sku: string;
  name: string;
  pricePaise: number;
  stock: number;
}

export interface OrderItem {
  productId: number;
  sku: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface OrderEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  at: string;
}

export interface OrderSummary {
  reference: string;
  status: OrderStatus;
  totalPaise: number;
  /** Number of distinct products (order lines). */
  productCount: number;
  /** Total quantity across all lines. */
  unitCount: number;
  createdAt: string;
  updatedAt: string;
  allowedNextStatuses: OrderStatus[];
}

export interface OrderDetail {
  reference: string;
  status: OrderStatus;
  totalPaise: number;
  createdAt: string;
  updatedAt: string;
  allowedNextStatuses: OrderStatus[];
  items: OrderItem[];
  events: OrderEvent[];
}

export interface UnavailableItem {
  productId: number;
  sku: string;
  name: string;
  requested: number;
  available: number;
}
