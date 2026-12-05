export type HiddenAnomaly = 'none' | 'cpu_spike' | 'memory_leak' | 'db_pool_lock';

export interface StorefrontProduct {
  id: string;
  name: string;
  price: number;
  category: 'Input' | 'Video' | 'Connectivity' | 'Audio' | 'Storage';
  description: string;
  image?: string;
}

export interface CheckoutResponse {
  ok: boolean;
  order_id?: string;
  message: string;
}
