import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Dish, Restaurant, User } from '../types';
import { checkDishSafety, formatRupees } from '../lib/safety';

type HomePageProps = {
  restaurants: Restaurant[];
  dishes: Dish[];
  user: User | null;
  loading: boolean;
  onAskGenie: (prompt: string) => void;
  onOpenRestaurants: (budgetOverride?: number) => void;
  onOpenRestaurantMenu: (restaurantId: string) => void;
  onAddDish: (dish: Dish) => void;
};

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
  onOpenRestaurantMenu
}: HomePageProps) {
  const [prompt, setPrompt] = useState('');
  const [heroSrcIdx, setHeroSrcIdx] = useState(0);
  const heroSources = ['/images/hero.png', '/images/hero.jpg'];

  const restById = useMemo(
    () => new Map(restaurants.map(r => [r.id, r])),
    [restaurants]
  );

  const activeCity = user?.city || 'Bengaluru';

  const cityDishes = useMemo(() => {
    const inCity = dishes.filter(d => restById.get(d.restaurant_id)?.city === activeCity);
    return inCity.length ? inCity : dishes;
  }, [dishes, restById, activeCity]);

  // Prefer dishes with clean Wikimedia/direct food photos and distinct names for the 2-column showcase.
  const featuredPair = useMemo(() => {
    const safe = [...cityDishes]
      .filter(d => checkDishSafety(d, user).allowed && Boolean(d.image))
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

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean) return;
    onAskGenie(clean);
  }

  return (
    <>
      {/* Hero — clean editorial split */}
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
            <span>Personalized recommendations made for you.</span>
          </p>
        </div>

        <div className="hero-visual">
          {heroSrcIdx < heroSources.length ? (
            <img
              src={heroSources[heroSrcIdx]}
              alt="Fresh pesto farfalle pasta bowl with cherry tomatoes"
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

        {loading ? (
          <div className="editorial-grid">
            <div className="skeleton" style={{ height: 270 }} />
            <div className="skeleton" style={{ height: 270 }} />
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
