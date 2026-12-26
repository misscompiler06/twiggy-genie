import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Dish, Restaurant, User } from '../types';
import { checkDishSafety, formatRupees } from '../lib/safety';
import { isComboDish, isDrinkDish, uniqueDishesByName } from '../lib/categories';
import { DishCard } from '../components/DishCard';
import { ComboBuilder } from '../components/ComboBuilder';

type HomePageProps = {
  restaurants: Restaurant[];
  dishes: Dish[];
  user: User | null;
  loading: boolean;
  onAskGenie: (prompt: string) => void;
  onOpenRestaurants: (budgetOverride?: number) => void;
  onOpenRestaurantMenu: (restaurantId: string) => void;
  onAddDish: (dish: Dish) => void;
  onAddCombo: (dishes: Dish[]) => Promise<void>;
};

const HERO_FALLBACK_PHOTO =
  'https://commons.wikimedia.org/wiki/Special:Redirect/file/Butter%20Naan%20With%20Paneer%20Butter%20Masala.jpg?width=900';

const CATEGORIES = [
  { id: 'All', label: 'All', emoji: '🍽️' },
  { id: 'Biryani', label: 'Biryani', emoji: '🍛' },
  { id: 'Pizza', label: 'Pizza', emoji: '🍕' },
  { id: 'Burger', label: 'Burger', emoji: '🍔' },
  { id: 'Fast Food', label: 'Fast Food', emoji: '🍟' },
  { id: 'South Indian', label: 'South Indian', emoji: '🥘' },
  { id: 'Chinese', label: 'Chinese', emoji: '🥡' },
  { id: 'Desserts', label: 'Desserts', emoji: '🍰' },
  { id: 'Drinks', label: 'Drinks', emoji: '🥤' }
];

function matchesCategory(dish: Dish, rest: Restaurant | undefined, catId: string): boolean {
  const drink = isDrinkDish(dish);
  // Keep ALL drinks strictly inside the Drinks category, never inside other menus.
  if (catId === 'Drinks') return drink;
  if (drink) return false;
  if (catId === 'All') return true;

  const n = dish.name.toLowerCase();
  const c = (rest?.cuisine || '').toLowerCase();
  switch (catId) {
    case 'Biryani':
      return n.includes('biryani') || n.includes('pulao') || c.includes('biryani');
    case 'Pizza':
      return n.includes('pizza');
    case 'Burger':
      return n.includes('burger');
    case 'Fast Food':
      return (
        isComboDish(dish) ||
        n.includes('fries') ||
        n.includes('sandwich') ||
        n.includes('roll') ||
        n.includes('chaat') ||
        n.includes('samosa') ||
        n.includes('vada pav') ||
        n.includes('pav bhaji') ||
        n.includes('pani puri') ||
        n.includes('pizza') ||
        n.includes('burger') ||
        c.includes('street')
      );
    case 'South Indian':
      return (
        n.includes('dosa') ||
        n.includes('idli') ||
        n.includes('upma') ||
        n.includes('vada') ||
        n.includes('uttapam') ||
        n.includes('sambar') ||
        c.includes('south')
      );
    case 'Chinese':
      return (
        n.includes('noodle') ||
        n.includes('momo') ||
        n.includes('fried rice') ||
        n.includes('manchurian') ||
        n.includes('chilli') ||
        c.includes('chinese')
      );
    case 'Desserts':
      return (
        n.includes('cake') ||
        n.includes('brownie') ||
        n.includes('ice cream') ||
        n.includes('gulab') ||
        n.includes('rasmalai') ||
        n.includes('halwa') ||
        n.includes('sweet') ||
        c.includes('dessert')
      );
    default:
      return true;
  }
}

function EditorialDishCard({
  dish,
  subtitle,
  onClick
}: {
  dish: Dish;
  subtitle: string;
  onClick: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <button type="button" className="editorial-card" onClick={onClick}>
      <div className="editorial-media">
        {dish.image && !failed ? (
          <img
            src={dish.image}
            alt={dish.name}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="dark-placeholder">{dish.name}</div>
        )}
      </div>
      <div className="editorial-body">
        <h3 className="editorial-title">{dish.name}</h3>
        <p className="editorial-sub">{subtitle}</p>
      </div>
    </button>
  );
}

