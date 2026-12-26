import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Diet, User } from '../types';
import { apiRequest, setToken } from '../lib/api';
import { SUPPORTED_ALLERGENS, SUPPORTED_CITIES, SUPPORTED_DIETS } from '../lib/safety';

type AuthModalProps = {
  initialMode?: 'login' | 'signup';
  reason?: string;
  onClose: () => void;
  onAuthenticated: (user: User) => void;
};

export function AuthModal({
  initialMode = 'login',
  reason,
  onClose,
  onAuthenticated
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [budget, setBudget] = useState('500');
  const [allergens, setAllergens] = useState<string[]>([]);

  const [closing, setClosing] = useState(false);

  function requestClose() {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 180);
  }

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [closing]);

  function toggleAllergen(a: string) {
    setAllergens(prev => (prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const cleanEmail = email.trim();
      const payload =
        mode === 'login'
          ? { email: cleanEmail, password }
          : { name: name.trim(), email: cleanEmail, password, city, diet, allergens, budget: Number(budget) };

      const data = await apiRequest<{ token: string; user: User }>(
        `/api/auth/${mode}`,
        { method: 'POST', body: JSON.stringify(payload) },
        { auth: false }
      );
      setToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(
        mode === 'login' && msg.toLowerCase().includes('invalid email or password')
          ? `${msg}. Check email spelling and use the eye icon to verify your password (browser autofill may hold an old value).`
          : msg
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`modal-overlay ${closing ? 'is-closing' : 'is-open'}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-title"
      onClick={requestClose}
    >
      <div className={`modal-dialog ${closing ? 'is-closing' : 'is-open'}`} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="auth-title">{mode === 'login' ? 'Welcome back' : 'Create account'}</h2>
          <button type="button" className="nav-link" onClick={requestClose} aria-label="Close">✕</button>
        </div>

        {reason && (
          <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-body)' }}>{reason}</p>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          <button
            type="button"
            className={`btn-subtle${mode === 'login' ? ' active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => { setMode('login'); setError(''); }}
          >
            Login
          </button>
          <button
            type="button"
            className={`btn-subtle${mode === 'signup' ? ' active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => { setMode('signup'); setError(''); }}
          >
            Sign up
          </button>
        </div>

        {error && <div className="error-box" role="alert">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <div className="form-field">
              <label htmlFor="auth-name">Name</label>
              <input id="auth-name" required value={name} onChange={e => setName(e.target.value)} placeholder="Your name" />
            </div>
          )}

          <div className="form-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          <div className="form-field">
            <label htmlFor="auth-password">Password</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                id="auth-password"
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={8}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="button"
                className="btn-subtle"
                onClick={() => setShowPassword(s => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <>
              <div className="form-row">
                <div className="form-field">
                  <label htmlFor="auth-city">City</label>
                  <select id="auth-city" value={city} onChange={e => setCity(e.target.value)}>
                    {SUPPORTED_CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="auth-diet">Diet</label>
                  <select id="auth-diet" value={diet} onChange={e => setDiet(e.target.value as Diet)}>
                    {SUPPORTED_DIETS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="auth-budget">Default budget (₹)</label>
                <input id="auth-budget" type="number" min={1} max={100000} value={budget} onChange={e => setBudget(e.target.value)} />
              </div>

              <div className="form-field">
                <label>Allergens to block</label>
                <div className="chip-select">
                  {SUPPORTED_ALLERGENS.map(a => (
                    <button
                      type="button"
                      key={a}
                      className={`chip-btn${allergens.includes(a) ? ' selected' : ''}`}
                      onClick={() => toggleAllergen(a)}
                      aria-pressed={allergens.includes(a)}
                    >
                      {a.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <button type="submit" className="btn-accent" style={{ width: '100%', marginTop: 8 }} disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Login' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
