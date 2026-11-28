import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, KeyRound, Lock, Plus, RefreshCw, Search, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { adminApi } from '../api';
import type { AdminClientEntry, ClientStatus, RegistrationMode, SaasSoftwareInfo } from '../types';

interface AdminPortalProps {
  onBackToChat: () => void;
}

const STATUS_BADGE: Record<ClientStatus, { label: string; cls: string }> = {
  autorise: { label: 'Autorisé', cls: 'text-emerald-600 dark:text-emerald-400 font-semibold' },
  en_attente: { label: 'En attente', cls: 'text-amber-600 dark:text-amber-400 font-semibold' },
  suspendu: { label: 'Suspendu', cls: 'text-orange-600 dark:text-orange-400 font-semibold' },
  bloque: { label: 'Bloqué', cls: 'text-red-600 dark:text-red-400 font-semibold' },
};

const AdminPortal: React.FC<AdminPortalProps> = ({ onBackToChat }) => {
  const [clients, setClients] = useState<AdminClientEntry[]>([]);
  const [softwares, setSoftwares] = useState<SaasSoftwareInfo[]>([]);
  const [registrationMode, setRegistrationMode] = useState<RegistrationMode>('cas1');
  const [loading, setLoading] = useState(true);
  const [needsUnlock, setNeedsUnlock] = useState(false);
  const [unlockPasscode, setUnlockPasscode] = useState('');
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ClientStatus>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals
  const [showNewClient, setShowNewClient] = useState(false);
  const [newClientForm, setNewClientForm] = useState({ nom: '', prenom: '', email: '', username: '', password: '', status: 'autorise' as ClientStatus });

  const [passwordTarget, setPasswordTarget] = useState<AdminClientEntry | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [subTarget, setSubTarget] = useState<{ userId: string; clientName: string } | null>(null);
  const [bulkSubOpen, setBulkSubOpen] = useState(false);
  const [subForm, setSubForm] = useState({
    softwareId: 'e-audit-pro',
    debutAbonnement: new Date().toISOString().slice(0, 10),
    finAbonnement: new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
    apiKey: '',
  });

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.getOverview();
      setClients(res.clients);
      setSoftwares(res.softwares);
      setRegistrationMode(res.registrationMode);
      setNeedsUnlock(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur';
      if (msg.toLowerCase().includes('administrateur')) {
        setNeedsUnlock(true);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return c.username.toLowerCase().includes(q) || c.nom.toLowerCase().includes(q) || c.prenom.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
    });
  }, [clients, search, statusFilter]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await adminApi.unlock(unlockPasscode);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code invalide');
    }
  };

  const handleRegistrationModeChange = async (mode: RegistrationMode) => {
    try {
      await adminApi.updateSettings(mode);
      setRegistrationMode(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour mode');
    }
  };

  const handleStatusChange = async (userId: string, status: ClientStatus) => {
    try {
      await adminApi.updateClientStatus(userId, status);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour statut');
    }
  };

  const handleBulkStatus = async (status: ClientStatus) => {
    if (selectedIds.length === 0) return;
    try {
      await adminApi.bulkUpdateStatus(selectedIds, status);
      setSelectedIds([]);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur action groupée');
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApi.createClient(newClientForm);
      setShowNewClient(false);
      setNewClientForm({ nom: '', prenom: '', email: '', username: '', password: '', status: 'autorise' });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création client');
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    try {
      await adminApi.updateClientPassword(passwordTarget.id, newPassword);
      setPasswordTarget(null);
      setNewPassword('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur modification mot de passe');
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (bulkSubOpen) {
        await adminApi.bulkAddSubscriptions({ userIds: selectedIds, ...subForm });
        setBulkSubOpen(false);
        setSelectedIds([]);
      } else if (subTarget) {
        await adminApi.addSubscription(subTarget.userId, subForm);
        setSubTarget(null);
      }
      setSubForm((prev) => ({ ...prev, apiKey: '' }));
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur abonnement');
    }
  };

  const handleDeleteSubscription = async (userId: string, subId: string) => {
    try {
      await adminApi.deleteSubscription(userId, subId);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  if (needsUnlock) {
    return (
      <div className='flex-1 flex items-center justify-center p-6 bg-gray-50 dark:bg-gray-950'>
        <form onSubmit={handleUnlock} className='w-full max-w-sm bg-white dark:bg-gray-900 p-6 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-800 space-y-4'>
          <div className='flex items-center gap-2 text-[#6b1102] dark:text-[#ff6b5b] font-bold text-base'>
            <Lock className='w-5 h-5' />
            <span>Déverrouiller le Portail Admin</span>
          </div>
          {error && <div className='text-xs text-red-600 dark:text-red-400'>{error}</div>}
          <input type='password' value={unlockPasscode} onChange={(e) => setUnlockPasscode(e.target.value)} placeholder='Code administrateur' required className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm' />
          <div className='flex gap-2 justify-end'>
            <button type='button' onClick={onBackToChat} className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-sm cursor-pointer'>
              Retour
            </button>
            <button type='submit' className='px-4 py-2 rounded-lg bg-[#6b1102] text-white text-sm font-semibold cursor-pointer'>
              Déverrouiller
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className='flex-1 flex flex-col min-w-0 bg-gray-50 dark:bg-gray-950 overflow-hidden'>
      {/* Topbar */}
      <header className='h-14 px-5 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between shrink-0'>
        <div className='flex items-center gap-2.5'>
          <img src='/logo.png' alt='E-audit' className='w-7 h-7 rounded object-contain' />
          <span className='font-bold text-gray-900 dark:text-white text-sm'>E-audit</span>
          <span className='text-gray-400'>/</span>
          <span className='text-sm text-gray-600 dark:text-gray-300 font-medium'>Administration SaaS &amp; Abonnements</span>
        </div>
        <button type='button' onClick={onBackToChat} className='inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#6b1102] hover:bg-[#8b2112] text-white text-xs font-semibold cursor-pointer transition-colors'>
          <ArrowLeft className='w-3.5 h-3.5' />
          <span>Retour au chat</span>
        </button>
      </header>

      <div className='flex-1 overflow-y-auto p-5 space-y-5 max-w-6xl w-full mx-auto'>
        {error && <div className='p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300'>{error}</div>}

        {/* Registration policy */}
        <section className='bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4'>
          <div className='flex items-start gap-2.5'>
            <Shield className='w-5 h-5 text-[#6b1102] dark:text-[#ff6b5b] mt-0.5 shrink-0' />
            <div>
              <h2 className='text-sm font-bold text-gray-900 dark:text-white'>Politique d&apos;inscription et d&apos;activation SaaS</h2>
              <p className='text-xs text-gray-500 dark:text-gray-400'>Définit le comportement lors de la création de compte par un nouvel auditeur client.</p>
            </div>
          </div>

          <div className='grid grid-cols-1 sm:grid-cols-2 gap-2 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl'>
            <button type='button' onClick={() => handleRegistrationModeChange('cas1')} className={`px-3.5 py-2 rounded-lg text-left transition-all cursor-pointer ${registrationMode === 'cas1' ? 'bg-white dark:bg-gray-900 shadow-xs text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>
              <div className='text-xs font-bold'>Cas 1 : Autoriser sans restriction</div>
              <div className='text-[11px] text-gray-500'>Compte autorisé dès l&apos;inscription si clé API valide</div>
            </button>
            <button type='button' onClick={() => handleRegistrationModeChange('cas2')} className={`px-3.5 py-2 rounded-lg text-left transition-all cursor-pointer ${registrationMode === 'cas2' ? 'bg-white dark:bg-gray-900 shadow-xs text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>
              <div className='text-xs font-bold'>Cas 2 : Valider avant activation</div>
              <div className='text-[11px] text-gray-500'>Nouveau compte en attente / suspens par défaut</div>
            </button>
          </div>
        </section>

        {/* Controls Bar */}
        <section className='flex flex-col md:flex-row md:items-center justify-between gap-3'>
          <div>
            <h2 className='text-base font-bold text-gray-900 dark:text-white'>Clients inscrits &amp; Abonnements par logiciel</h2>
            <p className='text-xs text-gray-500 dark:text-gray-400'>{clients.length} client(s) enregistré(s) · Format clé API : 4 lettres alphabétiques + 4 chiffres (ex : ZRAT-3427)</p>
          </div>

          <div className='flex items-center gap-2 flex-wrap'>
            <div className='relative'>
              <Search className='w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2' />
              <input type='text' value={search} onChange={(e) => setSearch(e.target.value)} placeholder='Rechercher un client...' className='pl-8 pr-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs text-gray-900 dark:text-white' />
            </div>

            <div className='flex items-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-0.5 text-xs'>
              {(
                [
                  ['all', 'Tous'],
                  ['autorise', 'Autorisé'],
                  ['en_attente', 'En attente'],
                  ['suspendu', 'Suspendu'],
                  ['bloque', 'Bloqué'],
                ] as const
              ).map(([key, label]) => (
                <button key={key} type='button' onClick={() => setStatusFilter(key)} className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${statusFilter === key ? 'bg-[#6b1102] text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                  {label}
                </button>
              ))}
            </div>

            <button type='button' onClick={() => setShowNewClient(true)} className='inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#6b1102] hover:bg-[#8b2112] text-white text-xs font-semibold cursor-pointer'>
              <UserPlus className='w-3.5 h-3.5' />
              <span>Nouveau client</span>
            </button>
          </div>
        </section>

        {/* Bulk Actions */}
        {selectedIds.length > 0 && (
          <div className='p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center justify-between flex-wrap gap-2'>
            <span className='text-xs font-semibold text-amber-900 dark:text-amber-200'>{selectedIds.length} client(s) sélectionné(s)</span>
            <div className='flex items-center gap-2 flex-wrap'>
              <button type='button' onClick={() => handleBulkStatus('autorise')} className='px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium cursor-pointer'>
                Autoriser
              </button>
              <button type='button' onClick={() => handleBulkStatus('suspendu')} className='px-2.5 py-1 rounded bg-amber-600 text-white text-xs font-medium cursor-pointer'>
                Suspendre
              </button>
              <button type='button' onClick={() => handleBulkStatus('bloque')} className='px-2.5 py-1 rounded bg-red-600 text-white text-xs font-medium cursor-pointer'>
                Bloquer
              </button>
              <button type='button' onClick={() => setBulkSubOpen(true)} className='px-2.5 py-1 rounded bg-gray-900 text-white text-xs font-medium cursor-pointer'>
                + Abonnement groupé
              </button>
            </div>
          </div>
        )}

        {/* Clients List */}
        {loading ? (
          <div className='py-12 flex items-center justify-center gap-2 text-sm text-gray-500'>
            <RefreshCw className='w-4 h-4 animate-spin' />
            <span>Chargement des clients...</span>
          </div>
        ) : (
          <div className='space-y-4'>
            {filteredClients.map((client) => {
              const badge = STATUS_BADGE[client.status];
              return (
                <div key={client.id} className='bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden shadow-xs'>
                  <div className='p-4 bg-gray-50/70 dark:bg-gray-800/40 border-b border-gray-200 dark:border-gray-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4'>
                    <div className='grid grid-cols-2 sm:grid-cols-6 gap-3 items-center flex-1 text-xs'>
                      <label className='flex items-center gap-2 cursor-pointer'>
                        <input type='checkbox' checked={selectedIds.includes(client.id)} onChange={() => toggleSelect(client.id)} className='rounded border-gray-300' />
                        <div>
                          <div className='text-[11px] text-gray-500'>No</div>
                          <div className='font-bold text-gray-900 dark:text-white'>Client {client.no}</div>
                        </div>
                      </label>
                      <div>
                        <div className='text-[11px] text-gray-500'>Nom</div>
                        <div className='font-medium text-gray-900 dark:text-white'>{client.nom || '—'}</div>
                      </div>
                      <div>
                        <div className='text-[11px] text-gray-500'>Prénom</div>
                        <div className='font-medium text-gray-900 dark:text-white'>{client.prenom || '—'}</div>
                      </div>
                      <div>
                        <div className='text-[11px] text-gray-500'>Email / Login</div>
                        <div className='font-semibold text-gray-900 dark:text-white truncate'>{client.username}</div>
                      </div>
                      <div>
                        <div className='text-[11px] text-gray-500'>Mot de passe login</div>
                        <button
                          type='button'
                          onClick={() => {
                            setPasswordTarget(client);
                            setNewPassword('');
                          }}
                          className='inline-flex items-center gap-1 text-gray-700 dark:text-gray-300 hover:text-[#6b1102] cursor-pointer'
                        >
                          <KeyRound className='w-3 h-3' />
                          <span>Modifier</span>
                        </button>
                      </div>
                      <div>
                        <div className='text-[11px] text-gray-500'>Statut</div>
                        <div className={badge.cls}>{badge.label}</div>
                      </div>
                    </div>

                    <div className='flex items-center gap-2 flex-wrap'>
                      {client.status !== 'autorise' && (
                        <button type='button' onClick={() => handleStatusChange(client.id, 'autorise')} className='px-2.5 py-1 rounded-lg border border-emerald-400 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer'>
                          Autoriser
                        </button>
                      )}
                      {client.status !== 'suspendu' && (
                        <button type='button' onClick={() => handleStatusChange(client.id, 'suspendu')} className='px-2.5 py-1 rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 text-xs font-medium hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer'>
                          Suspendre
                        </button>
                      )}
                      {client.status !== 'bloque' && (
                        <button type='button' onClick={() => handleStatusChange(client.id, 'bloque')} className='px-2.5 py-1 rounded-lg border border-red-400 text-red-700 dark:text-red-300 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer'>
                          Bloquer
                        </button>
                      )}
                      <button type='button' onClick={() => setSubTarget({ userId: client.id, clientName: client.username })} className='inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-900 dark:bg-gray-700 text-white text-xs font-semibold hover:bg-gray-800 cursor-pointer'>
                        <Plus className='w-3.5 h-3.5' />
                        <span>Logiciel</span>
                      </button>
                    </div>
                  </div>

                  {/* Subscriptions Table */}
                  <div className='overflow-x-auto'>
                    <table className='w-full text-left text-xs'>
                      <thead className='bg-gray-50 dark:bg-gray-800/20 text-gray-500 border-b border-gray-200 dark:border-gray-800'>
                        <tr>
                          <th className='px-4 py-2 font-medium'>No</th>
                          <th className='px-4 py-2 font-medium'>Logiciel</th>
                          <th className='px-4 py-2 font-medium'>Début abonnement</th>
                          <th className='px-4 py-2 font-medium'>Fin abonnement</th>
                          <th className='px-4 py-2 font-medium'>Clé API (Back-end)</th>
                          <th className='px-4 py-2 font-medium'>Conformité Client</th>
                          <th className='px-4 py-2 font-medium text-right'>Actions</th>
                        </tr>
                      </thead>
                      <tbody className='divide-y divide-gray-100 dark:divide-gray-800'>
                        {client.subscriptions.length === 0 ? (
                          <tr>
                            <td colSpan={7} className='px-4 py-3 text-gray-400 italic'>
                              0 abonnement logiciel attribué à ce client.
                            </td>
                          </tr>
                        ) : (
                          client.subscriptions.map((sub) => (
                            <tr key={sub.id} className='hover:bg-gray-50 dark:hover:bg-gray-800/30'>
                              <td className='px-4 py-2.5'>{sub.no}</td>
                              <td className='px-4 py-2.5 font-semibold text-gray-900 dark:text-white'>{sub.softwareName}</td>
                              <td className='px-4 py-2.5'>{sub.debutAbonnement}</td>
                              <td className='px-4 py-2.5'>
                                {sub.finAbonnement} <span className='text-gray-400'>({sub.daysRemaining}j)</span>
                              </td>
                              <td className='px-4 py-2.5 font-mono font-bold text-[#6b1102] dark:text-[#ff6b5b]'>{sub.apiKey}</td>
                              <td className='px-4 py-2.5'>
                                {sub.isActive ? (
                                  <span className='inline-flex items-center gap-1 text-emerald-600 font-semibold'>
                                    <Check className='w-3.5 h-3.5' /> Actif &amp; Conforme
                                  </span>
                                ) : (
                                  <span className='text-amber-600 font-medium'>{sub.apiKeyConform ? 'Période expirée / Statut bloqué' : 'En attente clé client'}</span>
                                )}
                              </td>
                              <td className='px-4 py-2.5 text-right'>
                                <button type='button' onClick={() => handleDeleteSubscription(client.id, sub.id)} className='p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer' title='Supprimer abonnement'>
                                  <Trash2 className='w-3.5 h-3.5' />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Nouveau Client */}
      {showNewClient && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
          <form onSubmit={handleCreateClient} className='w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl p-5 border border-gray-200 dark:border-gray-700 space-y-3'>
            <div className='flex items-center justify-between'>
              <h3 className='font-bold text-sm text-gray-900 dark:text-white'>Créer un nouveau client</h3>
              <button type='button' onClick={() => setShowNewClient(false)} className='p-1 cursor-pointer'>
                <X className='w-4 h-4' />
              </button>
            </div>
            <div className='grid grid-cols-2 gap-2'>
              <input type='text' placeholder='Nom' value={newClientForm.nom} onChange={(e) => setNewClientForm((p) => ({ ...p, nom: e.target.value }))} className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
              <input type='text' placeholder='Prénom' value={newClientForm.prenom} onChange={(e) => setNewClientForm((p) => ({ ...p, prenom: e.target.value }))} className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
            </div>
            <input type='text' required placeholder='Identifiant / Login' value={newClientForm.username} onChange={(e) => setNewClientForm((p) => ({ ...p, username: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
            <input type='email' placeholder='Email' value={newClientForm.email} onChange={(e) => setNewClientForm((p) => ({ ...p, email: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
            <input type='password' required minLength={6} placeholder='Mot de passe (min 6 car.)' value={newClientForm.password} onChange={(e) => setNewClientForm((p) => ({ ...p, password: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
            <select value={newClientForm.status} onChange={(e) => setNewClientForm((p) => ({ ...p, status: e.target.value as ClientStatus }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs'>
              <option value='autorise'>Autorisé</option>
              <option value='en_attente'>En attente</option>
              <option value='suspendu'>Suspendu</option>
              <option value='bloque'>Bloqué</option>
            </select>
            <div className='flex justify-end gap-2 pt-2'>
              <button type='button' onClick={() => setShowNewClient(false)} className='px-3 py-1.5 rounded-lg border border-gray-300 text-xs cursor-pointer'>
                Annuler
              </button>
              <button type='submit' className='px-4 py-1.5 rounded-lg bg-[#6b1102] text-white text-xs font-semibold cursor-pointer'>
                Créer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Modifier mot de passe */}
      {passwordTarget && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
          <form onSubmit={handleUpdatePassword} className='w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl p-5 border border-gray-200 dark:border-gray-700 space-y-3'>
            <div className='flex items-center justify-between'>
              <h3 className='font-bold text-sm text-gray-900 dark:text-white'>Mot de passe : {passwordTarget.username}</h3>
              <button type='button' onClick={() => setPasswordTarget(null)} className='p-1 cursor-pointer'>
                <X className='w-4 h-4' />
              </button>
            </div>
            <input type='password' required minLength={6} placeholder='Nouveau mot de passe (min 6 car.)' value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
            <div className='flex justify-end gap-2'>
              <button type='button' onClick={() => setPasswordTarget(null)} className='px-3 py-1.5 rounded-lg border border-gray-300 text-xs cursor-pointer'>
                Annuler
              </button>
              <button type='submit' className='px-4 py-1.5 rounded-lg bg-[#6b1102] text-white text-xs font-semibold cursor-pointer'>
                Mettre à jour
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Attribuer abonnement logiciel */}
      {(subTarget || bulkSubOpen) && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
          <form onSubmit={handleSaveSubscription} className='w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl p-5 border border-gray-200 dark:border-gray-700 space-y-3'>
            <div className='flex items-center justify-between'>
              <h3 className='font-bold text-sm text-gray-900 dark:text-white'>{bulkSubOpen ? `Abonnement groupé (${selectedIds.length} clients)` : `Attribuer logiciel à ${subTarget?.clientName}`}</h3>
              <button
                type='button'
                onClick={() => {
                  setSubTarget(null);
                  setBulkSubOpen(false);
                }}
                className='p-1 cursor-pointer'
              >
                <X className='w-4 h-4' />
              </button>
            </div>
            <div>
              <label className='block text-xs font-medium mb-1'>Logiciel</label>
              <select value={subForm.softwareId} onChange={(e) => setSubForm((p) => ({ ...p, softwareId: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs'>
                {softwares.map((sw) => (
                  <option key={sw.id} value={sw.id}>
                    {sw.name}
                  </option>
                ))}
              </select>
            </div>
            <div className='grid grid-cols-2 gap-2'>
              <div>
                <label className='block text-xs font-medium mb-1'>Début</label>
                <input type='date' required value={subForm.debutAbonnement} onChange={(e) => setSubForm((p) => ({ ...p, debutAbonnement: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
              </div>
              <div>
                <label className='block text-xs font-medium mb-1'>Fin</label>
                <input type='date' required value={subForm.finAbonnement} onChange={(e) => setSubForm((p) => ({ ...p, finAbonnement: e.target.value }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
              </div>
            </div>
            <div>
              <label className='block text-xs font-medium mb-1'>Clé API (laisser vide pour génération auto)</label>
              <input type='text' placeholder='Ex: ZRAT-3427' value={subForm.apiKey} onChange={(e) => setSubForm((p) => ({ ...p, apiKey: e.target.value.toUpperCase() }))} className='w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono uppercase' />
            </div>
            <div className='flex justify-end gap-2 pt-2'>
              <button
                type='button'
                onClick={() => {
                  setSubTarget(null);
                  setBulkSubOpen(false);
                }}
                className='px-3 py-1.5 rounded-lg border border-gray-300 text-xs cursor-pointer'
              >
                Annuler
              </button>
              <button type='submit' className='px-4 py-1.5 rounded-lg bg-[#6b1102] text-white text-xs font-semibold cursor-pointer'>
                Valider
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminPortal;