function pickDiverseDishes(
  candidates: Dish[],
  limit: number
): Dish[] {
  const picked: Dish[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const seenImages = new Set<string>();
  const seenRestaurants = new Set<string>();

  const nameKey = (d: Dish) =>
    d.name.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '');

  // Pass 1: unique dish name + unique photo + different restaurant for maximum variety.
  for (const d of candidates) {
    const nk = nameKey(d);
    const img = d.image || '';
    if (seenNames.has(nk)) continue;
    if (img && seenImages.has(img)) continue;
    if (seenRestaurants.has(d.restaurant_id)) continue;
    seenIds.add(d.id);
    seenNames.add(nk);
    if (img) seenImages.add(img);
    seenRestaurants.add(d.restaurant_id);
    picked.push(d);
    if (picked.length >= limit) return picked;
  }

  // Pass 2: unique dish name + unique photo (allows repeating a restaurant if few exist).
  for (const d of candidates) {
    if (seenIds.has(d.id)) continue;
    const nk = nameKey(d);
    const img = d.image || '';
    if (seenNames.has(nk)) continue;
    if (img && seenImages.has(img)) continue;
    seenIds.add(d.id);
    seenNames.add(nk);
    if (img) seenImages.add(img);
    picked.push(d);
    if (picked.length >= limit) return picked;
  }

  // Pass 3: unique dish name only (if the category has fewer unique photos than limit).
  for (const d of candidates) {
    if (seenIds.has(d.id)) continue;
    const nk = nameKey(d);
    if (seenNames.has(nk)) continue;
    seenIds.add(d.id);
    seenNames.add(nk);
    picked.push(d);
    if (picked.length >= limit) break;
  }

  return picked;
}

