import { useMemo, useState } from 'react';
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
  const [heroSrcIdx, setHeroSrcIdx] = useState(0);
  const heroSources = ['/images/hero.jpg', '/images/hero.png', HERO_FALLBACK_PHOTO];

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
    const picked: Dish[] = [];
    const seen = new Set<string>();
    for (const d of safe) {
      const base = d.name.replace(/\s*\(.*\)\s*$/, '').toLowerCase();
      if (seen.has(base)) continue;
      seen.add(base);
      picked.push(d);
      if (picked.length === 2) break;
    }
    return picked;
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
    return uniqueDishesByName(
      list.sort((a, b) => b.rating - a.rating || a.price - b.price)
    ).slice(0, 8);
  }, [category, cityDishes, foodType, jainOnly, priceCap]);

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
    } else if (sortBy === 'rating') {
      list = [...list].sort((a, b) => b.rating - a.rating);
    } else {
      // Recommended: prioritize safe dishes + variety of unique names
      const safe = [...list].sort((a, b) => {
        const sa = checkDishSafety(a, user).allowed ? 1 : 0;
        const sb = checkDishSafety(b, user).allowed ? 1 : 0;
        if (sa !== sb) return sb - sa;
        const aWiki = a.image?.includes('wikimedia') ? 1 : 0;
        const bWiki = b.image?.includes('wikimedia') ? 1 : 0;
        if (aWiki !== bWiki) return bWiki - aWiki;
        return b.rating - a.rating;
      });
      const unique: Dish[] = [];
      const seen = new Set<string>();
      for (const d of safe) {
        const key = d.name.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '');
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(d);
        if (unique.length >= 12) break;
      }
      return unique;
    }

    return list.slice(0, 12);
  }, [cityDishes, restById, category, foodType, jainOnly, priceCap, sortBy, user]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean) return;
    onAskGenie(clean);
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

      {/* Explore by category bar */}
      <section className="section-block" aria-labelledby="category-heading">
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
            {browsedDishes.slice(0, 8).map(dish => (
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
