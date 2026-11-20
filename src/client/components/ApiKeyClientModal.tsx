import React, { useState, useEffect } from 'react';
import { X, KeyRound, CheckCircle2, AlertTriangle, Save, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../api';
import type { User, SaasSoftwareInfo } from '../types';

interface ApiKeyClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  softwares: SaasSoftwareInfo[];
  onUserUpdated: (updatedUser: User) => void;
}

const API_KEY_PATTERN = /^[A-Z]{4}-\d{4}$/;

const ApiKeyClientModal: React.FC<ApiKeyClientModalProps> = ({ isOpen, onClose, user, softwares, onUserUpdated }) => {
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      const initial: Record<string, string> = {};
      softwares.forEach((sw) => {
        initial[sw.id] = user.clientApiKeys?.[sw.id] || '';
      });
      setDraftKeys(initial);
      setFeedback(null);
    }
  }, [isOpen, softwares, user.clientApiKeys]);

  if (!isOpen) return null;

  const handleKeyInput = (softwareId: string, raw: string) => {
    const cleaned = raw
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 9);
    setDraftKeys((prev) => ({ ...prev, [softwareId]: cleaned }));
    setFeedback(null);
  };

  const saveSingleKey = async (softwareId: string) => {
    const val = (draftKeys[softwareId] || '').trim().toUpperCase();
    if (val && !API_KEY_PATTERN.test(val)) {
      setFeedback({ type: 'error', message: 'Format invalide : 4 lettres suivies d’un tiret et 4 chiffres (ex : ZRAT-3427).' });
      return;
    }

    setSavingId(softwareId);
    setFeedback(null);
    try {
      const { ok, data } = await apiFetch<{ success: boolean; user?: User; message?: string }>('/api/client/api-keys', {
        method: 'PUT',
        body: JSON.stringify({ softwareId, apiKey: val }),
      });
      if (!ok || !data.success || !data.user) {
        setFeedback({ type: 'error', message: data.message || 'Impossible d’enregistrer la clé API.' });
        return;
      }
      onUserUpdated(data.user);
      setFeedback({ type: 'success', message: 'Clé API mise à jour et vérifiée.' });
    } catch {
      setFeedback({ type: 'error', message: 'Erreur réseau lors de la mise à jour.' });
    } finally {
      setSavingId(null);
    }
  };

  const saveAllKeys = async () => {
    for (const sw of softwares) {
      const val = (draftKeys[sw.id] || '').trim().toUpperCase();
      if (val && !API_KEY_PATTERN.test(val)) {
        setFeedback({ type: 'error', message: `Format invalide pour ${sw.name} (exemple : ZRAT-3427).` });
        return;
      }
    }

    setSavingAll(true);
    setFeedback(null);
    try {
      const { ok, data } = await apiFetch<{ success: boolean; user?: User; message?: string }>('/api/client/api-keys', {
        method: 'PUT',
        body: JSON.stringify({ apiKeys: draftKeys }),
      });
      if (!ok || !data.success || !data.user) {
        setFeedback({ type: 'error', message: data.message || 'Erreur lors de la sauvegarde.' });
        return;
      }
      onUserUpdated(data.user);
      setFeedback({ type: 'success', message: 'Toutes les clés API ont été enregistrées.' });
    } catch {
      setFeedback({ type: 'error', message: 'Erreur réseau.' });
    } finally {
      setSavingAll(false);
    }
  };

  const accessMap = user.softwareAccess || {};
  const subscriptionsList = user.subscriptionsView || [];

  return (
    <div className='fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4'>
      <div className='w-full max-w-5xl max-h-[90vh] flex flex-col bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden'>
        {/* Top Bar */}
        <div className='px-6 py-4 flex items-center justify-between border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900'>
          <div className='flex items-center gap-3'>
            <div className='w-9 h-9 rounded-lg bg-[#6b1102]/10 dark:bg-[#6b1102]/30 text-[#6b1102] dark:text-[#ff8a7a] flex items-center justify-center shrink-0'>
              <KeyRound className='w-4 h-4' />
            </div>
            <div>
              <h2 className='text-base font-bold text-gray-900 dark:text-white'>Clés API &amp; Abonnements Logiciels</h2>
              <p className='text-xs text-gray-500 dark:text-gray-400'>
                Compte : <span className='font-medium text-gray-800 dark:text-gray-200'>{user.username}</span> · Seule la clé API peut être modifiée depuis cet espace
              </p>
            </div>
          </div>
          <button type='button' onClick={onClose} className='p-2 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
            <X className='w-4 h-4' />
          </button>
        </div>

        <div className='flex-1 overflow-y-auto p-6 space-y-6 eaudit-scroll'>
          {user.status && user.status !== 'autorise' && (
            <div className='flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs'>
              <ShieldAlert className='w-4 h-4 shrink-0 mt-0.5' />
              <div>
                <span className='font-semibold'>Statut du compte : {user.status === 'bloque' ? 'Bloqué' : user.status === 'suspendu' ? 'Suspendu' : 'En attente de validation'}</span>
                <span className='mx-1.5'>·</span>
                <span>Vous pouvez renseigner vos clés API dès maintenant, mais l’utilisation du chat reste soumise à l’autorisation administrateur.</span>
              </div>
            </div>
          )}

          {feedback && (
            <div className={`flex items-center gap-2 p-3 rounded-lg border text-xs font-medium ${feedback.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'}`}>
              {feedback.type === 'success' ? <CheckCircle2 className='w-4 h-4 shrink-0' /> : <AlertTriangle className='w-4 h-4 shrink-0' />}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Composant CLIENT - Front end (lecture seule pour dates + état abonnement) */}
          <section>
            <div className='mb-3 flex items-center justify-between'>
              <h3 className='text-sm font-semibold text-gray-900 dark:text-white'>Mes abonnements enregistrés</h3>
              <span className='text-xs text-gray-500 dark:text-gray-400 tabular-nums'>{subscriptionsList.length} logiciel(s) souscrit(s)</span>
            </div>

            <div className='overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg'>
              <table className='min-w-full text-xs'>
                <thead>
                  <tr className='bg-gray-50 dark:bg-gray-800/70 text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-800'>
                    <th className='px-3 py-2.5 text-left font-semibold'>No</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Logiciel</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Début abonnement</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Fin abonnement</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Clé API</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Validité</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-gray-100 dark:divide-gray-800'>
                  {subscriptionsList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className='px-4 py-6 text-center text-gray-500 dark:text-gray-400'>
                        Aucun abonnement attribué pour le moment. Contactez votre administrateur pour activer vos logiciels.
                      </td>
                    </tr>
                  ) : (
                    subscriptionsList.map((sub) => (
                      <tr key={sub.id} className='hover:bg-gray-50 dark:hover:bg-gray-800/40'>
                        <td className='px-3 py-2.5 font-mono tabular-nums text-gray-500 dark:text-gray-400'>{sub.no}</td>
                        <td className='px-3 py-2.5 font-semibold text-gray-900 dark:text-gray-100'>{sub.softwareName}</td>
                        <td className='px-3 py-2.5 font-mono tabular-nums text-gray-600 dark:text-gray-300'>{sub.debutAbonnement || '—'}</td>
                        <td className='px-3 py-2.5 font-mono tabular-nums text-gray-600 dark:text-gray-300'>{sub.finAbonnement || '—'}</td>
                        <td className='px-3 py-2.5 font-mono tabular-nums text-gray-800 dark:text-gray-200'>{sub.clientApiKey || 'Non renseignée'}</td>
                        <td className='px-3 py-2.5'>{sub.apiKeyConform && sub.periodValid ? <span className='text-emerald-700 dark:text-emerald-400 font-medium'>Conforme · {sub.daysRemaining} j restants</span> : !sub.periodValid ? <span className='text-red-600 dark:text-red-400 font-medium'>Période expirée / invalide</span> : <span className='text-amber-700 dark:text-amber-400 font-medium'>Clé API non conforme</span>}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Composant API key - Front end (saisie clé API pour chaque logiciel) */}
          <section>
            <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
              <div>
                <h3 className='text-sm font-semibold text-gray-900 dark:text-white'>Renseigner la clé API par logiciel</h3>
                <p className='text-xs text-gray-500 dark:text-gray-400'>Format requis : 4 lettres alphabétiques + tiret + 4 chiffres (exemple : ZRAT-3427)</p>
              </div>
              <button type='button' onClick={() => void saveAllKeys()} disabled={savingAll} className='inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6b1102] hover:bg-[#550d01] text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0'>
                <Save className='w-3.5 h-3.5' />
                <span>{savingAll ? 'Enregistrement...' : 'Tout enregistrer'}</span>
              </button>
            </div>

            <div className='overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg'>
              <table className='min-w-full text-xs'>
                <thead>
                  <tr className='bg-gray-50 dark:bg-gray-800/70 text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-800'>
                    <th className='px-3 py-2.5 text-left font-semibold'>No</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Logiciel</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Période</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>Clé API (Front-end)</th>
                    <th className='px-3 py-2.5 text-left font-semibold'>État</th>
                    <th className='px-3 py-2.5 text-right font-semibold'>Action</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-gray-100 dark:divide-gray-800'>
                  {softwares.map((sw, idx) => {
                    const sec = accessMap[sw.id];
                    const draft = draftKeys[sw.id] ?? '';
                    const formatOk = !draft || API_KEY_PATTERN.test(draft.trim());
                    return (
                      <tr key={sw.id} className='hover:bg-gray-50 dark:hover:bg-gray-800/40'>
                        <td className='px-3 py-2 font-mono tabular-nums text-gray-500 dark:text-gray-400'>{idx + 1}</td>
                        <td className='px-3 py-2 font-semibold text-gray-900 dark:text-gray-100 whitespace-nowrap'>{sw.name}</td>
                        <td className='px-3 py-2 font-mono tabular-nums text-gray-500 dark:text-gray-400 whitespace-nowrap'>{sec?.hasSubscription ? `${sec.debutAbonnement} → ${sec.finAbonnement}` : 'Aucun abonnement'}</td>
                        <td className='px-3 py-2'>
                          <input type='text' value={draft} onChange={(e) => handleKeyInput(sw.id, e.target.value)} placeholder='ZRAT-3427' maxLength={9} className={`w-36 px-2.5 py-1.5 rounded-md border font-mono text-xs uppercase bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 ${formatOk ? 'border-gray-300 dark:border-gray-700 focus:ring-[#6b1102]/30 focus:border-[#6b1102]' : 'border-red-400 dark:border-red-700 focus:ring-red-400/30'}`} />
                        </td>
                        <td className='px-3 py-2 whitespace-nowrap'>{!sec?.hasSubscription ? <span className='text-gray-400 dark:text-gray-500'>Non souscrit</span> : sec.nodeUnlocked ? <span className='text-emerald-700 dark:text-emerald-400 font-medium'>Déverrouillé</span> : !sec.apiKeyConform ? <span className='text-amber-700 dark:text-amber-400 font-medium'>Clé requise / non conforme</span> : <span className='text-red-600 dark:text-red-400 font-medium'>Expiré</span>}</td>
                        <td className='px-3 py-2 text-right'>
                          <button type='button' onClick={() => void saveSingleKey(sw.id)} disabled={savingId === sw.id || !formatOk} className='px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200 font-medium transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0'>
                            {savingId === sw.id ? '...' : 'Enregistrer'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default ApiKeyClientModal;