export function HomePage({
  restaurants,
  dishes,
  user,
  loading,
  onAskGenie,
  onOpenRestaurants,
  onOpenRestaurantMenu,
  onAddDish,
  onAddCombo
}: HomePageProps) {
  const [prompt, setPrompt] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem('twiggy_recent_searches');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  });
  const [heroSrcIdx, setHeroSrcIdx] = useState(0);
  const heroSources = ['/images/hero.jpg', '/images/hero.png', HERO_FALLBACK_PHOTO];
  const resultsRef = useRef<HTMLElement>(null);

  // Category & quick filter bar state
  const [category, setCategory] = useState('All');
  const [foodType, setFoodType] = useState<'all' | 'veg' | 'egg' | 'nonveg'>('all');
  const [jainOnly, setJainOnly] = useState(false);
  const [priceCap, setPriceCap] = useState<string>('any');
  const [sortBy, setSortBy] = useState<'recommended' | 'price-low' | 'rating'>('recommended');

  const restById = useMemo(
    () => new Map(restaurants.map(r => [r.id, r])),
    [restaurants]
  );

  const activeCity = user?.city || 'Bengaluru';

  const cityDishes = useMemo(() => {
    const inCity = dishes.filter(d => restById.get(d.restaurant_id)?.city === activeCity);
    return inCity.length ? inCity : dishes;
  }, [dishes, restById, activeCity]);

  // Hide any category chip with 0 matching dishes (non-destructive rule).
  const visibleCategories = useMemo(() => {
    if (!cityDishes.length) return CATEGORIES;
    return CATEGORIES.filter(
      cat => cat.id === 'All' || cityDishes.some(d => matchesCategory(d, restById.get(d.restaurant_id), cat.id))
    );
  }, [cityDishes, restById]);

  const featuredPair = useMemo(() => {
    const safe = [...cityDishes]
      .filter(d => !isDrinkDish(d) && checkDishSafety(d, user).allowed && Boolean(d.image))
      .sort((a, b) => {
        const aWiki = a.image?.includes('wikimedia') ? 1 : 0;
        const bWiki = b.image?.includes('wikimedia') ? 1 : 0;
        if (aWiki !== bWiki) return bWiki - aWiki;
        return b.rating - a.rating;
      });
    return pickDiverseDishes(safe, 2);
  }, [cityDishes, user]);

  const fastFoodCombos = useMemo(() => {
    if (category !== 'Fast Food') return [];
    let list = cityDishes.filter(d => isComboDish(d));
    if (foodType !== 'all') list = list.filter(d => d.veg_type === foodType);
    if (jainOnly) list = list.filter(d => d.veg_type === 'veg' && d.jain_friendly);
    if (priceCap !== 'any') {
      const cap = Number(priceCap);
      if (Number.isFinite(cap)) list = list.filter(d => d.price <= cap);
    }
    return pickDiverseDishes(
      list.sort((a, b) => b.rating - a.rating || a.price - b.price),
      8
    );
  }, [category, cityDishes, foodType, jainOnly, priceCap]);

  // Restaurants & matching menu dishes for the active search query.
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const grouped = new Map<string, Dish[]>();

    for (const d of cityDishes) {
      const rest = restById.get(d.restaurant_id);
      const dishMatch = d.name.toLowerCase().includes(q);
      const restMatch =
        (rest?.name || '').toLowerCase().includes(q) ||
        (rest?.cuisine || '').toLowerCase().includes(q);
      if (!dishMatch && !restMatch) continue;
      if (foodType !== 'all' && d.veg_type !== foodType) continue;
      if (jainOnly && !(d.veg_type === 'veg' && d.jain_friendly)) continue;
      if (priceCap !== 'any' && d.price > Number(priceCap)) continue;

      if (!grouped.has(d.restaurant_id)) grouped.set(d.restaurant_id, []);
      grouped.get(d.restaurant_id)!.push(d);
    }

    const entries: { restaurant: Restaurant; dishes: Dish[] }[] = [];
    for (const [rid, list] of grouped.entries()) {
      const rest = restById.get(rid);
      if (!rest) continue;
      const deduped = uniqueDishesByName(
        list.sort((a, b) => b.rating - a.rating || a.price - b.price)
      );
      entries.push({ restaurant: rest, dishes: deduped });
    }

    entries.sort((a, b) => {
      if (a.restaurant.is_open !== b.restaurant.is_open) return a.restaurant.is_open ? -1 : 1;
      return b.restaurant.rating - a.restaurant.rating;
    });
    return entries;
  }, [searchQuery, cityDishes, restById, foodType, jainOnly, priceCap]);

  const browsedDishes = useMemo(() => {
    let list = cityDishes.filter(d => matchesCategory(d, restById.get(d.restaurant_id), category));
    if (category === 'Fast Food') {
      list = list.filter(d => !isComboDish(d));
    }
    if (foodType !== 'all') {
      list = list.filter(d => d.veg_type === foodType);
    }
    if (jainOnly) {
      list = list.filter(d => d.veg_type === 'veg' && d.jain_friendly);
    }
    if (priceCap !== 'any') {
      const cap = Number(priceCap);
      if (Number.isFinite(cap)) list = list.filter(d => d.price <= cap);
    }

    if (sortBy === 'price-low') {
      list = [...list].sort((a, b) => a.price - b.price || b.rating - a.rating);
      return pickDiverseDishes(list, 8);
    }
    if (sortBy === 'rating') {
      list = [...list].sort((a, b) => b.rating - a.rating);
      return pickDiverseDishes(list, 8);
    }

    const safe = [...list].sort((a, b) => {
      const sa = checkDishSafety(a, user).allowed ? 1 : 0;
      const sb = checkDishSafety(b, user).allowed ? 1 : 0;
      if (sa !== sb) return sb - sa;
      const aWiki = a.image?.includes('wikimedia') ? 1 : 0;
      const bWiki = b.image?.includes('wikimedia') ? 1 : 0;
      if (aWiki !== bWiki) return bWiki - aWiki;
      return b.rating - a.rating;
    });
    return pickDiverseDishes(safe, 8);
  }, [cityDishes, restById, category, foodType, jainOnly, priceCap, sortBy, user]);

  function runSearch(term: string) {
    const clean = term.trim();
    if (!clean) return;
    setPrompt(clean);
    setSearchQuery(clean);
    setRecentSearches(prev => {
      const next = [clean, ...prev.filter(x => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        sessionStorage.setItem('twiggy_recent_searches', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    runSearch(prompt);
  }

  return (
    <>
      {/* Hero */}
      <section className="hero">
        <div>
          <span className="eyebrow">Your personal AI food companion</span>
          <h1 className="hero-heading">
            Cravings, meet
            <br />
            <span className="accent-word">intelligence.</span>
          </h1>
          <p className="hero-copy">
            Discover delicious food, explore restaurants, and let your AI Genie
            find the perfect meal for you.
          </p>

          <form className="ask-box" onSubmit={handleSubmit}>
            <input
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="What would you like to eat today?"
              aria-label="Ask Genie what you would like to eat"
            />
            <button type="submit" className="btn-accent">
              Ask Genie →
            </button>
          </form>

          <p className="hero-note">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#e89a56" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6 7 18.2l1.9-5.8L4 8.8h6.1z" />
            </svg>
            <span>Free soft drink (up to ₹100) on your first order · Unlocks New Year coupons</span>
          </p>
        </div>

        <div className="hero-visual">
          {heroSrcIdx < heroSources.length ? (
            <img
              src={heroSources[heroSrcIdx]}
              alt="Fresh butter naan with paneer butter masala"
              onError={() => setHeroSrcIdx(i => i + 1)}
            />
          ) : (
            <div className="dark-placeholder" role="img" aria-label="Curated hero food showcase">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#e89a56" strokeWidth="1.25" opacity="0.75">
                <path d="M3 12a9 9 0 0 1 18 0" />
                <path d="M2 12h20" />
                <path d="M5 16h14" />
              </svg>
            </div>
          )}
          <div className="hero-caption">A taste of something special</div>
        </div>
      </section>

      {/* Explore by category & Search results */}
      <section ref={resultsRef} className="section-block" aria-labelledby="category-heading">
        {recentSearches.length > 0 && (
          <div className="recent-bar">
            <span className="recent-label">Recent:</span>
            {recentSearches.map(term => (
              <button
                key={term}
                type="button"
                className={`recent-chip${searchQuery.toLowerCase() === term.toLowerCase() ? ' active' : ''}`}
                onClick={() => runSearch(term)}
              >
                {term}
              </button>
            ))}
            {searchQuery && (
              <button
                type="button"
                className="recent-clear"
                onClick={() => {
                  setSearchQuery('');
                  setPrompt('');
                }}
              >
                Clear search ×
              </button>
            )}
          </div>
        )}

        {searchQuery ? (
          <div className="search-results-block">
            <div className="section-head" style={{ marginBottom: 16 }}>
              <div>
                <span className="eyebrow">Matching restaurants & menus</span>
                <h2 id="category-heading" className="section-title">
                  Results for “<span className="accent-word">{searchQuery}</span>”
                </h2>
              </div>
              <div className="toggle-group">
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => {
                    setSearchQuery('');
                    setPrompt('');
                  }}
                >
                  Back to categories
                </button>
                <button
                  type="button"
                  className="btn-outline-accent"
                  onClick={() => onAskGenie(searchQuery)}
                >
                  Ask AI Genie →
                </button>
              </div>
            </div>

            {searchResults.length === 0 ? (
              <div className="empty-box" style={{ padding: '28px 18px' }}>
                <h3>No restaurants serve “{searchQuery}” in {activeCity}</h3>
                <p style={{ margin: '6px 0 12px' }}>Try a broader dish name or ask AI Genie for a similar match.</p>
                <button type="button" className="btn-accent" onClick={() => onAskGenie(searchQuery)}>
                  Ask AI Genie →
                </button>
              </div>
            ) : (
              <div className="search-rest-list">
                {searchResults.map(({ restaurant: rest, dishes: matchedDishes }) => (
                  <div key={rest.id} className="search-rest-group">
                    <div className="search-rest-head">
                      <div>
                        <h3 className="rest-name" style={{ fontSize: 16 }}>
                          {rest.name}{' '}
                          <span className={`pill ${rest.is_open ? 'ok' : 'danger'}`} style={{ marginLeft: 6 }}>
                            {rest.is_open ? 'Open' : 'Closed'}
                          </span>
                        </h3>
                        <div className="rest-sub">
                          {rest.cuisine} · {rest.city} · ★ {rest.rating.toFixed(1)} · {matchedDishes.length} matching {matchedDishes.length === 1 ? 'dish' : 'dishes'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-subtle"
                        onClick={() => onOpenRestaurantMenu(rest.id)}
                      >
                        Full menu →
                      </button>
                    </div>

                    <div className="budget-row">
                      {matchedDishes.slice(0, 4).map(dish => (
                        <DishCard
                          key={dish.id}
                          dish={dish}
                          restaurant={rest}
                          user={user}
                          compact
                          onAdd={onAddDish}
                          onOpenRestaurant={onOpenRestaurantMenu}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="section-head" style={{ marginBottom: 16 }}>
              <div>
                <span className="eyebrow">What are you craving?</span>
                <h2 id="category-heading" className="section-title">
                  Explore by category
                </h2>
              </div>
              <span className="honesty-note">Pick a mood. Find your food.</span>
            </div>

            <div className="category-strip" role="tablist" aria-label="Food categories">
              {visibleCategories.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={category === cat.id}
                  className={`category-pill${category === cat.id ? ' active' : ''}`}
                  onClick={() => setCategory(cat.id)}
                >
                  <span aria-hidden="true">{cat.emoji}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>

            <div className="category-filter-row">
              <select
                value={foodType}
                onChange={e => setFoodType(e.target.value as 'all' | 'veg' | 'egg' | 'nonveg')}
                aria-label="Filter by food type"
              >
                <option value="all">All food types</option>
                <option value="veg">Veg only</option>
                <option value="egg">Egg</option>
                <option value="nonveg">Non-veg</option>
              </select>

              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={jainOnly}
                  onChange={e => {
                    setJainOnly(e.target.checked);
                    if (e.target.checked) setFoodType('veg');
                  }}
                />
                <span>Jain-friendly</span>
              </label>

              <select
                value={priceCap}
                onChange={e => setPriceCap(e.target.value)}
                aria-label="Filter by maximum price"
              >
                <option value="any">Any price</option>
                <option value="150">Under ₹150</option>
                <option value="300">Under ₹300</option>
                <option value="500">Under ₹500</option>
              </select>

              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as 'recommended' | 'price-low' | 'rating')}
                aria-label="Sort dishes"
              >
                <option value="recommended">Recommended</option>
                <option value="price-low">Price: Low to High</option>
                <option value="rating">Rating: High to Low</option>
              </select>
            </div>

            {category === 'Fast Food' && !loading && (
              <div className="combo-section">
                <ComboBuilder
                  dishes={cityDishes}
                  restaurants={restaurants}
                  user={user}
                  onAddCombo={onAddCombo}
                />

                {fastFoodCombos.length > 0 && (
                  <div style={{ marginBottom: 22 }}>
                    <div className="section-head" style={{ marginBottom: 12 }}>
                      <div>
                        <span className="eyebrow" style={{ marginBottom: 4 }}>Ready-made combos</span>
                        <h3 className="section-title" style={{ fontSize: 19 }}>Fast Food Combos</h3>
                      </div>
                    </div>
                    <div className="budget-row">
                      {fastFoodCombos.map(dish => (
                        <DishCard
                          key={dish.id}
                          dish={dish}
                          restaurant={restById.get(dish.restaurant_id)}
                          user={user}
                          compact
                          onAdd={onAddDish}
                          onOpenRestaurant={onOpenRestaurantMenu}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {loading ? (
              <div className="budget-row">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="skeleton" style={{ height: 220 }} />
                ))}
              </div>
            ) : browsedDishes.length === 0 ? (
              <div className="empty-box" style={{ padding: '24px 16px' }}>
                No dishes match this category and filter combination.
              </div>
            ) : (
              <div className="budget-row">
                {browsedDishes.map(dish => (
                  <DishCard
                    key={dish.id}
                    dish={dish}
                    restaurant={restById.get(dish.restaurant_id)}
                    user={user}
                    compact
                    onAdd={onAddDish}
                    onOpenRestaurant={onOpenRestaurantMenu}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Explore the menu — clean 2-column editorial grid */}
      <section className="section-block no-border" aria-labelledby="explore-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Explore the menu</span>
            <h2 id="explore-heading" className="section-title">
              Made for your cravings.
            </h2>
          </div>
          <button
            type="button"
            className="btn-outline-accent"
            onClick={() => onOpenRestaurants()}
          >
            All restaurants →
          </button>
        </div>

        {category === 'Fast Food' && !loading && (
          <div className="combo-section">
            <ComboBuilder
              dishes={cityDishes}
              restaurants={restaurants}
              user={user}
              onAddCombo={onAddCombo}
            />

            {fastFoodCombos.length > 0 && (
              <div style={{ marginBottom: 22 }}>
                <div className="section-head" style={{ marginBottom: 12 }}>
                  <div>
                    <span className="eyebrow" style={{ marginBottom: 4 }}>Ready-made combos</span>
                    <h3 className="section-title" style={{ fontSize: 19 }}>Fast Food Combos</h3>
                  </div>
                </div>
                <div className="budget-row">
                  {fastFoodCombos.map(dish => (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      restaurant={restById.get(dish.restaurant_id)}
                      user={user}
                      compact
                      onAdd={onAddDish}
                      onOpenRestaurant={onOpenRestaurantMenu}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="editorial-grid">
            <div className="skeleton" style={{ height: 250 }} />
            <div className="skeleton" style={{ height: 250 }} />
          </div>
        ) : (
          <div className="editorial-grid">
            {featuredPair.map(dish => {
              const rest = restById.get(dish.restaurant_id);
              const desc = rest
                ? `${rest.cuisine} from ${rest.name} · ${formatRupees(dish.price)}`
                : `Prepared fresh · ${formatRupees(dish.price)}`;
              return (
                <EditorialDishCard
                  key={dish.id}
                  dish={dish}
                  subtitle={desc}
                  onClick={() => onOpenRestaurantMenu(dish.restaurant_id)}
                />
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
