export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type User = {
  id: string;
  name: string;
  email: string;
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  address?: string;
  lat?: number;
  lng?: number;
};

export type Restaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description?: string;
  lat?: number;
  lng?: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  isOpenNow?: boolean;
  price_band: number;
  eta?: number;
  estimatedDeliveryMinutes?: number;
  distanceKm?: number;
  minPrice?: number | null;
};

export type Dish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  rating: number;
  image?: string | null;
};

export type FreeItem = {
  id: string;
  name: string;
  price: number;
  maxValue?: number;
  quantity?: number;
  note?: string;
};

export type Coupon = {
  code: string;
  label: string;
  discount: number;
  minSubtotal: number;
};

export type CartItem = {
  dishId: string;
  name: string;
  restaurantId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType?: string;
  spiceLevel?: number;
  prepMinutes?: number;
  allergens?: string[] | null;
  image?: string | null;
};

export type Cart = {
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  extraRestaurantFee?: number;
  restaurantCount?: number;
  total: number;
  restaurantIds?: string[];
  isNewUser?: boolean;
  freeItems?: FreeItem[];
  unlockedCoupons?: Coupon[];
  appliedCoupon?: Coupon | null;
  couponDiscount?: number;
  newYearUnlockedOnNextOrder?: boolean;
};

export type PageRoute = 'home' | 'restaurants' | 'chat' | 'orders' | 'about';
