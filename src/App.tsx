/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, Info, Loader2, Minus, Plus, Search, ShoppingBag, ShoppingCart, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CheckoutResponse, StorefrontProduct } from './types.ts';

interface ToastItem {
  id: number;
  tone: 'success' | 'neutral';
  message: string;
}

interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

const CATEGORIES = ['All', 'Input', 'Audio', 'Video', 'Connectivity', 'Storage'] as const;

function ProductHardwareArtwork({ productId }: { productId: string }) {
  if (productId === 'mse-05') {
    return (
      <svg viewBox="0 0 320 200" className="w-full h-full" aria-hidden="true">
        <rect width="320" height="200" fill="#0F172A" />
        <rect x="116" y="42" width="88" height="118" rx="44" fill="#1E293B" stroke="#475569" strokeWidth="2" />
        <line x1="160" y1="42" x2="160" y2="92" stroke="#334155" strokeWidth="2" />
        <rect x="154" y="62" width="12" height="22" rx="6" fill="#10B981" />
        <circle cx="160" cy="118" r="4" fill="#475569" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 320 200" className="w-full h-full" aria-hidden="true">
      <rect width="320" height="200" fill="#0F172A" />
      <rect x="96" y="54" width="128" height="92" rx="12" fill="#1E293B" stroke="#475569" strokeWidth="2" />
      <rect x="110" y="68" width="100" height="64" rx="6" fill="#0F172A" stroke="#334155" strokeWidth="1.5" />
      <circle cx="126" cy="100" r="5" fill="#10B981" />
      <rect x="142" y="96" width="52" height="8" rx="4" fill="#334155" />
    </svg>
  );
}

export default function App() {
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkingOutCart, setCheckingOutCart] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && cartOpen) {
        setCartOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cartOpen]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/products')
      .then((res) => res.json())
      .then((data) => {
        if (mounted && Array.isArray(data.products)) {
          setProducts(data.products as StorefrontProduct[]);
        }
      })
      .catch(() => {
        // Keep clean consumer storefront if products fetch fails
      })
      .finally(() => {
        if (mounted) {
          setLoadingProducts(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const pushToast = (tone: ToastItem['tone'], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((item) => {
      const matchesCategory = activeCategory === 'All' || item.category === activeCategory;
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [products, searchQuery, activeCategory]);

  const handleAddToCart = (product: StorefrontProduct, openDrawerAfter = false) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prev,
        {
          id: product.id,
          name: product.name,
          price: product.price,
          quantity: 1,
        },
      ];
    });
    if (openDrawerAfter) {
      setCartOpen(true);
    } else {
      pushToast('neutral', `Added ${product.name} to cart.`);
    }
  };

  const handleUpdateCartQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveCartItem = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCartCheckout = async () => {
    if (cart.length === 0 || checkingOutCart) return;
    const primaryItem = cart[0];
    const summaryName =
      cart.length === 1
        ? `${primaryItem.name} (x${primaryItem.quantity})`
        : `${primaryItem.name} + ${cart.length - 1} more`;

    setCheckingOutCart(true);
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: primaryItem.id,
          product_name: summaryName,
          quantity: cartCount,
        }),
      });
      const payload: CheckoutResponse = await response.json();
      if (response.ok && payload.ok) {
        setCart([]);
        setCartOpen(false);
        const shortId = String(payload.order_id || '1001').replace(/^ORD-/, '');
        pushToast('success', `Order #${shortId} confirmed!`);
      } else {
        pushToast('neutral', 'Checkout is temporarily busy. Please try again.');
      }
    } catch {
      pushToast('neutral', 'Checkout is temporarily busy. Please try again.');
    } finally {
      setCheckingOutCart(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <a href="#top" className="flex items-center gap-2.5 shrink-0">
            <span className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
              ShopDemo
            </span>
          </a>

          <div className="flex-1 max-w-md">
            <label htmlFor="store-search" className="sr-only">
              Search gear
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="store-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search keyboards, audio, docks..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-slate-100 border border-transparent rounded-lg text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-slate-300 focus:outline-none transition-colors"
              />
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <a
              href="#catalog"
              className="hidden md:inline-block text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Shop All
            </a>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 transition-colors whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Cart</span>
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-500 text-slate-950 text-xs font-bold tabular-nums">
                {cartCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="bg-slate-900 text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400 mb-3">
                2026 Studio Hardware Collection
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white text-balance">
                Premium Tech Gear — Fast Checkout
              </h1>
              <p className="mt-4 text-base sm:text-lg text-slate-300 leading-relaxed">
                Precision peripherals engineered for focused desks, crisp studio calls, and effortless single-click ordering with free two-day shipping.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <a
                  href="#catalog"
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-sm hover:bg-emerald-400 transition-colors"
                >
                  Explore Hardware
                </a>
                <span className="text-sm text-slate-400">
                  Free 2-day delivery · 2-year hardware warranty
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4 shrink-0 lg:w-80">
              <div className="rounded-xl bg-slate-800/80 border border-slate-700/70 p-4">
                <div className="text-xs text-slate-400">Shipping</div>
                <div className="mt-1 font-display text-lg font-bold text-white">Free 2-Day</div>
              </div>
              <div className="rounded-xl bg-slate-800/80 border border-slate-700/70 p-4">
                <div className="text-xs text-slate-400">Warranty</div>
                <div className="mt-1 font-display text-lg font-bold text-white">2 Years</div>
              </div>
              <div className="rounded-xl bg-slate-800/80 border border-slate-700/70 p-4">
                <div className="text-xs text-slate-400">Returns</div>
                <div className="mt-1 font-display text-lg font-bold text-white">30 Days</div>
              </div>
              <div className="rounded-xl bg-slate-800/80 border border-slate-700/70 p-4">
                <div className="text-xs text-slate-400">Checkout</div>
                <div className="mt-1 font-display text-lg font-bold text-emerald-400">1-Click</div>
              </div>
            </div>
          </div>
        </section>

        <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">Featured Tech Gear</h2>
              <p className="mt-1 text-sm text-slate-600">
                In stock and ready for instant checkout.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-slate-200/70 p-1 rounded-lg">
              {CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeCategory === category
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>
          </div>

          {loadingProducts ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-pulse"
                >
                  <div className="aspect-[16/10] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-5 w-2/3 bg-slate-200 rounded" />
                    <div className="h-4 w-full bg-slate-100 rounded" />
                    <div className="h-10 w-full bg-slate-200 rounded-lg mt-4" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-16 text-center bg-white rounded-2xl border border-slate-200">
              <p className="text-sm font-medium text-slate-600">No products match your search.</p>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('All');
                  setSearchQuery('');
                }}
                className="mt-3 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
              >
                Show All Products
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((product) => {
                const showPhoto = Boolean(product.image) && !failedImages[product.id];

                return (
                  <article
                    key={product.id}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
                  >
                    <div className="aspect-[16/10] bg-slate-900 overflow-hidden">
                      {showPhoto ? (
                        <img
                          src={product.image}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [product.id]: true }))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ProductHardwareArtwork productId={product.id} />
                      )}
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {product.name}
                          </h3>
                          <span className="text-base font-bold text-slate-900 tabular-nums shrink-0">
                            ${product.price.toFixed(0)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                          {product.description}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleAddToCart(product, false)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 transition-colors whitespace-nowrap"
                        >
                          <span>Add to Cart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddToCart(product, true)}
                          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 transition-colors whitespace-nowrap"
                        >
                          <span>Buy Now</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <span>&copy; 2026 ShopDemo Hardware Inc. All rights reserved.</span>
          <div className="flex items-center gap-6">
            <a href="#catalog" className="hover:text-slate-900 transition-colors">
              Catalog
            </a>
            <a href="#catalog" className="hover:text-slate-900 transition-colors">
              Shipping
            </a>
            <a href="#catalog" className="hover:text-slate-900 transition-colors">
              Warranty
            </a>
            <a href="#catalog" className="hover:text-slate-900 transition-colors">
              Support
            </a>
          </div>
        </div>
      </footer>

      {cartOpen && (
        <div
          onClick={() => setCartOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px]"
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Shopping Cart"
        aria-hidden={!cartOpen}
        className={`fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white border-l border-slate-200 shadow-2xl flex flex-col transform transition-transform duration-200 ease-out ${
          cartOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg font-bold text-slate-900">Your Cart</h2>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              ({cartCount} {cartCount === 1 ? 'item' : 'items'})
            </span>
          </div>
          <button
            type="button"
            aria-label="Close cart"
            onClick={() => setCartOpen(false)}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 divide-y divide-slate-100">
          {cart.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm font-medium text-slate-600">Your cart is empty.</p>
              <p className="mt-1 text-xs text-slate-500">
                Add tech gear from the storefront to check out together.
              </p>
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.id} className="py-4 flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                    {item.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    ${item.price.toFixed(2)} each
                  </p>
                  <div className="mt-2.5 inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => handleUpdateCartQty(item.id, -1)}
                      aria-label={`Decrease quantity of ${item.name}`}
                      className="px-2.5 py-1 text-slate-700 hover:bg-slate-200 rounded-l-lg transition-colors"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <span className="px-2.5 py-1 text-xs font-semibold text-slate-900 tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateCartQty(item.id, 1)}
                      aria-label={`Increase quantity of ${item.name}`}
                      className="px-2.5 py-1 text-slate-700 hover:bg-slate-200 rounded-r-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    ${(item.price * item.quantity).toFixed(2)}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveCartItem(item.id)}
                    className="mt-2 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-6 py-5 border-t border-slate-200 bg-slate-50 space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-600">Subtotal</span>
            <span className="font-display text-lg font-bold text-slate-900 tabular-nums">
              ${cartSubtotal.toFixed(2)}
            </span>
          </div>
          <button
            type="button"
            disabled={cart.length === 0 || checkingOutCart}
            onClick={() => void handleCartCheckout()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {checkingOutCart ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Placing Order...</span>
              </>
            ) : (
              <span>Place Order</span>
            )}
          </button>
        </div>
      </aside>

      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={
              toast.tone === 'success'
                ? 'pointer-events-auto toast-enter flex items-center gap-3 px-4 py-3.5 rounded-xl bg-emerald-600 text-white shadow-lg border border-emerald-500 text-sm font-medium'
                : 'pointer-events-auto toast-enter flex items-center gap-3 px-4 py-3.5 rounded-xl bg-slate-900 text-slate-100 shadow-lg border border-slate-700 text-sm font-medium'
            }
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-100" aria-hidden="true" />
            ) : (
              <Info className="w-5 h-5 shrink-0 text-slate-300" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
