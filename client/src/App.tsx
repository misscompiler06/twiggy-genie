import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import './App.css';

const API = 'https://twiggy-genie-kx30.onrender.com/api';

type Restaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description?: string;
  rating?: number;
  open_hours?: string;
  is_open?: boolean;
  price_band?: number;
};

type Dish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly?: boolean;
  spice_level?: string | number;
  allergens?: string[];
  price: number;
  prep_minutes?: number;
  rating?: number;
  image?: string;
};

type AuthUser = {
  id?: string;
  name: string;
  email: string;
  city?: string;
  diet?: string;
  allergens?: string[];
  budget?: number;
};

type CartItem = {
  dishId: string;
  name: string;
  restaurantId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType?: string;
  allergens?: string[];
};

type Cart = {
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
};

type Order = {
  id: string;
  orderId?: string;
  status: string;
  total: number;
  restaurant?: { name?: string };
  items?: { name: string; quantity: number; lineTotal?: number }[];
  estimatedDeliveryMinutes?: number;
  createdAt?: string;
};

const DIETS = ['veg', 'nonveg', 'jain', 'eggetarian'];
const ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'shellfish',
  'egg',
];

const CATEGORIES = [
  { name: 'All', emoji: '🍽️' },
  { name: 'Biryani', emoji: '🍛' },
  { name: 'Pizza', emoji: '🍕' },
  { name: 'Burger', emoji: '🍔' },
  { name: 'Fast Food', emoji: '🍟' },
  { name: 'South Indian', emoji: '🥘' },
  { name: 'Chinese', emoji: '🥡' },
  { name: 'Desserts', emoji: '🍰' },
  { name: 'Drinks', emoji: '🥤' },
];

const FOOD_IMAGES: Record<string, string> = {
  biryani: 'https://images.unsplash.com/photo-1563379091339-03246963d96c?w=900&auto=format&fit=crop&q=85',
  pizza: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=900&auto=format&fit=crop&q=85',
  burger: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=900&auto=format&fit=crop&q=85',
  dosa: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?w=900&auto=format&fit=crop&q=85',
  momo: 'https://images.unsplash.com/photo-1563245372-f21724e3856d?w=900&auto=format&fit=crop&q=85',
  noodles: 'https://images.unsplash.com/photo-1569718212165-3a8278d346e5?w=900&auto=format&fit=crop&q=85',
  chinese: 'https://images.unsplash.com/photo-1585032226651-759b368d7246?w=900&auto=format&fit=crop&q=85',
  pasta: 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?w=900&auto=format&fit=crop&q=85',
  sandwich: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=900&auto=format&fit=crop&q=85',
  fries: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=900&auto=format&fit=crop&q=85',
  cake: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=900&auto=format&fit=crop&q=85',
  iceCream: 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=900&auto=format&fit=crop&q=85',
  dessert: 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?w=900&auto=format&fit=crop&q=85',
  drink: 'https://images.unsplash.com/photo-1544145945-f90425340c7e?w=900&auto=format&fit=crop&q=85',
  default: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=900&auto=format&fit=crop&q=85',
};

function getDishImage(dish: Dish) {
  if (dish.image) return dish.image;

  const name = dish.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ');

  // Match specific dishes before broad cuisine keywords.
  if (name.includes('momo') || name.includes('dumpling')) return FOOD_IMAGES.momo;
  if (name.includes('noodle') || name.includes('chow mein') || name.includes('chowmein') || name.includes('ramen')) return FOOD_IMAGES.noodles;
  if (name.includes('biryani') || name.includes('pulao')) return FOOD_IMAGES.biryani;
  if (name.includes('pizza')) return FOOD_IMAGES.pizza;
  if (name.includes('burger')) return FOOD_IMAGES.burger;
  if (name.includes('dosa') || name.includes('idli') || name.includes('uttapam') || name.includes('vada')) return FOOD_IMAGES.dosa;
  if (name.includes('pasta') || name.includes('macaroni') || name.includes('spaghetti')) return FOOD_IMAGES.pasta;
  if (name.includes('sandwich') || name.includes('sub')) return FOOD_IMAGES.sandwich;
  if (name.includes('fries') || name.includes('french fry')) return FOOD_IMAGES.fries;
  if (name.includes('ice cream') || name.includes('icecream') || name.includes('gelato')) return FOOD_IMAGES.iceCream;
  if (name.includes('cake') || name.includes('pastry') || name.includes('brownie') || name.includes('cupcake')) return FOOD_IMAGES.cake;
  if (name.includes('sweet') || name.includes('dessert') || name.includes('gulab jamun') || name.includes('rasmalai')) return FOOD_IMAGES.dessert;
  if (name.includes('manchurian') || name.includes('fried rice') || name.includes('spring roll') || name.includes('chinese')) return FOOD_IMAGES.chinese;
  if (name.includes('juice') || name.includes('shake') || name.includes('smoothie') || name.includes('coffee') || name.includes('drink') || name.includes('lassi') || name.includes('milk') || name.includes('soda') || name.includes('cola')) return FOOD_IMAGES.drink;

  return FOOD_IMAGES.default;
}

async function apiRequest(
  path: string,
  options: RequestInit = {},
  token?: string | null,
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || data.error || 'Something went wrong.');
  }

  return data;
}

function money(amount = 0) {
  return `₹${Number(amount).toFixed(0)}`;
}

