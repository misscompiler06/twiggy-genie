import { useEffect, useState } from 'react';
import type { Cart, Dish, PageRoute, Restaurant, User } from './types';
import { apiRequest, getToken, setToken, setUnauthorizedHandler } from './lib/api';
import { Shell } from './components/Shell';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CustomCursor } from './components/CustomCursor';
import { HomePage } from './pages/HomePage';
import { RestaurantsPage } from './pages/RestaurantsPage';

export default function App() {
  const [route, setRoute] = useState<PageRoute>('home');
  const [user, setUser] = useState<User | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [cart, setCart] = useState<Cart>({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });

  const [authOpen, setAuthOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | undefined>(undefined);
  const [budgetOverride, setBudgetOverride] = useState<number | undefined>(undefined);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [pendingGeniePrompt, setPendingGeniePrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<string>('');

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3000);
  }

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setCart({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });
      setAuthReason('Your session expired. Please log in to continue.');
      setAuthOpen(true);
    });
  }, []);

  async function refreshCart() {
    if (!getToken()) return;
    try {
      const data = await apiRequest<{ cart: Cart }>('/api/cart');
      setCart(data.cart || { items: [], subtotal: 0, deliveryFee: 0, total: 0 });
    } catch {
      // handled by 401 redirect if needed
    }
  }

  useEffect(() => {
    Promise.all([
      apiRequest<{ restaurants: Restaurant[] }>('/api/restaurants', {}, { auth: false }),
      apiRequest<{ dishes: Dish[] }>('/api/search/dishes', {}, { auth: false })
    ])
      .then(([r, d]) => {
        setRestaurants(r.restaurants || []);
        setDishes(d.dishes || []);
      })
      .catch(() => showToast('Could not load menu right now.'))
      .finally(() => setCatalogLoading(false));
  }, []);

  useEffect(() => {
    if (!getToken()) return;
    apiRequest<{ user: User }>('/api/auth/profile')
      .then(data => {
        setUser(data.user);
        refreshCart();
      })
      .catch(() => {
        setToken(null);
        setUser(null);
      });
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targets = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
    if (reduced || typeof IntersectionObserver === 'undefined') {
      targets.forEach(el => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
    );

    targets.forEach(el => {
      if (!el.classList.contains('is-visible')) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [route, catalogLoading]);

  function handleAskGenie(prompt: string) {
    if (!user) {
      setPendingGeniePrompt(prompt);
      setAuthReason('Log in to chat with Genie using your diet, allergen, and budget preferences.');
      setAuthOpen(true);
      return;
    }
    setPendingGeniePrompt(prompt);
    setRoute('chat');
  }

  async function handleAddDish(dish: Dish) {
    if (!user) {
      setAuthReason('Log in to add dishes to your cart safely.');
      setAuthOpen(true);
      return;
    }
    try {
      const data = await apiRequest<{ cart: Cart }>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dishId: dish.id, quantity: 1 })
      });
      setCart(data.cart);
      const extra = Number(data.cart.extraRestaurantFee || 0);
      showToast(
        extra > 0
          ? `Added ${dish.name} (+₹${extra} multi-restaurant fee)`
          : `Added ${dish.name} to cart.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add dish.');
    }
  }

  async function handleAddCombo(comboDishes: Dish[]) {
    if (!user) {
      setAuthReason('Log in to add combos to your cart safely.');
      setAuthOpen(true);
      return;
    }
    let lastCart: Cart | null = null;
    for (const dish of comboDishes) {
      try {
        const data = await apiRequest<{ cart: Cart }>('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ dishId: dish.id, quantity: 1 })
        });
        lastCart = data.cart;
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Could not add ${dish.name}.`);
        return;
      }
    }
    if (lastCart) {
      setCart(lastCart);
      const extra = Number(lastCart.extraRestaurantFee || 0);
      showToast(
        extra > 0
          ? `Combo added! (${comboDishes.length} items, +₹${extra} multi-restaurant fee)`
          : `Combo added! (${comboDishes.length} items)`
      );
      setCartOpen(true);
    }
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    setCart({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });
    setRoute('home');
    showToast('Logged out.');
  }

  const cartCount = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <>
      <CustomCursor />
      <Shell
      route={route}
      user={user}
      cartCount={cartCount}
      onNavigate={next => {
        if (next !== 'restaurants') setSelectedRestaurantId(null);
        setRoute(next);
      }}
      onOpenAuth={() => {
        setAuthReason(undefined);
        setAuthOpen(true);
      }}
      onOpenCart={() => setCartOpen(true)}
      onLogout={handleLogout}
    >
      {route === 'home' && (
        <HomePage
          restaurants={restaurants}
          dishes={dishes}
          user={user}
          loading={catalogLoading}
          onAskGenie={handleAskGenie}
          onOpenRestaurants={b => {
            setBudgetOverride(b);
            setSelectedRestaurantId(null);
            setRoute('restaurants');
          }}
          onOpenRestaurantMenu={id => {
            setSelectedRestaurantId(id);
            setRoute('restaurants');
          }}
          onAddDish={handleAddDish}
          onAddCombo={handleAddCombo}
        />
      )}

      {route === 'restaurants' && (
        <RestaurantsPage
          user={user}
          allDishes={dishes}
          initialBudget={budgetOverride}
          selectedRestaurantId={selectedRestaurantId}
          onSelectRestaurant={setSelectedRestaurantId}
          onAddDish={handleAddDish}
        />
      )}

      {(route === 'chat' || route === 'orders' || route === 'about') && (
        <section className="section-block">
          <div className="empty-box">
            <span className="eyebrow">Coming next</span>
            <h2 className="section-title" style={{ marginBottom: 10 }}>
              {route === 'chat'
                ? 'Genie Chat'
                : route === 'orders'
                  ? 'Orders & Tracking'
                  : 'About twiggy.'}
            </h2>
            <p>
              {route === 'chat' && pendingGeniePrompt
                ? `Queued prompt: “${pendingGeniePrompt}”. `
                : ''}
              Review Home and Restaurants first — once you approve the look, I’ll finish this page next.
            </p>
            <button type="button" className="btn-outline-accent" onClick={() => setRoute('home')}>
              ← Back to Home
            </button>
          </div>
        </section>
      )}

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </Shell>

      {authOpen && (
        <AuthModal
          reason={authReason}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={loggedIn => {
            setUser(loggedIn);
            setAuthOpen(false);
            refreshCart();
            if (pendingGeniePrompt) {
              setRoute('chat');
            }
          }}
        />
      )}

      <CartDrawer
        open={cartOpen}
        cart={cart}
        restaurants={restaurants}
        user={user}
        onClose={() => setCartOpen(false)}
        onCartChange={next => setCart(next)}
        onOrderPlaced={newlyUnlocked => {
          refreshCart();
          showToast(
            newlyUnlocked.length > 0
              ? `Order placed! New Year coupons unlocked: ${newlyUnlocked.map(c => c.code).join(', ')}`
              : 'Order placed successfully!'
          );
        }}
        onRequireLogin={() => {
          setCartOpen(false);
          setAuthReason('Log in to checkout and claim your offers.');
          setAuthOpen(true);
        }}
      />
    </>
  );
}
