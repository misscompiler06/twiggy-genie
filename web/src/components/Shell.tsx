import { useState, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';
import type { PageRoute, User } from '../types';

type ShellProps = {
  route: PageRoute;
  user: User | null;
  cartCount: number;
  onNavigate: (route: PageRoute) => void;
  onOpenAuth: () => void;
  onOpenCart: () => void;
  onLogout: () => void;
  children: ReactNode;
};

export function Shell({
  route,
  user,
  cartCount,
  onNavigate,
  onOpenAuth,
  onOpenCart,
  onLogout,
  children
}: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (menuOpen) {
      setMenuMounted(true);
      return;
    }
    if (!menuMounted) return;
    const id = window.setTimeout(() => setMenuMounted(false), 180);
    return () => window.clearTimeout(id);
  }, [menuOpen, menuMounted]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEsc);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setScrollProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [route]);

  return (
    <div className="page-frame">
      <div
        className="scroll-progress"
        style={{ transform: `scaleX(${scrollProgress})` }}
        aria-hidden="true"
      />
      <div className="site-shell">
        <header className="top-nav">
          <button
            type="button"
            className="wordmark brand-logo-btn"
            onClick={() => onNavigate('home')}
            aria-label="Twiggy home"
          >
            <img
              src="/images/twiggy-logo.png"
              alt="twiggy"
              className="brand-logo-img"
            />
          </button>

          <nav className="nav-center" aria-label="Primary">
            <button
              type="button"
              className={`nav-link${route === 'home' ? ' active' : ''}`}
              onClick={() => onNavigate('home')}
            >
              Home
            </button>
            <button
              type="button"
              className={`nav-link${route === 'restaurants' ? ' active' : ''}`}
              onClick={() => onNavigate('restaurants')}
            >
              Restaurants
            </button>
            <button
              type="button"
              className={`nav-link${route === 'about' ? ' active' : ''}`}
              onClick={() => onNavigate('about')}
            >
              About
            </button>
          </nav>

          <div className="nav-right" ref={menuRef}>
            <button
              type="button"
              className="btn-subtle nav-cart-btn"
              onClick={onOpenCart}
              aria-label={`Open cart with ${cartCount} items`}
            >
              <span>Cart</span>
              {cartCount > 0 && <span className="cart-count-badge">{cartCount}</span>}
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  className="btn-outline-login"
                  onClick={() => setMenuOpen(o => !o)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                >
                  {user.name.split(' ')[0]}
                </button>
                {menuMounted && (
                  <div
                    className={`user-menu ${menuOpen ? 'is-open' : 'is-closing'}`}
                    role="menu"
                  >
                    <div className="user-menu-head">
                      <div className="user-menu-name">{user.name}</div>
                      <div className="user-menu-meta">
                        {user.city} · {user.diet} · ₹{user.budget}
                      </div>
                    </div>
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onNavigate('chat'); }}>
                      Genie Chat
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onNavigate('orders'); }}>
                      My Orders
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onLogout(); }}>
                      Logout
                    </button>
                  </div>
                )}
              </>
            ) : (
              <button type="button" className="btn-outline-login" onClick={onOpenAuth}>
                Login
              </button>
            )}
          </div>
        </header>

        <main key={route} className="route-stage">
          {children}
        </main>

        <footer className="site-footer reveal">
          <div className="footer-grid">
            <div>
              <button
                type="button"
                className="wordmark brand-logo-btn"
                onClick={() => onNavigate('home')}
                aria-label="Twiggy home"
              >
                <img
                  src="/images/twiggy-logo.png"
                  alt="twiggy"
                  className="brand-logo-img footer-logo-img"
                />
              </button>
              <p className="footer-brand-copy">
                Order from local restaurants with diet, allergen, and price checks enforced
                before every checkout.
              </p>
              <div className="footer-fee-note">
                <span>Food price + ₹30 delivery. No hidden fees.</span>
              </div>
            </div>

            <div className="footer-col">
              <h4>Explore</h4>
              <ul>
                <li><button type="button" onClick={() => onNavigate('home')}>Home</button></li>
                <li><button type="button" onClick={() => onNavigate('restaurants')}>Restaurants</button></li>
                <li><button type="button" onClick={() => onNavigate('chat')}>Genie</button></li>
                <li><button type="button" onClick={() => onNavigate('about')}>About</button></li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>Account</h4>
              <ul>
                <li>
                  <button type="button" onClick={() => (user ? onNavigate('orders') : onOpenAuth())}>
                    My Orders
                  </button>
                </li>
                <li>
                  <button type="button" onClick={onOpenCart}>
                    Cart{cartCount > 0 ? ` (${cartCount})` : ''}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={user ? onLogout : onOpenAuth}>
                    {user ? 'Logout' : 'Login / Sign up'}
                  </button>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>Order Rules</h4>
              <ul>
                <li><span>Allergen & diet blocking</span></li>
                <li><span>Open-hours check (IST)</span></li>
                <li><span>Preview before placing</span></li>
                <li><span>Extra restaurant +₹33</span></li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} twiggy.</span>
            <span className="footer-cities">Bengaluru · Mumbai · Delhi · Hyderabad · Pune · Chennai</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