function App() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [dietFilter, setDietFilter] = useState('all');
  const [jainOnly, setJainOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState('1000');
  const [sortBy, setSortBy] = useState('recommended');

  const [selectedDish, setSelectedDish] = useState<Dish | null>(null);
  const [selectedRestaurant, setSelectedRestaurant] =
    useState<Restaurant | null>(null);

  const [token, setToken] = useState<string | null>(
    localStorage.getItem('twiggy_token'),
  );
  const [user, setUser] = useState<AuthUser | null>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authCity, setAuthCity] = useState('');
  const [authDiet, setAuthDiet] = useState('veg');
  const [authBudget, setAuthBudget] = useState('500');
  const [authAllergens, setAuthAllergens] = useState<string[]>([]);

  const [cart, setCart] = useState<Cart>({
    items: [],
    subtotal: 0,
    deliveryFee: 0,
    total: 0,
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [comboOpen, setComboOpen] = useState(false);
  const [comboRestaurantId, setComboRestaurantId] = useState('');
  const [comboMainId, setComboMainId] = useState('');
  const [comboSideId, setComboSideId] = useState('');
  const [comboDrinkId, setComboDrinkId] = useState('');

  const [toast, setToast] = useState('');
  const [checkoutPreview, setCheckoutPreview] = useState<any>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [highValueAcknowledged, setHighValueAcknowledged] = useState(false);

  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);

  const [activeTab, setActiveTab] = useState<'home' | 'about'>('home');
  const [tabTransition, setTabTransition] = useState<
    'closing' | 'opening' | ''
  >('');

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(''), 2800);
  }

  function changeTab(nextTab: 'home' | 'about') {
    if (nextTab === activeTab || tabTransition === 'closing') return;

    setTabTransition('closing');
    window.setTimeout(() => {
      setActiveTab(nextTab);
      setTabTransition('opening');
      window.setTimeout(() => setTabTransition(''), 260);
    }, 180);
  }

  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return;

    const ring = document.querySelector<HTMLElement>('.cursor-ring');
    const dot = document.querySelector<HTMLElement>('.cursor-dot');
    if (!ring || !dot) return;

    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let ringX = targetX;
    let ringY = targetY;
    let frame = 0;

    const renderCursor = () => {
      ringX += (targetX - ringX) * 0.16;
      ringY += (targetY - ringY) * 0.16;
      ring.style.transform = `translate3d(${ringX - 14}px, ${ringY - 14}px, 0)`;
      frame = window.requestAnimationFrame(renderCursor);
    };

    const onPointerMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      dot.style.transform = `translate3d(${targetX - 3}px, ${targetY - 3}px, 0)`;
      ring.classList.add('cursor-visible');
      dot.classList.add('cursor-visible');
    };

    const onPointerOver = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('button, a, input, select, [role="button"]')
      ) {
        ring.classList.add('cursor-hover');
      }
    };

    const onPointerOut = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('button, a, input, select, [role="button"]')
      ) {
        ring.classList.remove('cursor-hover');
      }
    };

    const onPointerLeave = () => {
      ring.classList.remove('cursor-visible');
      dot.classList.remove('cursor-visible');
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerout', onPointerOut);
    document.documentElement.addEventListener('mouseleave', onPointerLeave);
    frame = window.requestAnimationFrame(renderCursor);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);
    };
  }, []);

  async function loadCart(currentToken = token) {
    if (!currentToken) return;

    setCartLoading(true);
    try {
      const data = await apiRequest('/cart', {}, currentToken);
      const incoming = data.cart || {};

      setCart({
        items: incoming.items || [],
        subtotal: Number(incoming.subtotal || 0),
        deliveryFee: Number(incoming.deliveryFee || 0),
        total: Number(incoming.total || 0),
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load cart.');
    } finally {
      setCartLoading(false);
    }
  }

  async function loadHomeData() {
    setLoading(true);
    setPageError('');

    try {
      const [restaurantData, dishData] = await Promise.all([
        apiRequest('/restaurants'),
        apiRequest('/search/dishes'),
      ]);

      setRestaurants(restaurantData.restaurants || []);
      setDishes(dishData.dishes || []);
    } catch (error) {
      setPageError(
        error instanceof Error
          ? error.message
          : 'Unable to load food right now.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHomeData();
  }, []);

  useEffect(() => {
    async function restoreSession() {
      if (!token) return;

      try {
        const data = await apiRequest('/auth/profile', {}, token);
        setUser(data.user);
        await loadCart(token);
      } catch {
        localStorage.removeItem('twiggy_token');
        setToken(null);
        setUser(null);
      }
    }

    restoreSession();
  }, []);

  useEffect(() => {
    if (!selectedDish) {
      setSelectedRestaurant(null);
      return;
    }

    const restaurant = restaurants.find(
      (item) => item.id === selectedDish.restaurant_id,
    );

    setSelectedRestaurant(restaurant || null);
  }, [selectedDish, restaurants]);

  const restaurantById = useMemo(() => {
    const map = new Map<string, Restaurant>();
    restaurants.forEach((restaurant) => map.set(restaurant.id, restaurant));
    return map;
  }, [restaurants]);

  const comboRestaurants = useMemo(
    () =>
      restaurants.filter(
        (restaurant) =>
          restaurant.is_open !== false &&
          dishes.some(
            (dish) =>
              dish.restaurant_id === restaurant.id &&
              (dish.name.toLowerCase().includes('pizza') ||
                dish.name.toLowerCase().includes('burger')),
          ),
      ),
    [dishes, restaurants],
  );

  const comboRestaurantDishes = useMemo(
    () =>
      dishes.filter((dish) => dish.restaurant_id === comboRestaurantId),
    [comboRestaurantId, dishes],
  );

  const comboMains = useMemo(
    () =>
      comboRestaurantDishes.filter((dish) => {
        const name = dish.name.toLowerCase();
        return name.includes('pizza') || name.includes('burger');
      }),
    [comboRestaurantDishes],
  );

  const comboSides = useMemo(
    () =>
      comboRestaurantDishes.filter((dish) => {
        const name = dish.name.toLowerCase();
        return name.includes('fries') || name.includes('sandwich');
      }),
    [comboRestaurantDishes],
  );

  const comboDrinks = useMemo(
    () =>
      comboRestaurantDishes.filter((dish) => {
        const name = dish.name.toLowerCase();
        return (
          name.includes('soft drink') ||
          name.includes('cold drink') ||
          name.includes('cola') ||
          name.includes('soda') ||
          name.includes('iced tea') ||
          name.includes('sparkling water')
        );
      }),
    [comboRestaurantDishes],
  );

  const comboMain = comboMains.find((dish) => dish.id === comboMainId);
  const comboSide = comboSides.find((dish) => dish.id === comboSideId);
  const comboDrink = comboDrinks.find((dish) => dish.id === comboDrinkId);
  const comboTotal =
    Number(comboMain?.price || 0) +
    Number(comboSide?.price || 0) +
    Number(comboDrink?.price || 0);

  const filteredDishes = useMemo(() => {
    let result = [...dishes];

    if (category !== 'All') {
      const key = category.toLowerCase();
      result = result.filter((dish) => {
        const name = dish.name.toLowerCase();
        const restaurant = restaurantById.get(dish.restaurant_id);
        const cuisine = restaurant?.cuisine?.toLowerCase() || '';

        if (key === 'south indian') {
          return (
            name.includes('dosa') ||
            name.includes('idli') ||
            name.includes('uttapam') ||
            cuisine.includes('south')
          );
        }

        if (key === 'chinese') {
          const isDrink = (
            name.includes('juice') ||
            name.includes('shake') ||
            name.includes('smoothie') ||
            name.includes('coffee') ||
            name.includes('drink') ||
            name.includes('milk') ||
            name.includes('lassi') ||
            name.includes('soda') ||
            name.includes('cola') ||
            name.includes('tea') ||
            name.includes('water')
          );

          if (isDrink) return false;

          return (
            name.includes('noodle') ||
            name.includes('momo') ||
            name.includes('manchurian') ||
            cuisine.includes('chinese')
          );
        }

        if (key === 'desserts') {
          return (
            name.includes('cake') ||
            name.includes('ice cream') ||
            name.includes('brownie') ||
            name.includes('sweet') ||
            name.includes('dessert') ||
            name.includes('gulab jamun') ||
            name.includes('rasmalai') ||
            name.includes('custard') ||
            name.includes('chikki')
          );
        }

        if (key === 'fast food') {
          return (
            name.includes('pizza') ||
            name.includes('burger') ||
            name.includes('fries') ||
            name.includes('sandwich')
          );
        }

        if (key === 'drinks') {
          const isDessert = (
            name.includes('brownie') ||
            name.includes('cake') ||
            name.includes('pastry') ||
            name.includes('sweet') ||
            name.includes('dessert') ||
            name.includes('gulab jamun') ||
            name.includes('rasmalai') ||
            name.includes('custard') ||
            name.includes('chikki')
          );

          if (isDessert) return false;

          return (
            name.includes('juice') ||
            name.includes('shake') ||
            name.includes('coffee') ||
            name.includes('drink') ||
            name.includes('milk') ||
            name.includes('lassi') ||
            name.includes('soda') ||
            name.includes('cola') ||
            name.includes('smoothie')
          );
        }

        return name.includes(key);
      });
    }

    if (dietFilter !== 'all') {
      if (dietFilter === 'veg') {
        result = result.filter((dish) => dish.veg_type === 'veg');
      } else if (dietFilter === 'nonveg') {
        result = result.filter((dish) => dish.veg_type === 'nonveg');
      } else if (dietFilter === 'egg') {
        result = result.filter((dish) => dish.veg_type === 'egg');
      }
    }

    if (jainOnly) {
      result = result.filter(
        (dish) => dish.veg_type === 'veg' && dish.jain_friendly === true,
      );
    }

    const priceLimit = Number(maxPrice);
    if (Number.isFinite(priceLimit)) {
      result = result.filter((dish) => Number(dish.price) <= priceLimit);
    }

    const searchTerm = search.trim().toLowerCase();

    if (searchTerm) {
      result = result.filter((dish) => {
        const restaurant = restaurantById.get(dish.restaurant_id);

        return (
          dish.name.toLowerCase().includes(searchTerm) ||
          (restaurant?.name || '').toLowerCase().includes(searchTerm) ||
          (restaurant?.cuisine || '').toLowerCase().includes(searchTerm)
        );
      });
    }

    if (
      category === 'Pizza' ||
      category === 'Burger' ||
      category === 'Fast Food'
    ) {
      const seenNames = new Set<string>();
      result = result.filter((dish) => {
        const key = dish.name.trim().toLowerCase();
        if (seenNames.has(key)) return false;
        seenNames.add(key);
        return true;
      });
    }

    if (sortBy === 'price-low') {
      result.sort((a, b) => a.price - b.price);
    } else if (sortBy === 'price-high') {
      result.sort((a, b) => b.price - a.price);
    } else if (sortBy === 'rating') {
      result.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    return result;
  }, [
    dishes,
    category,
    dietFilter,
    jainOnly,
    maxPrice,
    search,
    sortBy,
    restaurantById,
  ]);

  const searchRestaurantGroups = useMemo(() => {
    if (!search.trim()) return [];

    const grouped = new Map<
      string,
      { restaurant: Restaurant; dishes: Dish[] }
    >();

    filteredDishes.forEach((dish) => {
      const restaurant = restaurantById.get(dish.restaurant_id);
      if (!restaurant) return;

      const existing = grouped.get(restaurant.id);
      const item = existing || { restaurant, dishes: [] };
      const normalizedName = dish.name.trim().toLowerCase();

      if (!item.dishes.some(
        (current) => current.name.trim().toLowerCase() === normalizedName,
      )) {
        item.dishes.push(dish);
      }

      grouped.set(restaurant.id, item);
    });

    return [...grouped.values()]
      .map((group) => ({
        ...group,
        dishes: group.dishes.sort(
          (a, b) => Number(b.rating || 0) - Number(a.rating || 0),
        ),
      }))
      .sort(
        (a, b) =>
          Number(b.restaurant.rating || 0) -
          Number(a.restaurant.rating || 0),
      );
  }, [filteredDishes, restaurantById, search]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const elements = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.hero-copy, .hero-photo, .campaign-card, .section-heading, .category-list, .dish-section-heading, .dish-card, .restaurant-menu-section, .genie-banner, .site-footer',
      ),
    );

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('reveal-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px' },
    );

    elements.forEach((element) => {
      element.classList.add('reveal-ready');
      observer.observe(element);
    });

    return () => observer.disconnect();
  }, [activeTab, filteredDishes.length, searchRestaurantGroups.length]);

  const cartCount = cart.items.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0,
  );

  function openAuth(mode: 'login' | 'signup' = 'login') {
    setAuthMode(mode);
    setAuthError('');
    setAuthOpen(true);
  }

  function handleSearchChange(value: string) {
    const wasEmpty = !search.trim();
    setSearch(value);

    if (wasEmpty && value.trim()) {
      window.setTimeout(() => {
        document
          .getElementById('discover')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
  }

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError('');

    try {
      const body =
        authMode === 'login'
          ? {
              email: authEmail,
              password: authPassword,
            }
          : {
              name: authName,
              email: authEmail,
              password: authPassword,
              city: authCity,
              diet: authDiet,
              allergens: authAllergens,
              budget: Number(authBudget),
            };

      const data = await apiRequest(
        `/auth/${authMode}`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );

      localStorage.setItem('twiggy_token', data.token);
      setToken(data.token);
      setUser(data.user);
      setAuthOpen(false);
      setAuthPassword('');
      notify(`Welcome${data.user?.name ? `, ${data.user.name}` : ''}!`);

      await loadCart(data.token);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Authentication failed.',
      );
    } finally {
      setAuthLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('twiggy_token');
    setToken(null);
    setUser(null);
    setCart({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });
    setCheckoutPreview(null);
    setOrdersOpen(false);
    notify('You have been logged out.');
  }

  async function addToCart(dish: Dish) {
    if (!token) {
      setSelectedDish(dish);
      openAuth('login');
      notify('Login to add food to your cart.');
      return;
    }

    try {
      await apiRequest(
        '/cart/items',
        {
          method: 'POST',
          body: JSON.stringify({ dishId: dish.id, quantity: 1 }),
        },
        token,
      );

      await loadCart();
      setSelectedDish(null);
      setCartOpen(true);
      notify('Added to your cart!');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not add item.');
    }
  }

  function chooseComboRestaurant(restaurantId: string) {
    setComboRestaurantId(restaurantId);
    const restaurantDishes = dishes.filter(
      (dish) => dish.restaurant_id === restaurantId,
    );
    const main = restaurantDishes.find((dish) => {
      const name = dish.name.toLowerCase();
      return name.includes('pizza') || name.includes('burger');
    });
    const side = restaurantDishes.find((dish) => {
      const name = dish.name.toLowerCase();
      return name.includes('fries') || name.includes('sandwich');
    });
    const drink = restaurantDishes.find((dish) => {
      const name = dish.name.toLowerCase();
      return (
        name.includes('soft drink') ||
        name.includes('cold drink') ||
        name.includes('cola') ||
        name.includes('soda') ||
        name.includes('iced tea') ||
        name.includes('sparkling water')
      );
    });

    setComboMainId(main?.id || '');
    setComboSideId(side?.id || '');
    setComboDrinkId(drink?.id || '');
  }

  function openComboBuilder() {
    chooseComboRestaurant(comboRestaurants[0]?.id || '');
    setComboOpen(true);
  }

  async function addComboToCart() {
    if (!token) {
      setComboOpen(false);
      openAuth('login');
      notify('Login to add your combo to the cart.');
      return;
    }

    if (!comboMain || !comboSide || !comboDrink) {
      notify('Choose a main, side and drink for your combo.');
      return;
    }

    if (
      cart.items.length > 0 &&
      cart.items[0].restaurantId !== comboMain.restaurant_id
    ) {
      notify('Clear your cart before adding a combo from another restaurant.');
      return;
    }

    try {
      for (const dish of [comboMain, comboSide, comboDrink]) {
        await apiRequest(
          '/cart/items',
          {
            method: 'POST',
            body: JSON.stringify({ dishId: dish.id, quantity: 1 }),
          },
          token,
        );
      }

      await loadCart();
      setComboOpen(false);
      setCartOpen(true);
      notify('Your custom combo was added!');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not add combo.');
    }
  }

  async function updateCartItem(dishId: string, quantity: number) {
    if (!token) return;

    try {
      if (quantity <= 0) {
        await apiRequest(
          `/cart/items/${dishId}`,
          { method: 'DELETE' },
          token,
        );
      } else {
        await apiRequest(
          `/cart/items/${dishId}`,
          {
            method: 'PUT',
            body: JSON.stringify({ quantity }),
          },
          token,
        );
      }

      await loadCart();
      setCheckoutPreview(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Cart update failed.');
    }
  }

  async function clearCart() {
    if (!token) return;

    try {
      await apiRequest('/cart', { method: 'DELETE' }, token);
      setCart({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });
      setCheckoutPreview(null);
      notify('Cart cleared.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not clear cart.');
    }
  }

  async function startCheckout() {
    if (!token) {
      openAuth('login');
      return;
    }

    if (!cart.items.length) {
      notify('Your cart is empty.');
      return;
    }

    setCheckoutLoading(true);
    setCheckoutPreview(null);
    setHighValueAcknowledged(false);

    try {
      const data = await apiRequest(
        '/orders/preview',
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
        token,
      );

      setCheckoutPreview(data);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Checkout preview failed.');
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function confirmOrder() {
    if (!token || !checkoutPreview?.confirmationId) return;

    setCheckoutLoading(true);

    try {
      const data = await apiRequest(
        '/orders/place',
        {
          method: 'POST',
          body: JSON.stringify({
            confirmationId: checkoutPreview.confirmationId,
          }),
        },
        token,
      );

      setCheckoutPreview(null);
      setCart({ items: [], subtotal: 0, deliveryFee: 0, total: 0 });
      setActiveOrder(data.order);
      notify('Your order has been placed!');
      await loadCart();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not place order.');
      setCheckoutPreview(null);
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function loadOrders() {
    if (!token) {
      openAuth('login');
      return;
    }

    setOrdersLoading(true);
    setOrdersOpen(true);

    try {
      const data = await apiRequest('/orders', {}, token);
      setOrders(data.orders || []);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load orders.');
    } finally {
      setOrdersLoading(false);
    }
  }

  async function trackOrder(orderId: string) {
    if (!token) return;

    try {
      const data = await apiRequest(`/orders/${orderId}`, {}, token);
      setActiveOrder(data.order);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not track order.');
    }
  }

  async function cancelOrder(orderId: string) {
    if (!token) return;

    try {
      const data = await apiRequest(
        `/orders/${orderId}/cancel`,
        { method: 'POST' },
        token,
      );

      setActiveOrder(data.order || null);
      notify(data.message || 'Order cancellation requested.');
      await loadOrders();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not cancel order.');
    }
  }

  function toggleAllergen(allergen: string) {
    setAuthAllergens((current) =>
      current.includes(allergen)
        ? current.filter((item) => item !== allergen)
        : [...current, allergen],
    );
  }

  function getOrderId(order: Order) {
    return order.id || order.orderId || '';
  }

  function renderDishCard(dish: Dish) {
    return (
      <article className="dish-card" key={dish.id}>
        <button
          className="dish-image-button"
          onClick={() => setSelectedDish(dish)}
          aria-label={`View ${dish.name}`}
        >
          <img
            src={getDishImage(dish)}
            alt={dish.name}
            loading="lazy"
            onError={(event) => {
              const image = event.currentTarget;
              if (image.dataset.fallbackApplied === 'true') {
                image.style.visibility = 'hidden';
                return;
              }
              image.dataset.fallbackApplied = 'true';
              image.src = FOOD_IMAGES.default;
            }}
          />
          <span className="dish-rating">
            ⭐ {Number(dish.rating || 0).toFixed(1)}
          </span>
        </button>

        <div className="dish-card-content">
          <div className="dish-title-row">
            <span
              className={`food-type-dot ${dish.veg_type}`}
              title={dish.veg_type}
            />
            <h3>{dish.name}</h3>
            {dish.name.toLowerCase().includes('combo') && (
              <span className="combo-badge">Combo</span>
            )}
          </div>

          <p className="dish-cuisine">
            {restaurantById.get(dish.restaurant_id)?.cuisine ||
              'Delicious food'}
          </p>

          <div className="dish-card-bottom">
            <strong>{money(dish.price)}</strong>
            <button onClick={() => setSelectedDish(dish)}>View dish</button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="twiggy-app">
      <span className="cursor-ring" aria-hidden="true" />
      <span className="cursor-dot" aria-hidden="true" />
      <header className="navbar">
        <button className="brand" onClick={() => changeTab('home')}>
          <span className="brand-icon">✳</span>
          twiggy<span className="brand-dot">.</span>
        </button>

        <nav className="nav-links">
          <button
            className={activeTab === 'home' ? 'nav-active' : ''}
            onClick={() => changeTab('home')}
          >
            Home
          </button>
          <button onClick={loadOrders}>My Orders</button>
          <button
            className={activeTab === 'about' ? 'nav-active' : ''}
            onClick={() => changeTab('about')}
          >
            About
          </button>
        </nav>

        <div className="nav-actions">
          {user ? (
            <>
              <span className="welcome-user">Hi, {user.name.split(' ')[0]}</span>
              <button className="nav-login" onClick={logout}>
                Logout
              </button>
            </>
          ) : (
            <button className="nav-login" onClick={() => openAuth('login')}>
              Login / Sign up
            </button>
          )}

          <button className="cart-nav-button" onClick={() => setCartOpen(true)}>
            🛒 <span>Cart</span>
            <b>{cartCount}</b>
          </button>
        </div>
      </header>

      <div
        key={activeTab}
        className={`tab-content ${tabTransition}`}
      >
      {activeTab === 'home' ? (
        <main>
          <section className="hero-section">
            <div className="hero-copy">
              <span className="eyebrow">YOUR FOOD. YOUR MOOD.</span>
              <h1>
                Cravings, meet
                <span> good taste.</span>
              </h1>
              <p>
                Tell Twiggy what you feel like eating. Discover dishes that
                match your taste, budget and mood.
              </p>

              <div className="hero-search">
                <span>⌕</span>
                <input
                  value={search}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  placeholder="Search biryani, pizza, restaurants..."
                />
                {search && (
                  <button onClick={() => setSearch('')}>Clear</button>
                )}
              </div>

              <div className="hero-meta">
                <span>✦ Food discovery made simple</span>
                <span>✦ Clear prices at checkout</span>
              </div>
            </div>

            <div className="hero-art">
              <figure className="hero-photo">
                <img
                  src={FOOD_IMAGES.default}
                  alt="Fresh food arranged on a table"
                />
                <figcaption>Fresh picks, thoughtfully chosen.</figcaption>
              </figure>
            </div>
          </section>

          <section className="campaign-section">
            <div className="campaign-card christmas-card">
              <div>
                <span className="campaign-tag">SEASONAL COLLECTION</span>
                <h2>Christmas Specials 🎄</h2>
                <p>Comfort food, festive treats and winter favourites.</p>
                <button
                  onClick={() => {
                    setCategory('Desserts');
                    window.scrollTo({ top: 650, behavior: 'smooth' });
                  }}
                >
                  Explore festive treats →
                </button>
              </div>
              <span className="campaign-emoji">🎁</span>
            </div>

            <div className="campaign-card newyear-card">
              <div>
                <span className="campaign-tag">COMING UP NEXT</span>
                <h2>New Year Feast ✨</h2>
                <p>Find something special to start the new year.</p>
                <button
                  onClick={() => {
                    setCategory('All');
                    setSortBy('rating');
                    window.scrollTo({ top: 650, behavior: 'smooth' });
                  }}
                >
                  Discover top-rated dishes →
                </button>
              </div>
              <span className="campaign-emoji">🥂</span>
            </div>
          </section>

          <section className="food-section" id="discover">
            <div className="section-heading">
              <div>
                <span className="eyebrow">WHAT ARE YOU CRAVING?</span>
                <h2>Explore by category</h2>
              </div>
              <p>Pick a mood. Find your food.</p>
            </div>

            <div className="category-list">
              {CATEGORIES.map((item) => (
                <button
                  key={item.name}
                  className={`category-chip ${
                    category === item.name ? 'category-selected' : ''
                  }`}
                  onClick={() => setCategory(item.name)}
                >
                  <span>{item.emoji}</span>
                  {item.name}
                </button>
              ))}
            </div>

            {category === 'Fast Food' && (
              <button
                className="combo-builder-button"
                onClick={openComboBuilder}
              >
                Build your own combo
              </button>
            )}

            <div className="filter-bar">
              <select
                value={dietFilter}
                onChange={(event) => setDietFilter(event.target.value)}
                aria-label="Diet filter"
              >
                <option value="all">All food types</option>
                <option value="veg">Vegetarian</option>
                <option value="nonveg">Non-vegetarian</option>
                <option value="egg">Contains egg</option>
              </select>

              <label className="jain-filter">
                <input
                  type="checkbox"
                  checked={jainOnly}
                  onChange={(event) => setJainOnly(event.target.checked)}
                />
                Jain-friendly
              </label>

              <select
                value={maxPrice}
                onChange={(event) => setMaxPrice(event.target.value)}
                aria-label="Maximum price"
              >
                <option value="1000">Any price</option>
                <option value="150">Under ₹150</option>
                <option value="250">Under ₹250</option>
                <option value="400">Under ₹400</option>
                <option value="600">Under ₹600</option>
              </select>

              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
                aria-label="Sort dishes"
              >
                <option value="recommended">Recommended</option>
                <option value="rating">Top rated</option>
                <option value="price-low">Price: low to high</option>
                <option value="price-high">Price: high to low</option>
              </select>
            </div>

            <div className="dish-section-heading">
              <div>
                <h2>{search ? 'Search results' : 'Dishes to make your day'}</h2>
                <p>
                  {search
                    ? `${searchRestaurantGroups.length} restaurants found`
                    : `${filteredDishes.length} dishes found`}
                </p>
              </div>
              {(search || category !== 'All' || dietFilter !== 'all' || jainOnly) && (
                <button
                  className="clear-filters"
                  onClick={() => {
                    setSearch('');
                    setCategory('All');
                    setDietFilter('all');
                    setJainOnly(false);
                    setMaxPrice('1000');
                    setSortBy('recommended');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>

            {loading ? (
              <div className="loading-state">Finding delicious options...</div>
            ) : pageError ? (
              <div className="empty-state">
                <h3>Could not load the menu</h3>
                <p>{pageError}</p>
                <button onClick={loadHomeData}>Try again</button>
              </div>
            ) : filteredDishes.length === 0 ? (
              <div className="empty-state">
                <h3>No dishes found 😕</h3>
                <p>Try another search or clear some filters.</p>
                <button
                  onClick={() => {
                    setSearch('');
                    setCategory('All');
                    setDietFilter('all');
                    setJainOnly(false);
                    setMaxPrice('1000');
                  }}
                >
                  Show all dishes
                </button>
              </div>
            ) : search ? (
              <div className="restaurant-search-results">
                {searchRestaurantGroups.slice(0, 60).map((group) => (
                  <section
                    className="restaurant-menu-section"
                    key={group.restaurant.id}
                  >
                    <div className="restaurant-menu-heading">
                      <div>
                        <span className="eyebrow">MATCHING RESTAURANT</span>
                        <h3>{group.restaurant.name}</h3>
                        <p>
                          {group.restaurant.cuisine} · {group.restaurant.city}
                        </p>
                      </div>
                      <span>
                        {group.dishes.length} matching{' '}
                        {group.dishes.length === 1 ? 'dish' : 'dishes'}
                      </span>
                    </div>
                    <div className="dish-grid restaurant-menu-grid">
                      {group.dishes.slice(0, 12).map(renderDishCard)}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="dish-grid">
                {filteredDishes.slice(0, 60).map(renderDishCard)}
              </div>
            )}
          </section>

          <section className="genie-banner">
            <div className="genie-symbol">✳</div>
            <div>
              <span className="eyebrow">DISCOVER SOMETHING GOOD</span>
              <h2>A little help choosing.</h2>
              <p>
                Browse dishes using your diet, Jain and budget filters to find
                something that fits your craving.
              </p>
            </div>
          </section>
        </main>
      ) : (
        <main className="about-page">
          <span className="eyebrow">ABOUT TWIGGY</span>
          <h1>Food discovery, made thoughtful.</h1>
          <p>
            Twiggy helps you explore food by dish, cuisine, dietary preference
            and budget. Choose a dish to see its restaurant, add it to your
            cart and review the full order cost before confirming.
          </p>
          <button onClick={() => changeTab('home')}>Explore food →</button>
        </main>
      )}
      </div>

      <footer className="site-footer">
        <div className="brand footer-brand">
          <span className="brand-icon">✳</span>
          twiggy<span className="brand-dot">.</span>
        </div>
        <p>Made for cravings, powered by thoughtful discovery.</p>
        <span>© 2026 Twiggy Genie</span>
      </footer>

      {/* Dish details */}
      {selectedDish && (
        <div className="overlay" onClick={() => setSelectedDish(null)}>
          <section
            className="dish-detail-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setSelectedDish(null)}
            >
              ×
            </button>

            <img
              className="detail-image"
              src={getDishImage(selectedDish)}
              alt={selectedDish.name}
              onError={(event) => {
                const image = event.currentTarget;
                if (image.dataset.fallbackApplied === 'true') {
                  image.style.visibility = 'hidden';
                  return;
                }
                image.dataset.fallbackApplied = 'true';
                image.src = FOOD_IMAGES.default;
              }}
            />

            <div className="detail-content">
              <span className="eyebrow">DISH DETAILS</span>
              <h2>{selectedDish.name}</h2>
              <p className="detail-price">{money(selectedDish.price)}</p>

              <div className="detail-tags">
                <span>{selectedDish.veg_type}</span>
                {selectedDish.name.toLowerCase().includes('combo') && (
                  <span>Combo</span>
                )}
                {selectedDish.jain_friendly && <span>Jain-friendly</span>}
                {selectedDish.prep_minutes && (
                  <span>⏱ {selectedDish.prep_minutes} min prep</span>
                )}
              </div>

              <div className="restaurant-detail">
                <span className="eyebrow">AVAILABLE FROM</span>
                <h3>{selectedRestaurant?.name || 'Restaurant details unavailable'}</h3>
                <p>
                  {selectedRestaurant?.cuisine || 'Cuisine not listed'}
                  {selectedRestaurant?.city
                    ? ` · ${selectedRestaurant.city}`
                    : ''}
                </p>
                {selectedRestaurant?.rating && (
                  <p>⭐ {selectedRestaurant.rating} restaurant rating</p>
                )}
                {selectedRestaurant?.is_open === false && (
                  <p className="closed-label">Currently closed</p>
                )}
              </div>

              {selectedDish.allergens?.length ? (
                <p className="allergen-note">
                  Allergen information: {selectedDish.allergens.join(', ')}
                </p>
              ) : (
                <p className="allergen-note">
                  Allergen information is not listed for this dish. Please
                  confirm with the restaurant if you have food allergies.
                </p>
              )}

              <button
                className="primary-button full-button"
                disabled={selectedRestaurant?.is_open === false}
                onClick={() => addToCart(selectedDish)}
              >
                {selectedRestaurant?.is_open === false
                  ? 'Restaurant is closed'
                  : 'Add to cart · ' + money(selectedDish.price)}
              </button>
            </div>
          </section>
        </div>
      )}

      {comboOpen && (
        <div className="overlay" onClick={() => setComboOpen(false)}>
          <section
            className="auth-modal combo-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setComboOpen(false)}
            >
              ×
            </button>

            <span className="eyebrow">BUILD YOUR COMBO</span>
            <h2>Make your fast-food combo</h2>
            <p>
              Choose a pizza or burger, a side and a drink from the same
              restaurant.
            </p>

            <div className="combo-fields">
              <label>
                Restaurant
                <select
                  value={comboRestaurantId}
                  onChange={(event) =>
                    chooseComboRestaurant(event.target.value)
                  }
                >
                  {comboRestaurants.map((restaurant) => (
                    <option key={restaurant.id} value={restaurant.id}>
                      {restaurant.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Main
                <select
                  value={comboMainId}
                  onChange={(event) => setComboMainId(event.target.value)}
                >
                  <option value="">Choose a pizza or burger</option>
                  {comboMains.map((dish) => (
                    <option key={dish.id} value={dish.id}>
                      {dish.name} · {money(dish.price)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Side
                <select
                  value={comboSideId}
                  onChange={(event) => setComboSideId(event.target.value)}
                >
                  <option value="">Choose a side</option>
                  {comboSides.map((dish) => (
                    <option key={dish.id} value={dish.id}>
                      {dish.name} · {money(dish.price)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Drink
                <select
                  value={comboDrinkId}
                  onChange={(event) => setComboDrinkId(event.target.value)}
                >
                  <option value="">Choose a drink</option>
                  {comboDrinks.map((dish) => (
                    <option key={dish.id} value={dish.id}>
                      {dish.name} · {money(dish.price)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="combo-summary">
              <span>{comboMain?.name || 'Main not selected'}</span>
              <span>{comboSide?.name || 'Side not selected'}</span>
              <span>{comboDrink?.name || 'Drink not selected'}</span>
              <strong>{money(comboTotal)}</strong>
            </div>

            <button
              className="primary-button full-button"
              disabled={
                !comboMain ||
                !comboSide ||
                !comboDrink ||
                restaurantById.get(comboRestaurantId)?.is_open === false
              }
              onClick={addComboToCart}
            >
              Add custom combo · {money(comboTotal)}
            </button>
          </section>
        </div>
      )}

      {/* Authentication */}
      {authOpen && (
        <div className="overlay" onClick={() => setAuthOpen(false)}>
          <section
            className="auth-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setAuthOpen(false)}>
              ×
            </button>

            <div className="auth-logo">✳ twiggy.</div>
            <span className="eyebrow">WELCOME TO TWIGGY</span>
            <h2>{authMode === 'login' ? 'Welcome back!' : 'Create your account'}</h2>
            <p>
              {authMode === 'login'
                ? 'Log in to continue with your food journey.'
                : 'Tell us a little about your food preferences.'}
            </p>

            <form onSubmit={handleAuthSubmit}>
              {authMode === 'signup' && (
                <>
                  <label>
                    Full name
                    <input
                      required
                      value={authName}
                      onChange={(event) => setAuthName(event.target.value)}
                      placeholder="Your name"
                    />
                  </label>
                </>
              )}

              <label>
                Email address
                <input
                  required
                  type="email"
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </label>

              <label>
                Password
                <input
                  required
                  type="password"
                  minLength={8}
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>

              {authMode === 'signup' && (
                <>
                  <label>
                    City
                    <select
                      required
                      value={authCity}
                      onChange={(event) => setAuthCity(event.target.value)}
                    >
                      <option value="">Select your city</option>
                      {[...new Set(restaurants.map((r) => r.city))]
                        .filter(Boolean)
                        .sort()
                        .map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                    </select>
                  </label>

                  <label>
                    Food preference
                    <select
                      value={authDiet}
                      onChange={(event) => setAuthDiet(event.target.value)}
                    >
                      {DIETS.map((diet) => (
                        <option key={diet} value={diet}>
                          {diet.charAt(0).toUpperCase() + diet.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Approximate meal budget (₹)
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      value={authBudget}
                      onChange={(event) => setAuthBudget(event.target.value)}
                      required
                    />
                  </label>

                  <div className="allergen-picker">
                    <span>Allergens to avoid (optional)</span>
                    <div className="allergen-options">
                      {ALLERGENS.map((allergen) => (
                        <label key={allergen}>
                          <input
                            type="checkbox"
                            checked={authAllergens.includes(allergen)}
                            onChange={() => toggleAllergen(allergen)}
                          />
                          {allergen.replace('_', ' ')}
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {authError && <p className="form-error">{authError}</p>}

              <button
                className="primary-button full-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'login'
                    ? 'Login'
                    : 'Create account'}
              </button>
            </form>

            <p className="auth-switch">
              {authMode === 'login'
                ? "Don't have an account?"
                : 'Already have an account?'}{' '}
              <button
                onClick={() => {
                  setAuthMode(authMode === 'login' ? 'signup' : 'login');
                  setAuthError('');
                }}
              >
                {authMode === 'login' ? 'Sign up' : 'Login'}
              </button>
            </p>
          </section>
        </div>
      )}

      {/* Cart drawer */}
      {cartOpen && (
        <div className="drawer-overlay" onClick={() => setCartOpen(false)}>
          <aside className="cart-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-heading">
              <div>
                <span className="eyebrow">YOUR SELECTION</span>
                <h2>Your cart ({cartCount})</h2>
              </div>
              <button className="modal-close" onClick={() => setCartOpen(false)}>
                ×
              </button>
            </div>

            {!user ? (
              <div className="empty-state">
                <div className="empty-emoji">🛒</div>
                <h3>Login to access your cart</h3>
                <p>Your cart is linked to your Twiggy account.</p>
                <button
                  className="primary-button"
                  onClick={() => {
                    setCartOpen(false);
                    openAuth('login');
                  }}
                >
                  Login / Sign up
                </button>
              </div>
            ) : cartLoading ? (
              <div className="loading-state">Loading your cart...</div>
            ) : cart.items.length === 0 ? (
              <div className="empty-state">
                <div className="empty-emoji">🥡</div>
                <h3>Your cart is hungry!</h3>
                <p>Explore dishes and add something delicious.</p>
                <button
                  className="primary-button"
                  onClick={() => setCartOpen(false)}
                >
                  Explore dishes
                </button>
              </div>
            ) : (
              <>
                <div className="cart-items">
                  {cart.items.map((item) => (
                    <div className="cart-item" key={item.dishId}>
                      <div className="cart-item-info">
                        <h3>{item.name}</h3>
                        <p>{money(item.unitPrice)} each</p>
                        <strong>{money(item.lineTotal)}</strong>
                      </div>

                      <div className="quantity-control">
                        <button
                          onClick={() =>
                            updateCartItem(item.dishId, item.quantity - 1)
                          }
                        >
                          −
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          onClick={() =>
                            updateCartItem(item.dishId, item.quantity + 1)
                          }
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button className="text-button" onClick={clearCart}>
                  Clear cart
                </button>

                <div className="bill-summary">
                  <h3>Bill details</h3>
                  <div>
                    <span>Item total</span>
                    <strong>{money(cart.subtotal)}</strong>
                  </div>
                  <div>
                    <span>Delivery fee</span>
                    <strong>{money(cart.deliveryFee)}</strong>
                  </div>
                  <div className="bill-total">
                    <span>Total</span>
                    <strong>{money(cart.total)}</strong>
                  </div>
                  <p className="bill-note">
                    Prices shown are based on the current cart. No coupon or
                    additional platform fee has been applied.
                  </p>
                </div>

                {!checkoutPreview ? (
                  <button
                    className="primary-button full-button checkout-button"
                    disabled={checkoutLoading}
                    onClick={startCheckout}
                  >
                    {checkoutLoading ? 'Preparing order...' : 'Review order →'}
                  </button>
                ) : (
                  <div className="checkout-preview">
                    <span className="eyebrow">ORDER REVIEW</span>
                    <h3>Confirm your order</h3>
                    <p>
                      Restaurant:{' '}
                      <strong>{checkoutPreview.restaurant?.name}</strong>
                    </p>
                    <p>
                      Estimated preparation and delivery:{' '}
                      <strong>
                        {checkoutPreview.estimatedDeliveryMinutes} minutes
                      </strong>
                    </p>
                    {checkoutPreview.items?.map((item: any, index: number) => (
                      <div className="preview-line" key={item.dishId || index}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <strong>{money(item.lineTotal)}</strong>
                      </div>
                    ))}
                    <div className="preview-line">
                      <span>Item total</span>
                      <strong>{money(checkoutPreview.subtotal)}</strong>
                    </div>
                    <div className="preview-line">
                      <span>Delivery fee</span>
                      <strong>{money(checkoutPreview.deliveryFee)}</strong>
                    </div>
                    <div className="preview-line preview-total">
                      <span>Final total</span>
                      <strong>{money(checkoutPreview.total)}</strong>
                    </div>

                    {checkoutPreview.exceedsProfileBudget && (
                      <p className="budget-warning">
                        This order is above the budget saved in your profile.
                        You can still review and decide whether to continue.
                      </p>
                    )}

                    {checkoutPreview.total > 2000 && (
                      <label className="acknowledge-check">
                        <input
                          type="checkbox"
                          checked={highValueAcknowledged}
                          onChange={(event) =>
                            setHighValueAcknowledged(event.target.checked)
                          }
                        />
                        I confirm this order total is above ₹2,000.
                      </label>
                    )}

                    <p className="bill-note">
                      {checkoutPreview.estimateNote ||
                        'Delivery time is an estimate from the order simulator, not live tracking.'}
                    </p>

                    <button
                      className="primary-button full-button"
                      disabled={
                        checkoutLoading ||
                        (checkoutPreview.total > 2000 && !highValueAcknowledged)
                      }
                      onClick={confirmOrder}
                    >
                      {checkoutLoading ? 'Placing order...' : 'Confirm order'}
                    </button>
                    <button
                      className="text-button full-text-button"
                      onClick={() => setCheckoutPreview(null)}
                    >
                      Back to cart
                    </button>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {/* Order history */}
      {ordersOpen && (
        <div className="overlay" onClick={() => setOrdersOpen(false)}>
          <section
            className="orders-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setOrdersOpen(false)}>
              ×
            </button>
            <span className="eyebrow">YOUR TWIGGY ACTIVITY</span>
            <h2>My orders</h2>

            {ordersLoading ? (
              <div className="loading-state">Loading orders...</div>
            ) : orders.length === 0 ? (
              <div className="empty-state">
                <h3>No orders yet</h3>
                <p>Your placed orders will appear here.</p>
              </div>
            ) : (
              <div className="order-list">
                {orders.map((order) => {
                  const orderId = getOrderId(order);
                  return (
                    <div className="order-card" key={orderId}>
                      <div>
                        <h3>{order.restaurant?.name || 'Twiggy order'}</h3>
                        <p>Order #{orderId}</p>
                        <span className="order-status">{order.status}</span>
                      </div>
                      <div className="order-actions">
                        <strong>{money(order.total)}</strong>
                        <button onClick={() => trackOrder(orderId)}>
                          Track
                        </button>
                        {['PLACED', 'PREPARING'].includes(order.status) && (
                          <button
                            className="cancel-order-button"
                            onClick={() => cancelOrder(orderId)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeOrder && (
              <div className="active-order-panel">
                <h3>Order status: {activeOrder.status}</h3>
                <p>Order ID: {getOrderId(activeOrder)}</p>
                {activeOrder.estimatedDeliveryMinutes && (
                  <p>
                    Estimated time: {activeOrder.estimatedDeliveryMinutes}{' '}
                    minutes
                  </p>
                )}
                <p className="bill-note">
                  This is a simulated order status, not live driver tracking.
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Recently placed order confirmation */}
      {activeOrder && !ordersOpen && (
        <div className="order-success-toast">
          <span>✓</span>
          <div>
            <strong>Order placed successfully!</strong>
            <p>Order ID: {getOrderId(activeOrder)}</p>
          </div>
          <button onClick={() => setActiveOrder(null)}>×</button>
        </div>
      )}

      {toast && <div className="toast-message">{toast}</div>}
    </div>
  );
}

export default App;