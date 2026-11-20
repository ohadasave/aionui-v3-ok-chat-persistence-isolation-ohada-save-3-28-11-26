import React, { useState } from 'react';
import { Lock, User as UserIcon, LogIn, UserPlus, AlertCircle, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import type { User } from '../types';

interface AuthPageProps {
  onAuthenticated: (user: User) => void;
}

interface AuthResponse {
  success: boolean;
  token?: string;
  user?: User;
  message?: string;
}

const AuthPage: React.FC<AuthPageProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const { ok, data } = await apiFetch<AuthResponse>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password, remember }),
      });

      if (!ok || !data.success || !data.user) {
        setError(data.message || 'Une erreur est survenue lors de la connexion.');
        return;
      }

      if (data.token) {
        setAuthToken(data.token);
      }
      onAuthenticated(data.user);
    } catch {
      setError('Impossible de joindre le serveur E-audit.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 px-4 py-8'>
      <div className='w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-800 overflow-hidden'>
        <div className='px-8 pt-8 pb-6 bg-gradient-to-r from-[#6b1102] to-[#8b2112] text-white'>
          <div className='flex items-center gap-3'>
            <img src='/logo.png' alt='E-audit' className='w-11 h-11 rounded-xl bg-white/95 p-1 object-contain shadow' />
            <div>
              <h1 className='text-xl font-bold tracking-tight'>E-audit</h1>
              <p className='text-xs text-white/80 uppercase tracking-wider font-medium'>Audit &amp; Contrôle · Espace isolé</p>
            </div>
          </div>
          <p className='mt-4 text-sm text-white/90 leading-relaxed'>Automatisez vos activités d&apos;audit, risque et contrôle avec des workflows intelligents et une isolation multi-utilisateurs.</p>
        </div>

        <div className='p-8'>
          <div className='flex rounded-lg bg-gray-100 dark:bg-gray-800 p-1 mb-6'>
            <button
              type='button'
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-all cursor-pointer ${mode === 'login' ? 'bg-white dark:bg-gray-700 text-[#6b1102] dark:text-white shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}
            >
              Connexion
            </button>
            <button
              type='button'
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-all cursor-pointer ${mode === 'register' ? 'bg-white dark:bg-gray-700 text-[#6b1102] dark:text-white shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}
            >
              Créer un compte
            </button>
          </div>

          {error && (
            <div className='mb-4 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-sm'>
              <AlertCircle className='w-4 h-4 shrink-0 mt-0.5' />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className='space-y-4'>
            <div>
              <label htmlFor='eaudit-username' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                Identifiant ou email
              </label>
              <div className='relative'>
                <UserIcon className='w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2' />
                <input id='eaudit-username' type='text' value={username} onChange={(e) => setUsername(e.target.value)} placeholder='ex: AUDIT ou nom@cabinet.com' autoComplete='username' required className='w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
              </div>
            </div>

            <div>
              <label htmlFor='eaudit-password' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                Mot de passe
              </label>
              <div className='relative'>
                <Lock className='w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2' />
                <input id='eaudit-password' type='password' value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'register' ? 'Minimum 6 caractères' : '••••••••'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required className='w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
              </div>
            </div>

            {mode === 'login' && (
              <label className='flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer select-none'>
                <input type='checkbox' checked={remember} onChange={(e) => setRemember(e.target.checked)} className='rounded border-gray-300 text-[#6b1102] focus:ring-[#6b1102]' />
                <span>Se souvenir de moi (30 jours)</span>
              </label>
            )}

            <button type='submit' disabled={loading} className='w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#6b1102] hover:bg-[#550d01] text-white font-semibold text-sm shadow-sm transition-colors disabled:opacity-60 cursor-pointer'>
              {mode === 'login' ? <LogIn className='w-4 h-4' /> : <UserPlus className='w-4 h-4' />}
              <span>{loading ? 'Traitement en cours...' : mode === 'login' ? 'Se connecter' : 'Créer mon espace isolé'}</span>
            </button>
          </form>

          <div className='mt-6 pt-5 border-t border-gray-100 dark:border-gray-800 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400'>
            <ShieldCheck className='w-4 h-4 text-[#6b1102] dark:text-[#ff6b5b] shrink-0' />
            <span>Chaque utilisateur dispose de ses propres missions et historiques isolés.</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
