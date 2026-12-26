import { useEffect, useState } from 'react';
import type { Cart, Coupon, Restaurant, User } from '../types';
import { apiRequest } from '../lib/api';
import { formatRupees } from '../lib/safety';

type CartDrawerProps = {
  open: boolean;
  cart: Cart;
  restaurants: Restaurant[];
  user: User | null;
  onClose: () => void;
  onCartChange: (cart: Cart) => void;
  onOrderPlaced: (newlyUnlocked: Coupon[]) => void;
  onRequireLogin: () => void;
};

type PreviewData = {
  confirmationId: string;
  expiresAt: string;
  items: Cart['items'];
  subtotal: number;
  deliveryFee: number;
  extraRestaurantFee?: number;
  restaurantCount?: number;
  freeItems?: Cart['freeItems'];
  unlockedCoupons?: Coupon[];
  appliedCoupon?: Coupon | null;
  couponDiscount?: number;
  total: number;
  eta: number;
  requiresAdditionalConfirmation: boolean;
};

export function CartDrawer({
  open,
  cart,
  restaurants,
  user,
  onClose,
  onCartChange,
  onOrderPlaced,
  onRequireLogin
}: CartDrawerProps) {
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [selectedCoupon, setSelectedCoupon] = useState<string>('');
  const [highValueAck, setHighValueAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unlockedBanner, setUnlockedBanner] = useState<Coupon[]>([]);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);

  const restById = new Map(restaurants.map(r => [r.id, r]));

  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(id);
    }
    setVisible(false);
    const id = window.setTimeout(() => setMounted(false), 260);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  useEffect(() => {
    if (!preview?.expiresAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [preview?.expiresAt]);

  if (!mounted) return null;

  const extraFee = Number(cart.extraRestaurantFee || 0);
  const restCount = Number(cart.restaurantCount || (cart.restaurantIds?.length ?? 0));

  async function updateQty(dishId: string, qty: number) {
    setError('');
    setPreview(null);
    setBusy(true);
    try {
      const data =
        qty <= 0
          ? await apiRequest<{ cart: Cart }>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'DELETE' })
          : await apiRequest<{ cart: Cart }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
              method: 'PUT',
              body: JSON.stringify({ quantity: qty })
            });
      onCartChange(data.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update cart.');
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setError('');
    setPreview(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ cart: Cart }>('/api/cart', { method: 'DELETE' });
      onCartChange(data.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear cart.');
    } finally {
      setBusy(false);
    }
  }

  async function requestPreview(couponCode = selectedCoupon) {
    if (!user) {
      onRequireLogin();
      return;
    }
    setError('');
    setHighValueAck(false);
    setPlacedOrderId(null);
    setBusy(true);
    try {
      const data = await apiRequest<PreviewData>('/api/orders/preview', {
        method: 'POST',
        body: JSON.stringify(couponCode ? { couponCode } : {})
      });
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not preview order.');
    } finally {
      setBusy(false);
    }
  }

  async function placeOrder() {
    if (!preview) return;
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest<{ order: { id: string }; newlyUnlockedCoupons?: Coupon[] }>(
        '/api/orders/place',
        {
          method: 'POST',
          body: JSON.stringify({
            confirmationId: preview.confirmationId,
            ...(selectedCoupon ? { couponCode: selectedCoupon } : {}),
            ...(preview.requiresAdditionalConfirmation && highValueAck
              ? { acknowledged_total: preview.total }
              : {})
          })
        }
      );
      setPlacedOrderId(data.order.id);
      setUnlockedBanner(data.newlyUnlockedCoupons || []);
      setPreview(null);
      setSelectedCoupon('');
      onOrderPlaced(data.newlyUnlockedCoupons || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place order.');
    } finally {
      setBusy(false);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(1, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div
      className={`modal-overlay drawer-overlay ${visible ? 'is-open' : 'is-closing'}`}
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      onClick={onClose}
    >
      <aside
        className={`cart-drawer ${visible ? 'is-open' : 'is-closing'}`}
        onClick={e => e.stopPropagation()}
      >
        <div className="drawer-handle" aria-hidden="true" />
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 19 }}>Your Cart</h2>
          <button type="button" className="nav-link" onClick={onClose} aria-label="Close cart">✕</button>
        </div>

        {error && <div className="error-box" role="alert">{error}</div>}

        {placedOrderId && (
          <div className="offer-card ok" style={{ marginBottom: 12 }}>
            <strong>Order {placedOrderId} placed!</strong>
            {unlockedBanner.length > 0 && (
              <div style={{ marginTop: 6 }}>
                New Year coupons unlocked:
                {unlockedBanner.map(c => (
                  <div key={c.code} style={{ fontSize: 12, marginTop: 3 }}>
                    <strong>{c.code}</strong> — {c.label}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!user ? (
          <div className="empty-box" style={{ padding: 24 }}>
            <p style={{ margin: '0 0 12px' }}>Log in to view your cart and unlock your first-order free soft drink.</p>
            <button type="button" className="btn-accent" onClick={onRequireLogin}>
              Login / Sign up
            </button>
          </div>
        ) : cart.items.length === 0 ? (
          <div className="empty-box" style={{ padding: 24 }}>
            <p style={{ margin: 0 }}>Your cart is empty. Add dishes from any restaurant to start.</p>
            {cart.isNewUser ? (
              <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--accent)' }}>
                New user offer: get a free soft drink (up to ₹100) on your first order.
              </p>
            ) : cart.unlockedCoupons && cart.unlockedCoupons.length > 0 ? (
              <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--ok-text)' }}>
                New Year coupons unlocked: {cart.unlockedCoupons.map(c => c.code).join(', ')}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="drawer-scroll">
            {/* Multi-restaurant notice */}
            {restCount > 1 ? (
              <div className="offer-card warn">
                Ordering from <strong>{restCount} different restaurants</strong>. An extra
                {' '}<strong>₹{extraFee}</strong> fee applies (₹33 per additional restaurant).
              </div>
            ) : (
              <div className="offer-card subtle">
                Same-restaurant order — standard ₹30 delivery fee only.
              </div>
            )}

            {/* New user free soft drink */}
            {cart.freeItems && cart.freeItems.length > 0 && (
              <div className="offer-card ok">
                <strong>{cart.freeItems[0].name}</strong>
                <div style={{ fontSize: 11.5, marginTop: 2 }}>{cart.freeItems[0].note}</div>
                <div style={{ fontSize: 11.5, marginTop: 2, opacity: 0.85 }}>
                  Your first order unlocks New Year coupons.
                </div>
              </div>
            )}

            {/* Unlocked New Year Coupons */}
            {!cart.isNewUser && cart.unlockedCoupons && cart.unlockedCoupons.length > 0 && (
              <div className="coupon-box">
                <div className="coupon-title">New Year Coupons Unlocked</div>
                <div className="coupon-list">
                  {cart.unlockedCoupons.map(c => {
                    const eligible = cart.subtotal >= c.minSubtotal;
                    const active = selectedCoupon === c.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        disabled={!eligible || busy}
                        className={`coupon-chip${active ? ' active' : ''}`}
                        onClick={() => {
                          const next = active ? '' : c.code;
                          setSelectedCoupon(next);
                          setPreview(null);
                        }}
                      >
                        <span><strong>{c.code}</strong> · {c.label}</span>
                        <span>{active ? 'Applied' : eligible ? 'Apply' : `Min ₹${c.minSubtotal}`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Cart items */}
            <div className="drawer-items">
              {cart.items.map(item => (
                <div key={item.dishId} className="drawer-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="drawer-item-name">
                      <span className={`diet-dot ${item.vegType || 'veg'}`} />
                      <span>{item.name}</span>
                    </div>
                    <div className="drawer-item-sub">
                      {restById.get(item.restaurantId)?.name || item.restaurantId} · {formatRupees(item.unitPrice)}
                    </div>
                  </div>
                  <div className="qty-box">
                    <button type="button" disabled={busy} onClick={() => updateQty(item.dishId, item.quantity - 1)}>−</button>
                    <span>{item.quantity}</span>
                    <button type="button" disabled={busy} onClick={() => updateQty(item.dishId, item.quantity + 1)}>+</button>
                  </div>
                  <strong style={{ fontSize: 12.5, minWidth: 46, textAlign: 'right' }}>
                    {formatRupees(item.lineTotal)}
                  </strong>
                </div>
              ))}
            </div>

            {/* Bill summary */}
            <div className="bill-box">
              <div className="bill-row"><span>Items subtotal</span><span>{formatRupees(cart.subtotal)}</span></div>
              <div className="bill-row"><span>Delivery fee</span><span>{formatRupees(cart.deliveryFee)}</span></div>
              {extraFee > 0 && (
                <div className="bill-row">
                  <span>Multi-restaurant fee ({restCount - 1} × ₹33)</span>
                  <span>{formatRupees(extraFee)}</span>
                </div>
              )}
              {cart.freeItems && cart.freeItems.length > 0 && (
                <div className="bill-row" style={{ color: 'var(--ok-text)' }}>
                  <span>Free Soft Drink (New user)</span>
                  <span>₹0</span>
                </div>
              )}
              {preview?.couponDiscount ? (
                <div className="bill-row" style={{ color: 'var(--ok-text)' }}>
                  <span>Coupon ({preview.appliedCoupon?.code})</span>
                  <span>−{formatRupees(preview.couponDiscount)}</span>
                </div>
              ) : null}
              <div className="bill-row total">
                <span>Total</span>
                <span>{formatRupees(preview ? preview.total : cart.total)}</span>
              </div>
              <div className="honesty-note" style={{ marginTop: 4 }}>
                No platform fee, no surge. {extraFee > 0 ? 'Includes ₹33 extra per different restaurant.' : 'You pay food price + ₹30 delivery fee.'}
              </div>
            </div>

            {/* Preview / Confirm */}
            {preview ? (
              <div className="preview-panel">
                <div className="bill-row">
                  <strong>Preview ready · ETA ~{preview.eta} min</strong>
                  <span style={{ color: secondsLeft === 0 ? 'var(--danger-text)' : 'var(--accent)' }}>
                    {secondsLeft === 0 ? 'Expired' : `${mm}:${ss}`}
                  </span>
                </div>

                {preview.requiresAdditionalConfirmation && (
                  <label className="inline-check" style={{ marginTop: 8, color: 'var(--warn-text)', fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={highValueAck}
                      onChange={e => setHighValueAck(e.target.checked)}
                    />
                    <span>I understand this order is above ₹2,000 ({formatRupees(preview.total)}).</span>
                  </label>
                )}

                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn-subtle"
                    disabled={busy}
                    onClick={() => requestPreview()}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="btn-accent"
                    style={{ flex: 1 }}
                    disabled={
                      busy ||
                      secondsLeft === 0 ||
                      (preview.requiresAdditionalConfirmation && !highValueAck)
                    }
                    onClick={placeOrder}
                  >
                    {busy ? 'Placing…' : `Confirm Order (${formatRupees(preview.total)})`}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-subtle" disabled={busy} onClick={clearCart}>
                  Clear
                </button>
                <button
                  type="button"
                  className="btn-accent"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() => requestPreview()}
                >
                  {busy ? 'Checking…' : 'Review Order →'}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
