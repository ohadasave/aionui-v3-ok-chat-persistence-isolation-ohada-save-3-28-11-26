import React, { useState, useEffect, useRef } from 'react';
import { Shield, Lock, X, AlertCircle, Loader2 } from 'lucide-react';

interface AdminPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerify: (password: string) => Promise<string | null>;
}

const AdminPasswordModal: React.FC<AdminPasswordModalProps> = ({ isOpen, onClose, onVerify }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setError(null);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const errMsg = await onVerify(password);
      if (errMsg) {
        setError(errMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4'>
      <div className='w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden'>
        <div className='px-5 py-4 bg-gradient-to-r from-[#6b1102] to-[#8b2112] text-white flex items-center justify-between'>
          <div className='flex items-center gap-2.5'>
            <Shield className='w-5 h-5' />
            <div>
              <h2 className='text-sm font-semibold leading-tight'>Accès Page Admin</h2>
              <p className='text-[11px] text-white/80'>Portail SaaS &amp; Abonnements</p>
            </div>
          </div>
          <button type='button' onClick={onClose} className='p-1 rounded-lg hover:bg-white/20 text-white transition-colors cursor-pointer' aria-label='Fermer'>
            <X className='w-4 h-4' />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className='p-5 space-y-4'>
          {error && (
            <div className='flex items-start gap-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300'>
              <AlertCircle className='w-4 h-4 shrink-0 mt-0.5' />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor='eaudit-admin-passcode' className='block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5'>
              Mot de passe administrateur
            </label>
            <div className='relative'>
              <Lock className='w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2' />
              <input
                ref={inputRef}
                id='eaudit-admin-passcode'
                type='password'
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder='Entrez le mot de passe Admin'
                required
                className='w-full pl-9 pr-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#6b1102]/40 focus:border-[#6b1102]'
              />
            </div>
          </div>

          <div className='flex items-center justify-end gap-2 pt-1'>
            <button type='button' onClick={onClose} className='px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
              Annuler
            </button>
            <button type='submit' disabled={loading || !password.trim()} className='inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6b1102] hover:bg-[#550d01] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0'>
              {loading && <Loader2 className='w-3.5 h-3.5 animate-spin' />}
              <span>Accéder</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AdminPasswordModal;
