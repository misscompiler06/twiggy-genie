import { useMemo, useState } from 'react';
import type { Dish, Restaurant, User } from '../types';
import {
  isComboDish,
  isDrinkDish,
  isFastFoodMain,
  isFastFoodSide,
  uniqueDishesByName
} from '../lib/categories';
import { checkDishSafety, formatRupees } from '../lib/safety';

type ComboBuilderProps = {
  dishes: Dish[];
  restaurants: Restaurant[];
  user: User | null;
  onAddCombo: (dishes: Dish[]) => Promise<void>;
};

export function ComboBuilder({ dishes, restaurants, user, onAddCombo }: ComboBuilderProps) {
  const restById = useMemo(
    () => new Map(restaurants.map(r => [r.id, r])),
    [restaurants]
  );

  const safeOpen = useMemo(
    () =>
      dishes.filter(d => {
        const rest = restById.get(d.restaurant_id);
        return (!rest || rest.is_open) && checkDishSafety(d, user).allowed;
      }),
    [dishes, restById, user]
  );

  const mains = useMemo(() => {
    const matched = safeOpen.filter(isFastFoodMain).sort((a, b) => a.price - b.price || b.rating - a.rating);
    const pool = matched.length ? matched : safeOpen.filter(d => !isDrinkDish(d) && !isComboDish(d));
    return uniqueDishesByName(pool).slice(0, 12);
  }, [safeOpen]);

  const sides = useMemo(() => {
    const matched = safeOpen.filter(isFastFoodSide).sort((a, b) => a.price - b.price || b.rating - a.rating);
    const pool = matched.length ? matched : safeOpen.filter(d => !isDrinkDish(d) && !isComboDish(d));
    return uniqueDishesByName(pool).slice(0, 12);
  }, [safeOpen]);

  const drinks = useMemo(() => {
    const matched = safeOpen.filter(isDrinkDish).sort((a, b) => a.price - b.price || b.rating - a.rating);
    return uniqueDishesByName(matched).slice(0, 12);
  }, [safeOpen]);

  const [mainId, setMainId] = useState<string>('');
  const [sideId, setSideId] = useState<string>('');
  const [drinkId, setDrinkId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const selectedMain = mains.find(d => d.id === mainId) || null;
  const selectedSide = sides.find(d => d.id === sideId) || null;
  const selectedDrink = drinks.find(d => d.id === drinkId) || null;

  const chosen = [selectedMain, selectedSide, selectedDrink].filter(Boolean) as Dish[];
  const subtotal = chosen.reduce((sum, d) => sum + d.price, 0);
  const restIds = [...new Set(chosen.map(d => d.restaurant_id))];
  const extraFee = restIds.length > 1 ? (restIds.length - 1) * 33 : 0;

  async function handleAddCombo() {
    if (chosen.length < 2) return;
    setBusy(true);
    try {
      await onAddCombo(chosen);
      setMainId('');
      setSideId('');
      setDrinkId('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="combo-builder">
      <div className="combo-builder-head">
        <div>
          <span className="eyebrow" style={{ marginBottom: 4 }}>Custom combo</span>
          <h3 className="combo-builder-title">Build your own combo</h3>
        </div>
        <span className="honesty-note">
          Pick at least 2 items. Same restaurant = ₹30 delivery; extra restaurants = +₹33 each.
        </span>
      </div>

      <div className="combo-steps">
        <div className="filter-field">
          <label htmlFor="combo-main">1. Main</label>
          <select id="combo-main" value={mainId} onChange={e => setMainId(e.target.value)}>
            <option value="">Choose a main…</option>
            {mains.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({formatRupees(d.price)}) — {restById.get(d.restaurant_id)?.name || d.restaurant_id}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-field">
          <label htmlFor="combo-side">2. Side</label>
          <select id="combo-side" value={sideId} onChange={e => setSideId(e.target.value)}>
            <option value="">Choose a side…</option>
            {sides.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({formatRupees(d.price)}) — {restById.get(d.restaurant_id)?.name || d.restaurant_id}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-field">
          <label htmlFor="combo-drink">3. Drink</label>
          <select id="combo-drink" value={drinkId} onChange={e => setDrinkId(e.target.value)}>
            <option value="">Choose a drink…</option>
            {drinks.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({formatRupees(d.price)}) — {restById.get(d.restaurant_id)?.name || d.restaurant_id}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="combo-footer">
        <div className="combo-summary">
          {chosen.length === 0 ? (
            <span className="honesty-note">Select a main, side, and/or drink to see your combo price.</span>
          ) : (
            <>
              <strong>
                {chosen.map(d => d.name).join(' + ')}
              </strong>
              <span className="honesty-note">
                Items {formatRupees(subtotal)}
                {extraFee > 0 ? ` · Multi-restaurant +${formatRupees(extraFee)}` : ' · Same restaurant'}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          className="btn-accent"
          disabled={chosen.length < 2 || busy}
          onClick={handleAddCombo}
        >
          {busy
            ? 'Adding…'
            : chosen.length >= 2
              ? `Add Combo (${formatRupees(subtotal)})`
              : 'Pick 2+ items'}
        </button>
      </div>
    </div>
  );
}
