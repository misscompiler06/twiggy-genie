import { useEffect, useMemo, useState } from 'react';
import type { Dish, Restaurant, User } from '../types';
import { apiRequest } from '../lib/api';
import { checkDishSafety, defaultVegModeForUser, formatRupees, SUPPORTED_CITIES } from '../lib/safety';
import { isDrinkDish } from '../lib/categories';
import { DishCard } from '../components/DishCard';

type RestaurantsPageProps = {
  user: User | null;
  allDishes: Dish[];
  initialBudget?: number;
  selectedRestaurantId: string | null;
  onSelectRestaurant: (id: string | null) => void;
  onAddDish: (dish: Dish) => void;
};

const QUICK_BUDGETS = [100, 150, 200, 300];

export function RestaurantsPage({
  user,
  allDishes,
  initialBudget,
  selectedRestaurantId,
  onSelectRestaurant,
  onAddDish
}: RestaurantsPageProps) {
  const [city, setCity] = useState(user?.city || 'Bengaluru');
  const [maxPrice, setMaxPrice] = useState<string>(String(initialBudget ?? user?.budget ?? 500));
  const [vegMode, setVegMode] = useState<boolean>(() => defaultVegModeForUser(user));
  const [jainOnly, setJainOnly] = useState<boolean>(user?.diet === 'jain');
  const [cuisine, setCuisine] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxEta, setMaxEta] = useState('');
  const [openNow, setOpenNow] = useState(false);
  const [spiceFilter, setSpiceFilter] = useState<'all' | 'mild' | 'spicy'>('all');
  const [sortBy, setSortBy] = useState<'rating' | 'price' | 'eta'>('rating');

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);

  useEffect(() => {
    if (initialBudget !== undefined) {
      setMaxPrice(String(initialBudget));
    }
  }, [initialBudget]);

  useEffect(() => {
    if (user?.city) setCity(user.city);
    setVegMode(defaultVegModeForUser(user));
    setJainOnly(user?.diet === 'jain');
    if (initialBudget === undefined && user?.budget) {
      setMaxPrice(String(user.budget));
    }
  }, [user?.id]);

  // Fetch filtered restaurants from existing backend API (includes simulator ETA)
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    const params = new URLSearchParams();
    if (city) params.set('city', city);
    if (cuisine) params.set('cuisine', cuisine);
    if (minRating) params.set('min_rating', minRating);
    if (maxEta) params.set('max_eta_minutes', maxEta);
    if (openNow) params.set('open_now', 'true');
    if (vegMode) params.set('veg_only', 'true');
    if (maxPrice && Number(maxPrice) > 0) params.set('max_price', maxPrice);

    apiRequest<{ restaurants: Restaurant[] }>(
      `/api/search/restaurants?${params.toString()}`,
      {},
      { auth: true }
    )
      .then(data => {
        if (active) setRestaurants(data.restaurants || []);
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load restaurants.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [city, cuisine, minRating, maxEta, openNow, vegMode, maxPrice, retryTick]);

  // Fetch menu when a restaurant is selected
  useEffect(() => {
    if (!selectedRestaurantId) {
      setMenuDishes([]);
      return;
    }
    let active = true;
    setMenuLoading(true);
    apiRequest<{ menu: Dish[] }>(
      `/api/restaurants/${encodeURIComponent(selectedRestaurantId)}/menu`,
      {},
      { auth: false }
    )
      .then(data => {
        if (active) setMenuDishes(data.menu || []);
      })
      .catch(() => {
        if (active) setMenuDishes([]);
      })
      .finally(() => {
        if (active) setMenuLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRestaurantId]);

  const restById = useMemo(
    () => new Map(restaurants.map(r => [r.id, r])),
    [restaurants]
  );

  const cuisines = useMemo(
    () => [...new Set(restaurants.map(r => r.cuisine))].sort(),
    [restaurants]
  );

  const numericBudget = Number(maxPrice) > 0 ? Number(maxPrice) : undefined;

  const sortedRestaurants = useMemo(() => {
    const list = [...restaurants];
    if (sortBy === 'price') {
      list.sort((a, b) => (a.minPrice ?? 9999) - (b.minPrice ?? 9999));
    } else if (sortBy === 'eta') {
      list.sort((a, b) => (a.eta ?? 999) - (b.eta ?? 999));
    } else {
      list.sort((a, b) => b.rating - a.rating);
    }
    return list;
  }, [restaurants, sortBy]);

  const budgetBites = useMemo(() => {
    const cityRestIds = new Set(restaurants.map(r => r.id));

    const eligible = allDishes
      .filter(d => cityRestIds.has(d.restaurant_id))
      .filter(d => !isDrinkDish(d))
      .filter(d => !vegMode || d.veg_type === 'veg')
      .filter(d => !jainOnly || (d.veg_type === 'veg' && d.jain_friendly))
      .filter(d => numericBudget === undefined || d.price <= numericBudget)
      .filter(d => checkDishSafety(d, user).allowed)
      .filter(d => d.rating >= 3.5)
      .sort((a, b) => a.price - b.price || b.rating - a.rating);

    const picked: Dish[] = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const seenImages = new Set<string>();
    const seenRestaurants = new Set<string>();

    // Pass 1: unique dish name + unique photo + unique restaurant.
    for (const d of eligible) {
      const nameKey = d.name.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '');
      const imgKey = d.image || '';
      if (seenNames.has(nameKey)) continue;
      if (imgKey && seenImages.has(imgKey)) continue;
      if (seenRestaurants.has(d.restaurant_id)) continue;
      seenIds.add(d.id);
      seenNames.add(nameKey);
      if (imgKey) seenImages.add(imgKey);
      seenRestaurants.add(d.restaurant_id);
      picked.push(d);
      if (picked.length === 4) return picked;
    }

    // Pass 2: unique dish name + unique photo.
    for (const d of eligible) {
      if (seenIds.has(d.id)) continue;
      const nameKey = d.name.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '');
      const imgKey = d.image || '';
      if (seenNames.has(nameKey)) continue;
      if (imgKey && seenImages.has(imgKey)) continue;
      seenIds.add(d.id);
      seenNames.add(nameKey);
      if (imgKey) seenImages.add(imgKey);
      picked.push(d);
      if (picked.length === 4) return picked;
    }

    // Pass 3: unique dish name only.
    for (const d of eligible) {
      if (seenIds.has(d.id)) continue;
      const nameKey = d.name.trim().toLowerCase();
      if (seenNames.has(nameKey)) continue;
      seenIds.add(d.id);
      seenNames.add(nameKey);
      picked.push(d);
      if (picked.length === 4) break;
    }

    return picked;
  }, [allDishes, restaurants, vegMode, jainOnly, numericBudget, user]);

  // Restaurant Menu View — keep Drinks separated in their own section
  if (selectedRestaurantId) {
    const rest = restaurants.find(r => r.id === selectedRestaurantId);
    const filteredMenu = menuDishes
      .filter(d => !vegMode || d.veg_type === 'veg')
      .filter(d => !jainOnly || (d.veg_type === 'veg' && d.jain_friendly))
      .filter(d => numericBudget === undefined || d.price <= numericBudget)
      .filter(d =>
        spiceFilter === 'all'
          ? true
          : spiceFilter === 'mild'
            ? d.spice_level <= 2
            : d.spice_level >= 3
      )
      .sort((a, b) =>
        sortBy === 'price' ? a.price - b.price : b.rating - a.rating
      );
    const foodItems = filteredMenu.filter(d => !isDrinkDish(d));
    const drinkItems = filteredMenu.filter(d => isDrinkDish(d));

    return (
      <section className="section-block">
        <button
          type="button"
          className="btn-subtle"
          onClick={() => onSelectRestaurant(null)}
          style={{ marginBottom: 18 }}
        >
          ← Back to restaurants
        </button>

        <div className="section-head">
          <div>
            <span className="eyebrow">{rest?.cuisine || 'Restaurant menu'}</span>
            <h1 className="section-title">{rest?.name || selectedRestaurantId}</h1>
            <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
              {rest ? `${rest.city} · ★ ${rest.rating.toFixed(1)} · Hours ${rest.open_hours} IST · Simulator ETA ~${rest.eta ?? '-'} min` : ''}
            </p>
          </div>
          <div className="toggle-group">
            <button
              type="button"
              className={`btn-subtle${vegMode ? ' active' : ''}`}
              onClick={() => setVegMode(v => !v)}
              aria-pressed={vegMode}
            >
              ● Veg mode
            </button>
            <button
              type="button"
              className={`btn-subtle${jainOnly ? ' active' : ''}`}
              onClick={() => {
                setJainOnly(j => {
                  const next = !j;
                  if (next) setVegMode(true);
                  return next;
                });
              }}
              aria-pressed={jainOnly}
            >
              Jain only
            </button>
          </div>
        </div>

        <p className="honesty-note" style={{ marginBottom: 20 }}>
          Showing dishes within your ₹{numericBudget ?? '∞'} budget. Allergen conflicts are greyed out.
          You pay food price + ₹30 delivery fee. Nothing else.
        </p>

        {menuLoading ? (
          <div className="menu-grid">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="skeleton" style={{ height: 300 }} />
            ))}
          </div>
        ) : filteredMenu.length === 0 ? (
          <div className="empty-box">
            <h3>No dishes match these filters</h3>
            <p>Try raising the budget limit or relaxing veg / spice filters.</p>
          </div>
        ) : (
          <>
            {foodItems.length > 0 && (
              <div className="menu-grid">
                {foodItems.map(dish => (
                  <DishCard
                    key={dish.id}
                    dish={dish}
                    restaurant={rest}
                    user={user}
                    budget={numericBudget}
                    onAdd={onAddDish}
                  />
                ))}
              </div>
            )}

            {drinkItems.length > 0 && (
              <div style={{ marginTop: 32 }}>
                <div className="section-head" style={{ marginBottom: 14 }}>
                  <div>
                    <span className="eyebrow">Beverages</span>
                    <h2 className="section-title" style={{ fontSize: 20 }}>Drinks</h2>
                  </div>
                </div>
                <div className="menu-grid">
                  {drinkItems.map(dish => (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      restaurant={rest}
                      user={user}
                      budget={numericBudget}
                      onAdd={onAddDish}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <section className="section-block">
      <div className="section-head">
        <div>
          <span className="eyebrow">Budget-first discovery</span>
          <h1 className="section-title">
            Restaurants in <span className="accent-word">{city}.</span>
          </h1>
        </div>
        <span className="honesty-note">
          ETA is a simulator estimate. You pay food price + ₹30 delivery fee. Nothing else.
        </span>
      </div>

      {/* Discovery & Filter Panel */}
      <div className="discovery-panel">
        <div className="budget-bar">
          <div className="budget-input-wrap">
            <span>Under ₹</span>
            <input
              type="number"
              min={50}
              max={10000}
              value={maxPrice}
              onChange={e => setMaxPrice(e.target.value)}
              aria-label="Maximum dish price in rupees"
            />
          </div>

          {QUICK_BUDGETS.map(b => (
            <button
              key={b}
              type="button"
              className={`btn-subtle${Number(maxPrice) === b ? ' active' : ''}`}
              onClick={() => setMaxPrice(String(b))}
            >
              Under ₹{b}
            </button>
          ))}
        </div>

        <div className="filter-grid">
          <div className="filter-field">
            <label htmlFor="f-city">City</label>
            <select id="f-city" value={city} onChange={e => setCity(e.target.value)}>
              {SUPPORTED_CITIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="f-cuisine">Cuisine</label>
            <select id="f-cuisine" value={cuisine} onChange={e => setCuisine(e.target.value)}>
              <option value="">All cuisines</option>
              {cuisines.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="f-rating">Rating</label>
            <select id="f-rating" value={minRating} onChange={e => setMinRating(e.target.value)}>
              <option value="">Any rating</option>
              <option value="3.5">3.5+</option>
              <option value="4">4.0+</option>
              <option value="4.5">4.5+</option>
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="f-eta">Max ETA</label>
            <select id="f-eta" value={maxEta} onChange={e => setMaxEta(e.target.value)}>
              <option value="">Any time</option>
              <option value="25">Under 25 min</option>
              <option value="35">Under 35 min</option>
              <option value="45">Under 45 min</option>
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="f-sort">Sort by</label>
            <select id="f-sort" value={sortBy} onChange={e => setSortBy(e.target.value as 'rating' | 'price' | 'eta')}>
              <option value="rating">Highest rating</option>
              <option value="price">Lowest price</option>
              <option value="eta">Fastest ETA</option>
            </select>
          </div>
        </div>

        <div className="toggle-row">
          <div className="toggle-group">
            <button
              type="button"
              className={`btn-subtle${vegMode ? ' active' : ''}`}
              onClick={() => setVegMode(v => !v)}
              aria-pressed={vegMode}
            >
              ● Veg mode
            </button>
            <button
              type="button"
              className={`btn-subtle${jainOnly ? ' active' : ''}`}
              onClick={() => {
                setJainOnly(j => {
                  const next = !j;
                  if (next) setVegMode(true);
                  return next;
                });
              }}
              aria-pressed={jainOnly}
            >
              Jain-friendly
            </button>
            <button
              type="button"
              className={`btn-subtle${openNow ? ' active' : ''}`}
              onClick={() => setOpenNow(o => !o)}
              aria-pressed={openNow}
            >
              Open now
            </button>
          </div>

          <div className="toggle-group" role="group" aria-label="Spice level filter">
            {(['all', 'mild', 'spicy'] as const).map(s => (
              <button
                key={s}
                type="button"
                className={`btn-subtle${spiceFilter === s ? ' active' : ''}`}
                onClick={() => setSpiceFilter(s)}
              >
                {s === 'all' ? 'Any spice' : s === 'mild' ? 'Mild' : 'Spicy'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Budget Bites */}
      {budgetBites.length > 0 && (
        <div style={{ marginBottom: 34 }}>
          <div className="section-head" style={{ marginBottom: 14 }}>
            <div>
              <span className="eyebrow">Budget bites</span>
              <h2 className="section-title" style={{ fontSize: 19 }}>
                Best value under {formatRupees(numericBudget ?? 500)}
              </h2>
            </div>
          </div>
          <div className="budget-row">
            {budgetBites.map(dish => (
              <DishCard
                key={dish.id}
                dish={dish}
                restaurant={restById.get(dish.restaurant_id)}
                user={user}
                budget={numericBudget}
                compact
                onAdd={onAddDish}
                onOpenRestaurant={onSelectRestaurant}
              />
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="error-box" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{error}</span>
          <button type="button" className="btn-subtle" onClick={() => setRetryTick(t => t + 1)}>
            Retry
          </button>
        </div>
      )}

      {/* Restaurant Cards */}
      {loading ? (
        <div className="restaurant-grid">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="skeleton" style={{ height: 170 }} />
          ))}
        </div>
      ) : error ? null : sortedRestaurants.length === 0 ? (
        <div className="empty-box">
          <h3>No restaurants match your filters</h3>
          <p>Try raising your ₹{maxPrice} budget or turning off Open now / Veg mode.</p>
        </div>
      ) : (
        <div className="restaurant-grid">
          {sortedRestaurants.map(r => {
            const isOpen = r.isOpenNow ?? r.is_open;
            const eta = r.eta ?? r.estimatedDeliveryMinutes;
            return (
              <article
                key={r.id}
                className={`restaurant-card${!isOpen ? ' closed' : ''}`}
                data-testid="restaurant-card"
              >
                <div className="rest-top">
                  <div>
                    <h3 className="rest-name">{r.name}</h3>
                    <div className="rest-sub">{r.cuisine} · {r.city}</div>
                  </div>
                  <span className={`pill ${isOpen ? 'ok' : 'danger'}`}>
                    {isOpen ? 'Open' : 'Closed'}
                  </span>
                </div>

                <div className="rest-stats">
                  <span className="pill">★ {r.rating.toFixed(1)}</span>
                  {eta !== undefined && <span className="pill">~{eta} min (est.)</span>}
                  {r.minPrice !== null && r.minPrice !== undefined && (
                    <span className="pill accent">From {formatRupees(r.minPrice)}</span>
                  )}
                  <span className="pill">{r.open_hours} IST</span>
                </div>

                <div className="rest-footer">
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {r.distanceKm !== undefined ? `${r.distanceKm} km away` : 'Delivery fee ₹30'}
                  </span>
                  <button
                    type="button"
                    className="btn-outline-accent"
                    onClick={() => onSelectRestaurant(r.id)}
                  >
                    View menu →
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
