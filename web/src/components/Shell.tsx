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
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div className="page-frame">
      <div className="site-shell">
        <header className="top-nav">
          <button
            type="button"
            className="wordmark"
            onClick={() => onNavigate('home')}
            aria-label="Twiggy home"
          >
            twiggy<span className="wordmark-dot">.</span>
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
              className="btn-subtle"
              onClick={onOpenCart}
              aria-label={`Open cart with ${cartCount} items`}
            >
              Cart{cartCount > 0 ? ` (${cartCount})` : ''}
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
                  {cartCount > 0 ? ` · ${cartCount}` : ''}
                </button>
                {menuOpen && (
                  <div className="user-menu" role="menu">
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

        <main>{children}</main>

        <footer className="site-footer">
          <div className="footer-grid">
            <div>
              <button
                type="button"
                className="wordmark"
                onClick={() => onNavigate('home')}
                aria-label="Twiggy home"
              >
                twiggy<span className="wordmark-dot">.</span>
              </button>
              <p className="footer-brand-copy">
                Quiet, thoughtful food ordering with diet, allergen, and price checks enforced
                before every order leaves the cart.
              </p>
              <div className="footer-fee-note">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#e89a56" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                <span>Food price + ₹30 delivery. Nothing else.</span>
              </div>
            </div>

            <div className="footer-col">
              <h4>Explore</h4>
              <ul>
                <li><button type="button" onClick={() => onNavigate('home')}>Home</button></li>
                <li><button type="button" onClick={() => onNavigate('restaurants')}>Restaurants</button></li>
                <li><button type="button" onClick={() => onNavigate('chat')}>Ask Genie</button></li>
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
                  <button type="button" onClick={() => (user ? onNavigate('chat') : onOpenAuth())}>
                    Genie History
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
              <h4>Safety Promise</h4>
              <ul>
                <li><span>Allergen & diet blocking</span></li>
                <li><span>Live open-hours check (IST)</span></li>
                <li><span>Preview before placing</span></li>
                <li><span>Explicit ₹2,000+ approval</span></li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} Twiggy Genie. Made for food lovers.</span>
            <span className="footer-cities">Bengaluru · Mumbai · Delhi · Hyderabad · Pune · Chennai</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
