import React, { useState } from 'react';
import { Lock, User as UserIcon, Mail, LogIn, UserPlus, AlertCircle, ShieldCheck, Shield } from 'lucide-react';
import { apiFetch, setAuthToken, setAdminToken } from '../api';
import type { User } from '../types';
import AdminPasswordModal from './AdminPasswordModal';

interface AuthPageProps {
  onAuthenticated: (user: User, openAdmin?: boolean) => void;
}

interface AuthResponse {
  success: boolean;
  token?: string;
  adminToken?: string;
  user?: User;
  message?: string;
}

const AuthPage: React.FC<AuthPageProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  const handleVerifyAdminPasscode = async (adminPass: string): Promise<string | null> => {
    try {
      const { ok, data } = await apiFetch<AuthResponse>('/api/auth/admin-access', {
        method: 'POST',
        body: JSON.stringify({ password: adminPass }),
      });
      if (!ok || !data.success || !data.user) {
        return data.message || 'Mot de passe administrateur incorrect.';
      }
      if (data.token) {
        setAuthToken(data.token);
      }
      if (data.adminToken) {
        setAdminToken(data.adminToken);
      }
      setAdminModalOpen(false);
      onAuthenticated(data.user, true);
      return null;
    } catch {
      return 'Impossible de joindre le serveur E-audit.';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { username: username.trim(), password, remember }
          : {
              username: username.trim() || email.trim(),
              nom: nom.trim(),
              prenom: prenom.trim(),
              email: email.trim(),
              password,
              remember,
            };

      const { ok, data } = await apiFetch<AuthResponse>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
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
          <div className='flex items-center justify-between gap-3'>
            <div className='flex items-center gap-3'>
              <img src='/logo.png' alt='E-audit' className='w-11 h-11 rounded-xl bg-white/95 p-1 object-contain shadow' />
              <div>
                <h1 className='text-xl font-bold tracking-tight'>E-audit</h1>
                <p className='text-xs text-white/80 uppercase tracking-wider font-medium'>SaaS Audit &amp; Contrôle · Par abonnement</p>
              </div>
            </div>
            <button type='button' onClick={() => setAdminModalOpen(true)} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap' title='Accéder à la Page Admin'>
              <Shield className='w-3.5 h-3.5' />
              <span>Admin</span>
            </button>
          </div>
          <p className='mt-4 text-sm text-white/90 leading-relaxed'>Automatisez vos activités d&apos;audit, risque et contrôle avec des workflows sécurisés par clé API et abonnement.</p>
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
            {mode === 'register' && (
              <>
                <div className='grid grid-cols-2 gap-3'>
                  <div>
                    <label htmlFor='eaudit-nom' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                      Nom
                    </label>
                    <input id='eaudit-nom' type='text' value={nom} onChange={(e) => setNom(e.target.value)} placeholder='ex: Kouassi' required className='w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
                  </div>
                  <div>
                    <label htmlFor='eaudit-prenom' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                      Prénom
                    </label>
                    <input id='eaudit-prenom' type='text' value={prenom} onChange={(e) => setPrenom(e.target.value)} placeholder='ex: Jean' required className='w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
                  </div>
                </div>

                <div>
                  <label htmlFor='eaudit-email' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                    Email professionnel
                  </label>
                  <div className='relative'>
                    <Mail className='w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2' />
                    <input id='eaudit-email' type='email' value={email} onChange={(e) => setEmail(e.target.value)} placeholder='ex: jean.kouassi@cabinet.com' required className='w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor='eaudit-username' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
                {mode === 'login' ? 'Identifiant ou email' : 'Identifiant de connexion'}
              </label>
              <div className='relative'>
                <UserIcon className='w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2' />
                <input id='eaudit-username' type='text' value={username} onChange={(e) => setUsername(e.target.value)} placeholder={mode === 'login' ? 'ex: OHADA ou nom@cabinet.com' : 'ex: jkouassi'} autoComplete='username' required className='w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]' />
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
              <span>{loading ? 'Traitement en cours...' : mode === 'login' ? 'Se connecter' : 'Créer mon compte SaaS'}</span>
            </button>
          </form>

          <div className='mt-6 pt-5 border-t border-gray-100 dark:border-gray-800 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400'>
            <ShieldCheck className='w-4 h-4 text-[#6b1102] dark:text-[#ff6b5b] shrink-0' />
            <span>Double sécurité : validation du compte et conformité des clés API par logiciel.</span>
          </div>
        </div>
      </div>

      <AdminPasswordModal isOpen={adminModalOpen} onClose={() => setAdminModalOpen(false)} onVerify={handleVerifyAdminPasscode} />
    </div>
  );
};

export default AuthPage;
