import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, X, XCircle } from 'lucide-react';
import { clientApi } from '../api';
import type { ClientUser, SaasSoftwareInfo } from '../types';

interface ApiKeysModalProps {
  isOpen: boolean;
  user: ClientUser;
  onClose: () => void;
  onUserUpdated: (user: ClientUser) => void;
}

const ApiKeysModal: React.FC<ApiKeysModalProps> = ({ isOpen, user, onClose, onUserUpdated }) => {
  const [softwares, setSoftwares] = useState<SaasSoftwareInfo[]>([]);
  const [keysDraft, setKeysDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setKeysDraft(user.clientApiKeys || {});
    setMessage('');
    setError('');
    setLoading(true);
    clientApi
      .getSubscriptions()
      .then((res) => {
        setSoftwares(res.softwares);
        setKeysDraft(res.user.clientApiKeys || {});
        onUserUpdated(res.user);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur de chargement'))
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await clientApi.updateApiKeys({ apiKeys: keysDraft });
      onUserUpdated(res.user);
      setKeysDraft(res.user.clientApiKeys || {});
      setMessage('Clés API enregistrées avec succès.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4'>
      <div className='w-full max-w-3xl bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden flex flex-col max-h-[88vh]'>
        <div className='px-5 py-4 bg-gradient-to-r from-[#6b1102] to-[#8b2112] text-white flex items-center justify-between'>
          <div className='flex items-center gap-2.5'>
            <KeyRound className='w-5 h-5' />
            <div>
              <h2 className='text-base font-bold'>Clés API &amp; Abonnements SaaS</h2>
              <p className='text-xs text-white/80'>Format attendu : 4 lettres + tiret + 4 chiffres (ex : ZRAT-3427)</p>
            </div>
          </div>
          <button type='button' onClick={onClose} className='p-1.5 rounded-full hover:bg-white/20 cursor-pointer'>
            <X className='w-4 h-4' />
          </button>
        </div>

        <form onSubmit={handleSave} className='flex-1 overflow-y-auto p-5 space-y-4'>
          {error && <div className='p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300'>{error}</div>}
          {message && <div className='p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300'>{message}</div>}

          {loading ? (
            <div className='py-8 flex items-center justify-center gap-2 text-sm text-gray-500'>
              <RefreshCw className='w-4 h-4 animate-spin' />
              <span>Chargement des abonnements...</span>
            </div>
          ) : (
            <div className='divide-y divide-gray-200 dark:divide-gray-800 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden'>
              {(softwares.length > 0 ? softwares : Object.keys(user.softwareAccess || {}).map((id) => ({ id, name: user.softwareAccess[id]?.softwareName || id }))).map((sw) => {
                const sec = user.softwareAccess?.[sw.id];
                return (
                  <div key={sw.id} className='p-3.5 bg-white dark:bg-gray-900 flex flex-col sm:flex-row sm:items-center gap-3 justify-between'>
                    <div className='space-y-0.5'>
                      <div className='flex items-center gap-2'>
                        <span className='text-sm font-semibold text-gray-900 dark:text-white'>{sw.name}</span>
                        {user.role === 'admin' || sec?.isActive ? (
                          <span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'>
                            <CheckCircle2 className='w-3 h-3' /> Actif {sec?.daysRemaining ? `(${sec.daysRemaining}j)` : ''}
                          </span>
                        ) : (
                          <span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'>
                            <XCircle className='w-3 h-3' /> {sec?.hasSubscription ? 'Clé / Période invalide' : 'Non abonné'}
                          </span>
                        )}
                      </div>
                      {sec?.hasSubscription && (
                        <div className='text-xs text-gray-500 dark:text-gray-400'>
                          Période : {sec.debutAbonnement} → {sec.finAbonnement}
                        </div>
                      )}
                    </div>

                    <input type='text' value={keysDraft[sw.id] || ''} onChange={(e) => setKeysDraft((prev) => ({ ...prev, [sw.id]: e.target.value.toUpperCase() }))} placeholder='XXXX-0000' maxLength={9} className='w-full sm:w-40 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm font-mono uppercase text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6b1102]' />
                  </div>
                );
              })}
            </div>
          )}

          <div className='flex items-center justify-end gap-2 pt-2'>
            <button type='button' onClick={onClose} className='px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer'>
              Fermer
            </button>
            <button type='submit' disabled={saving} className='px-4 py-2 rounded-lg bg-[#6b1102] hover:bg-[#8b2112] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer'>
              {saving ? 'Enregistrement...' : 'Enregistrer les clés'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ApiKeysModal;
