import type { Dish, User } from '../types';

export const DELIVERY_FEE = 30;
export const SUPPORTED_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
export const SUPPORTED_DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export const SUPPORTED_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'shellfish',
  'egg'
] as const;

export type DishSafetyResult = {
  allowed: boolean;
  reason?: string;
  kind?: 'allergen' | 'diet';
};

/**
 * UI-side reflection of server safety rules (server always enforces authoritatively).
 */
export function checkDishSafety(dish: Dish, user: User | null): DishSafetyResult {
  if (!user) return { allowed: true };

  const type = String(dish.veg_type || '').toLowerCase();
  if (user.diet === 'veg' && type !== 'veg') {
    return { allowed: false, kind: 'diet', reason: type === 'egg' ? 'Contains egg (veg profile)' : 'Non-veg dish' };
  }
  if (user.diet === 'eggetarian' && type === 'nonveg') {
    return { allowed: false, kind: 'diet', reason: 'Non-veg dish' };
  }
  if (user.diet === 'jain' && (type !== 'veg' || !dish.jain_friendly)) {
    return { allowed: false, kind: 'diet', reason: 'Not Jain-friendly' };
  }

  const userAllergens = Array.isArray(user.allergens) ? user.allergens : [];
  if (userAllergens.length > 0) {
    if (!Array.isArray(dish.allergens)) {
      return { allowed: false, kind: 'allergen', reason: 'Allergen info missing' };
    }
    const lower = dish.allergens.map(a => String(a).toLowerCase());
    const hit = userAllergens.find(a => lower.includes(a.toLowerCase()));
    if (hit) {
      return { allowed: false, kind: 'allergen', reason: `Contains ${hit.replace(/_/g, ' ')}` };
    }
  }

  return { allowed: true };
}

export function formatRupees(amount: number): string {
  return `₹${Math.round(Number(amount || 0))}`;
}

export function spiceLabel(level: number): string {
  if (level >= 4) return 'Spicy';
  if (level >= 3) return 'Medium';
  return 'Mild';
}

export function defaultVegModeForUser(user: User | null): boolean {
  if (!user) return false;
  return user.diet === 'veg' || user.diet === 'jain' || user.diet === 'eggetarian';
}
