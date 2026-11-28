import React, { useState } from 'react';
import { Lock, LogIn, Shield, UserPlus } from 'lucide-react';
import { authApi } from '../api';
import type { ClientUser } from '../types';

interface LoginViewProps {
  onAuthenticated: (user: ClientUser, goToAdmin?: boolean) => void;
}

const LoginView: React.FC<LoginViewProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'admin'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [email, setEmail] = useState('');
  const [remember, setRemember] = useState(true);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await authApi.login({ username, password, remember });
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await authApi.register({ username, password, nom, prenom, email });
        onAuthenticated(res.user);
      } else {
        const res = await authApi.adminAccess(adminPasscode);
        onAuthenticated(res.user, true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='min-h-screen flex items-center justify-center bg-gradient-to-br from-stone-100 via-white to-red-50/40 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950 p-4'>
      <div className='w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-800 overflow-hidden'>
        <div className='px-6 py-6 bg-gradient-to-r from-[#6b1102] to-[#8b2112] text-white flex items-center gap-3'>
          <img src='/logo.png' alt='E-audit' className='w-10 h-10 rounded-lg bg-white/10 object-contain p-1' />
          <div>
            <h1 className='text-xl font-bold tracking-tight'>E-audit</h1>
            <p className='text-xs text-white/80'>Automatisez vos activités d&apos;audit, risque et contrôle</p>
          </div>
        </div>

        <div className='flex border-b border-gray-200 dark:border-gray-800 text-sm font-medium'>
          <button
            type='button'
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${mode === 'login' ? 'text-[#6b1102] dark:text-[#ff6b5b] border-b-2 border-[#6b1102]' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            <LogIn className='w-4 h-4' />
            <span>Connexion</span>
          </button>
          <button
            type='button'
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${mode === 'register' ? 'text-[#6b1102] dark:text-[#ff6b5b] border-b-2 border-[#6b1102]' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            <UserPlus className='w-4 h-4' />
            <span>Inscription</span>
          </button>
          <button
            type='button'
            onClick={() => {
              setMode('admin');
              setError('');
            }}
            className={`flex-1 py-3 flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${mode === 'admin' ? 'text-[#6b1102] dark:text-[#ff6b5b] border-b-2 border-[#6b1102]' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}
          >
            <Shield className='w-4 h-4' />
            <span>Admin</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className='p-6 space-y-4'>
          {error && <div className='p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300'>{error}</div>}

          {mode === 'admin' ? (
            <div>
              <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5'>Code d&apos;accès Portail Administrateur</label>
              <div className='relative'>
                <Lock className='w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2' />
                <input type='password' value={adminPasscode} onChange={(e) => setAdminPasscode(e.target.value)} placeholder='Code administrateur' required className='w-full pl-9 pr-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
              </div>
            </div>
          ) : (
            <>
              {mode === 'register' && (
                <div className='grid grid-cols-2 gap-3'>
                  <div>
                    <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'>Nom</label>
                    <input type='text' value={nom} onChange={(e) => setNom(e.target.value)} placeholder='Nom' className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
                  </div>
                  <div>
                    <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'>Prénom</label>
                    <input type='text' value={prenom} onChange={(e) => setPrenom(e.target.value)} placeholder='Prénom' className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
                  </div>
                </div>
              )}

              <div>
                <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'>Identifiant ou Email</label>
                <input type='text' value={username} onChange={(e) => setUsername(e.target.value)} placeholder='Ex: AUDIT ou nom@entreprise.com' required className='w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
              </div>

              {mode === 'register' && (
                <div>
                  <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'>Email professionnel (optionnel)</label>
                  <input type='email' value={email} onChange={(e) => setEmail(e.target.value)} placeholder='auditeur@cabinet.com' className='w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
                </div>
              )}

              <div>
                <label className='block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'>Mot de passe</label>
                <input type='password' value={password} onChange={(e) => setPassword(e.target.value)} placeholder='••••••••' required minLength={mode === 'register' ? 6 : 1} className='w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
              </div>

              {mode === 'login' && (
                <label className='flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer'>
                  <input type='checkbox' checked={remember} onChange={(e) => setRemember(e.target.checked)} className='rounded border-gray-300' />
                  <span>Rester connecté (30 jours)</span>
                </label>
              )}
            </>
          )}

          <button type='submit' disabled={loading} className='w-full py-2.5 px-4 rounded-lg bg-[#6b1102] hover:bg-[#8b2112] disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer'>
            {loading ? 'Traitement...' : mode === 'login' ? 'Se connecter' : mode === 'register' ? 'Créer mon compte' : 'Accéder à l’administration'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default LoginView;
