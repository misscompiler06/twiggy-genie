import type { Dish } from '../types';

const DRINK_PATTERN =
  /\b(sparkling water|mineral water|packaged water|water|cold drink|soft drink|soda|cola|pepsi|coke|sprite|iced tea|lemonade|nimbu pani|lassi|chai|masala tea|green tea|tea|coffee|cold coffee|juice|shake|milkshake|smoothie|mojito|cooler|sharbat|buttermilk|chaas)\b/i;

const COMBO_PATTERN = /\bcombo\b|\bmeal box\b|\bplatter\b/i;

const SIDE_PATTERN =
  /\b(fries|french fries|wedge|garlic bread|nugget|samosa|kachori|vada pav|pav bhaji|pani puri|bhel|chaat|tikki|spring roll|momo|cutlet|pakora|onion ring)\b/i;

const MAIN_PATTERN =
  /\b(burger|pizza|sandwich|roll|wrap|pasta|noodle|fried rice|chow|manchurian)\b/i;

export function isDrinkDish(dish: Dish): boolean {
  return DRINK_PATTERN.test(dish.name);
}

export function isComboDish(dish: Dish): boolean {
  return !isDrinkDish(dish) && COMBO_PATTERN.test(dish.name);
}

export function isFastFoodSide(dish: Dish): boolean {
  return !isDrinkDish(dish) && !isComboDish(dish) && SIDE_PATTERN.test(dish.name);
}

export function isFastFoodMain(dish: Dish): boolean {
  return !isDrinkDish(dish) && !isComboDish(dish) && MAIN_PATTERN.test(dish.name);
}

export function uniqueDishesByName(list: Dish[]): Dish[] {
  const seen = new Set<string>();
  const out: Dish[] = [];
  for (const d of list) {
    const key = d.name.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}
