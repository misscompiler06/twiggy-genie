import { useState } from 'react';
import type { Dish, Restaurant, User } from '../types';
import { checkDishSafety, formatRupees, spiceLabel } from '../lib/safety';

type DishCardProps = {
  dish: Dish;
  restaurant?: Restaurant;
  user: User | null;
  budget?: number;
  compact?: boolean;
  onAdd?: (dish: Dish) => void;
  onOpenRestaurant?: (restaurantId: string) => void;
};

function DarkDishPlaceholder({ name }: { name: string }) {
  return (
    <div className="dark-placeholder" role="img" aria-label={name}>
      <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.65">
        <path d="M3 13a9 9 0 0 1 18 0" />
        <path d="M2 13h20" />
        <path d="M12 4v1" />
        <path d="M5 17h14" />
      </svg>
      <span>{name}</span>
    </div>
  );
}

export function DishCard({
  dish,
  restaurant,
  user,
  budget,
  compact = false,
  onAdd,
  onOpenRestaurant
}: DishCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safety = checkDishSafety(dish, user);
  const effectiveBudget = budget ?? user?.budget;
  const overBudget = effectiveBudget !== undefined && dish.price > effectiveBudget;
  const eta = restaurant?.eta ?? restaurant?.estimatedDeliveryMinutes;

  const oneLineDesc = [
    restaurant?.name,
    restaurant?.cuisine,
    `${spiceLabel(dish.spice_level)} (${dish.spice_level}/5)`,
    `${dish.prep_minutes}m prep`
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <article
      className={`dish-card${!safety.allowed ? ' is-blocked' : ''}`}
      data-testid="dish-card"
      data-dish-id={dish.id}
      data-price={dish.price}
    >
      <div className="dish-media">
        {dish.image && !imgFailed ? (
          <img
            src={dish.image}
            alt={dish.name}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <DarkDishPlaceholder name={dish.name} />
        )}
        <span className="dish-price-pill">{formatRupees(dish.price)}</span>
      </div>

      <div className="dish-body">
        <div className="dish-title-row">
          <h3 className="dish-name">
            <span
              className={`diet-dot ${dish.veg_type}`}
              title={dish.veg_type === 'veg' ? 'Vegetarian' : dish.veg_type === 'egg' ? 'Contains egg' : 'Non-vegetarian'}
              aria-label={dish.veg_type}
            />
            <span>{dish.name}</span>
          </h3>
          {dish.rating > 0 && (
            <span
              style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}
              aria-label={`Rated ${dish.rating}`}
            >
              ★ {dish.rating.toFixed(1)}
            </span>
          )}
        </div>

        <p className="dish-desc" title={oneLineDesc}>
          {onOpenRestaurant && restaurant ? (
            <button
              type="button"
              className="dish-desc-link"
              onClick={() => onOpenRestaurant(restaurant.id)}
            >
              {oneLineDesc}
            </button>
          ) : (
            oneLineDesc
          )}
        </p>

        {!safety.allowed && safety.reason && (
          <div className="blocked-reason" role="status">
            {safety.reason}
          </div>
        )}

        <div className="dish-meta-row">
          <div className="dish-chips">
            {dish.jain_friendly && dish.veg_type === 'veg' && (
              <span className="pill ok">Jain</span>
            )}
            {eta !== undefined && !compact && (
              <span className="pill">~{eta} min</span>
            )}
            {overBudget && (
              <span className="pill warn">Over budget</span>
            )}
          </div>

          {onAdd && (
            <button
              type="button"
              className="btn-add"
              disabled={!safety.allowed}
              onClick={() => onAdd(dish)}
              aria-label={safety.allowed ? `Add ${dish.name} to cart` : `${dish.name} unavailable: ${safety.reason}`}
            >
              {safety.allowed ? 'Add' : 'Blocked'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
