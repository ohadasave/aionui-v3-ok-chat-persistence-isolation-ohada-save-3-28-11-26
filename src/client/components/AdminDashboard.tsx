import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ArrowLeft, Shield, UserPlus, Plus, Trash2, KeyRound, RefreshCw, Search, CheckCircle2, AlertTriangle, Lock, Save, ChevronDown, Clock, PauseCircle, Ban, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { AdminClientRecord, AdminClientSubscriptionRow, ClientStatus, RegistrationMode, SaasSoftwareInfo } from '../types';

interface AdminDashboardProps {
  onBackToChat: () => void;
}

const API_KEY_PATTERN = /^[A-Z]{4}-\d{4}$/;

function generateClientApiKey(): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let alpha = '';
  for (let i = 0; i < 4; i++) {
    alpha += letters[Math.floor(Math.random() * letters.length)];
  }
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${alpha}-${num}`;
}

function getTodayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function getOneYearLaterStr(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function getStatusDisplay(status: ClientStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'autorise':
      return { label: 'Autorisé', colorClass: 'text-emerald-700 dark:text-emerald-400' };
    case 'bloque':
      return { label: 'Bloqué', colorClass: 'text-red-600 dark:text-red-400' };
    case 'suspendu':
      return { label: 'Suspendu', colorClass: 'text-amber-700 dark:text-amber-400' };
    case 'en_attente':
      return { label: 'En attente', colorClass: 'text-amber-700 dark:text-amber-400' };
  }
}

const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackToChat }) => {
  const [registrationMode, setRegistrationMode] = useState<RegistrationMode>('cas1');
  const [softwares, setSoftwares] = useState<SaasSoftwareInfo[]>([]);
  const [clients, setClients] = useState<AdminClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ClientStatus>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add client form
  const [showNewClient, setShowNewClient] = useState(false);
  const [newClientNom, setNewClientNom] = useState('');
  const [newClientPrenom, setNewClientPrenom] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientUsername, setNewClientUsername] = useState('');
  const [newClientPassword, setNewClientPassword] = useState('');
  const [newClientStatus, setNewClientStatus] = useState<ClientStatus>('autorise');

  // Password reset state per client
  const [passwordEditClientId, setPasswordEditClientId] = useState<string | null>(null);
  const [passwordDraft, setPasswordDraft] = useState('');

  // Add subscription form per client
  const [addSubClientId, setAddSubClientId] = useState<string | null>(null);
  const [subSoftwareId, setSubSoftwareId] = useState('e-audit-pro');
  const [subDebut, setSubDebut] = useState(getTodayStr());
  const [subFin, setSubFin] = useState(getOneYearLaterStr());
  const [subApiKey, setSubApiKey] = useState(generateClientApiKey());

  // Inline edits for existing subscriptions
  const [subEdits, setSubEdits] = useState<Record<string, { debutAbonnement: string; finAbonnement: string; apiKey: string }>>({});

  // Multi-client selection & contextual status menu
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clientIds: string[] } | null>(null);
  const [showBulkSubDrawer, setShowBulkSubDrawer] = useState(false);
  const [bulkSubSoftwareId, setBulkSubSoftwareId] = useState('e-audit-pro');
  const [bulkSubDebut, setBulkSubDebut] = useState(getTodayStr());
  const [bulkSubFin, setBulkSubFin] = useState(getOneYearLaterStr());
  const [bulkSubApiKey, setBulkSubApiKey] = useState('');
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const { ok, data } = await apiFetch<{
        success: boolean;
        registrationMode?: RegistrationMode;
        softwares?: SaasSoftwareInfo[];
        clients?: AdminClientRecord[];
        message?: string;
      }>('/api/admin/overview');
      if (ok && data.success) {
        if (data.registrationMode) setRegistrationMode(data.registrationMode);
        if (Array.isArray(data.softwares)) {
          setSoftwares(data.softwares);
          if (data.softwares.length > 0 && !subSoftwareId) {
            setSubSoftwareId(data.softwares[0].id);
          }
        }
        if (Array.isArray(data.clients)) {
          const loadedClients = data.clients;
          setClients(loadedClients);
          setSelectedClientIds((prev) => prev.filter((id) => loadedClients.some((c) => c.id === id)));
          const edits: Record<string, { debutAbonnement: string; finAbonnement: string; apiKey: string }> = {};
          loadedClients.forEach((c) => {
            c.subscriptions.forEach((s) => {
              edits[s.id] = {
                debutAbonnement: s.debutAbonnement,
                finAbonnement: s.finAbonnement,
                apiKey: s.apiKey,
              };
            });
          });
          setSubEdits(edits);
        }
      } else {
        setFeedback({ type: 'error', message: data.message || 'Impossible de charger les données administrateur.' });
      }
    } finally {
      setLoading(false);
    }
  }, [subSoftwareId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (statusMenuOpen && statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
      if (contextMenu && contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatusMenuOpen(false);
        setContextMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [statusMenuOpen, contextMenu]);

  const handleRegistrationModeChange = async (mode: RegistrationMode) => {
    setFeedback(null);
    const { ok, data } = await apiFetch<{ success: boolean; registrationMode?: RegistrationMode; message?: string }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ registrationMode: mode }),
    });
    if (ok && data.success && data.registrationMode) {
      setRegistrationMode(data.registrationMode);
      setFeedback({
        type: 'success',
        message: mode === 'cas1' ? 'Cas 1 activé : inscription libre avec validation automatique (sous réserve de clé API).' : 'Cas 2 activé : les nouveaux comptes sont en attente de validation admin.',
      });
    } else {
      setFeedback({ type: 'error', message: data.message || 'Erreur lors du changement de politique.' });
    }
  };

  const handleClientStatusChange = async (clientId: string, status: ClientStatus) => {
    setFeedback(null);
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>(`/api/admin/clients/${clientId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (ok && data.success) {
      setFeedback({ type: 'success', message: `Statut du client mis à jour : ${getStatusDisplay(status).label}.` });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Échec de mise à jour du statut.' });
    }
  };

  const handleSaveNewPassword = async (clientId: string) => {
    setFeedback(null);
    if (passwordDraft.length < 6) {
      setFeedback({ type: 'error', message: 'Le mot de passe doit contenir au moins 6 caractères.' });
      return;
    }
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>(`/api/admin/clients/${clientId}/password`, {
      method: 'PATCH',
      body: JSON.stringify({ password: passwordDraft }),
    });
    if (ok && data.success) {
      setPasswordEditClientId(null);
      setPasswordDraft('');
      setFeedback({ type: 'success', message: 'Mot de passe client mis à jour.' });
    } else {
      setFeedback({ type: 'error', message: data.message || 'Impossible de modifier le mot de passe.' });
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>('/api/admin/clients', {
      method: 'POST',
      body: JSON.stringify({
        nom: newClientNom.trim(),
        prenom: newClientPrenom.trim(),
        email: newClientEmail.trim(),
        username: newClientUsername.trim() || newClientEmail.trim(),
        password: newClientPassword,
        status: newClientStatus,
      }),
    });
    if (ok && data.success) {
      setShowNewClient(false);
      setNewClientNom('');
      setNewClientPrenom('');
      setNewClientEmail('');
      setNewClientUsername('');
      setNewClientPassword('');
      setFeedback({ type: 'success', message: 'Client créé avec succès.' });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Erreur lors de la création du client.' });
    }
  };

  const handleAddSubscription = async (clientId: string) => {
    setFeedback(null);
    const cleanKey = subApiKey.trim().toUpperCase();
    if (!API_KEY_PATTERN.test(cleanKey)) {
      setFeedback({ type: 'error', message: 'Format de clé API invalide. Exemple : ZRAT-3427.' });
      return;
    }
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>(`/api/admin/clients/${clientId}/subscriptions`, {
      method: 'POST',
      body: JSON.stringify({
        softwareId: subSoftwareId,
        debutAbonnement: subDebut,
        finAbonnement: subFin,
        apiKey: cleanKey,
      }),
    });
    if (ok && data.success) {
      setAddSubClientId(null);
      setSubApiKey(generateClientApiKey());
      setFeedback({ type: 'success', message: 'Abonnement logiciel attribué au client.' });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Impossible d’ajouter cet abonnement.' });
    }
  };

  const handleUpdateSubscription = async (clientId: string, sub: AdminClientSubscriptionRow) => {
    setFeedback(null);
    const draft = subEdits[sub.id];
    if (!draft) return;
    const cleanKey = draft.apiKey.trim().toUpperCase();
    if (!API_KEY_PATTERN.test(cleanKey)) {
      setFeedback({ type: 'error', message: 'Format de clé API invalide. Exemple : ZRAT-3427.' });
      return;
    }
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>(`/api/admin/clients/${clientId}/subscriptions/${sub.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        debutAbonnement: draft.debutAbonnement,
        finAbonnement: draft.finAbonnement,
        apiKey: cleanKey,
      }),
    });
    if (ok && data.success) {
      setFeedback({ type: 'success', message: `Abonnement ${sub.softwareName} mis à jour.` });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Échec de mise à jour de l’abonnement.' });
    }
  };

  const handleDeleteSubscription = async (clientId: string, subId: string) => {
    setFeedback(null);
    const { ok, data } = await apiFetch<{ success: boolean; message?: string }>(`/api/admin/clients/${clientId}/subscriptions/${subId}`, {
      method: 'DELETE',
    });
    if (ok && data.success) {
      setFeedback({ type: 'success', message: 'Abonnement supprimé.' });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Impossible de supprimer cet abonnement.' });
    }
  };

  const handleBulkStatusChange = async (targetIds: string[], status: ClientStatus) => {
    if (targetIds.length === 0) return;
    setFeedback(null);
    setStatusMenuOpen(false);
    setContextMenu(null);
    const { ok, data } = await apiFetch<{ success: boolean; updatedCount?: number; message?: string }>('/api/admin/clients/bulk-status', {
      method: 'PATCH',
      body: JSON.stringify({ userIds: targetIds, status }),
    });
    if (ok && data.success) {
      setFeedback({
        type: 'success',
        message: `Statut « ${getStatusDisplay(status).label} » appliqué à ${data.updatedCount ?? targetIds.length} client(s).`,
      });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Échec de mise à jour groupée du statut.' });
    }
  };

  const handleBulkAddSubscription = async () => {
    if (selectedClientIds.length === 0) return;
    setFeedback(null);
    const cleanKey = bulkSubApiKey.trim().toUpperCase();
    if (cleanKey && !API_KEY_PATTERN.test(cleanKey)) {
      setFeedback({ type: 'error', message: 'Format de clé API invalide. Exemple : ZRAT-3427 (ou laissez vide pour générer automatiquement).' });
      return;
    }
    const { ok, data } = await apiFetch<{ success: boolean; updatedCount?: number; message?: string }>('/api/admin/clients/bulk-subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        userIds: selectedClientIds,
        softwareId: bulkSubSoftwareId,
        debutAbonnement: bulkSubDebut,
        finAbonnement: bulkSubFin,
        apiKey: cleanKey || undefined,
      }),
    });
    if (ok && data.success) {
      setShowBulkSubDrawer(false);
      setBulkSubApiKey('');
      setFeedback({
        type: 'success',
        message: `Abonnement attribué à ${data.updatedCount ?? selectedClientIds.length} client(s).`,
      });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', message: data.message || 'Impossible d’attribuer cet abonnement aux clients sélectionnés.' });
    }
  };

  const filteredClients = clients.filter((c) => {
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery = !q || c.username.toLowerCase().includes(q) || c.nom.toLowerCase().includes(q) || c.prenom.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const filteredIds = filteredClients.map((c) => c.id);
  const selectedFilteredCount = filteredIds.filter((id) => selectedClientIds.includes(id)).length;
  const allFilteredSelected = filteredClients.length > 0 && selectedFilteredCount === filteredClients.length;
  const someFilteredSelected = selectedFilteredCount > 0 && !allFilteredSelected;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectClient = (clientId: string) => {
    setSelectedClientIds((prev) => (prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedClientIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedClientIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleClientContextMenu = (e: React.MouseEvent, clientId: string) => {
    e.preventDefault();
    const targets = selectedClientIds.includes(clientId) ? selectedClientIds : [clientId];
    if (!selectedClientIds.includes(clientId)) {
      setSelectedClientIds([clientId]);
    }
    const menuWidth = 240;
    const menuHeight = 250;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), clientIds: targets });
  };

  return (
    <div className='min-h-screen flex flex-col bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100'>
      {/* Top Bar Contract: Breadcrumb on left, 1 primary return action on right */}
      <header className='h-14 shrink-0 px-6 flex items-center justify-between gap-8 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800'>
        <div className='flex items-center gap-3 whitespace-nowrap shrink-0'>
          <img src='/logo.png' alt='E-audit' className='w-7 h-7 rounded object-contain' />
          <span className='font-bold text-sm text-gray-900 dark:text-white'>E-audit</span>
          <span className='text-gray-300 dark:text-gray-700'>/</span>
          <span className='text-sm font-medium text-gray-600 dark:text-gray-300'>Administration SaaS &amp; Abonnements</span>
        </div>

        <button type='button' onClick={onBackToChat} className='inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#6b1102] hover:bg-[#550d01] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0'>
          <ArrowLeft className='w-3.5 h-3.5' />
          <span>Retour au chat</span>
        </button>
      </header>

      <main className='flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-8'>
        {feedback && (
          <div className={`flex items-center gap-2.5 p-3.5 rounded-lg border text-xs font-medium ${feedback.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'}`}>
            {feedback.type === 'success' ? <CheckCircle2 className='w-4 h-4 shrink-0' /> : <AlertTriangle className='w-4 h-4 shrink-0' />}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Composant ADMIN - Back end */}
        <section className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-6'>
          <div className='flex flex-col lg:flex-row lg:items-center justify-between gap-6'>
            <div className='space-y-1'>
              <div className='flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white'>
                <Shield className='w-4 h-4 text-[#6b1102] dark:text-[#ff8a7a]' />
                <span>Politique d’inscription et d’activation SaaS</span>
              </div>
              <p className='text-xs text-gray-500 dark:text-gray-400'>Définit le comportement lors de la création de compte par un nouvel auditeur client.</p>
            </div>

            <div className='grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-gray-100 dark:bg-gray-800 rounded-lg'>
              <button type='button' onClick={() => void handleRegistrationModeChange('cas1')} className={`px-4 py-2.5 rounded-md text-left transition-colors cursor-pointer ${registrationMode === 'cas1' ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                <div className='text-xs font-semibold'>Cas 1 : Autoriser sans restriction</div>
                <div className='text-[11px] text-gray-500 dark:text-gray-400'>Compte autorisé dès l’inscription si clé API valide</div>
              </button>
              <button type='button' onClick={() => void handleRegistrationModeChange('cas2')} className={`px-4 py-2.5 rounded-md text-left transition-colors cursor-pointer ${registrationMode === 'cas2' ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                <div className='text-xs font-semibold'>Cas 2 : Valider avant activation</div>
                <div className='text-[11px] text-gray-500 dark:text-gray-400'>Nouveau compte en attente / suspens par défaut</div>
              </button>
            </div>
          </div>
        </section>

        {/* Composant CLIENT - Back end */}
        <section className='space-y-4'>
          <div className='flex flex-wrap items-center justify-between gap-4'>
            <div>
              <h2 className='text-base font-bold text-gray-900 dark:text-white'>Clients inscrits &amp; Abonnements par logiciel</h2>
              <p className='text-xs text-gray-500 dark:text-gray-400 tabular-nums'>{clients.length} client(s) enregistré(s) · Format clé API : 4 lettres alphabétiques + 4 chiffres (ex : ZRAT-3427)</p>
            </div>

            <div className='flex flex-wrap items-center gap-2'>
              <div className='relative'>
                <Search className='w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2' />
                <input type='text' value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder='Rechercher un client...' className='pl-8 pr-3 py-2 rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:border-[#6b1102]' />
              </div>

              <div className='flex items-center gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-lg text-xs'>
                {(
                  [
                    { id: 'all', label: 'Tous' },
                    { id: 'autorise', label: 'Autorisé' },
                    { id: 'en_attente', label: 'En attente' },
                    { id: 'suspendu', label: 'Suspendu' },
                    { id: 'bloque', label: 'Bloqué' },
                  ] as const
                ).map((tab) => (
                  <button key={tab.id} type='button' onClick={() => setStatusFilter(tab.id)} className={`px-2.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${statusFilter === tab.id ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'}`}>
                    {tab.label}
                  </button>
                ))}
              </div>

              <button type='button' onClick={() => setShowNewClient((v) => !v)} className='inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6b1102] hover:bg-[#550d01] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                <UserPlus className='w-3.5 h-3.5' />
                <span>Nouveau client</span>
              </button>
            </div>
          </div>

          {showNewClient && (
            <form onSubmit={(e) => void handleCreateClient(e)} className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-5 space-y-4'>
              <div className='text-sm font-semibold text-gray-900 dark:text-white'>Créer un compte client</div>
              <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3'>
                <input type='text' value={newClientNom} onChange={(e) => setNewClientNom(e.target.value)} placeholder='Nom' required className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                <input type='text' value={newClientPrenom} onChange={(e) => setNewClientPrenom(e.target.value)} placeholder='Prénom' required className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                <input type='email' value={newClientEmail} onChange={(e) => setNewClientEmail(e.target.value)} placeholder='Email' required className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                <input type='text' value={newClientUsername} onChange={(e) => setNewClientUsername(e.target.value)} placeholder='Identifiant (ex: client1)' required className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                <input type='password' value={newClientPassword} onChange={(e) => setNewClientPassword(e.target.value)} placeholder='Mot passe (min 6 car.)' required className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                <select value={newClientStatus} onChange={(e) => setNewClientStatus(e.target.value as ClientStatus)} className='px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs'>
                  <option value='autorise'>Autorisé</option>
                  <option value='en_attente'>En attente</option>
                  <option value='suspendu'>Suspendu</option>
                  <option value='bloque'>Bloqué</option>
                </select>
              </div>
              <div className='flex items-center gap-2 justify-end'>
                <button type='button' onClick={() => setShowNewClient(false)} className='px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 text-xs cursor-pointer'>
                  Annuler
                </button>
                <button type='submit' className='px-4 py-1.5 rounded-lg bg-[#6b1102] text-white text-xs font-semibold cursor-pointer'>
                  Créer le client
                </button>
              </div>
            </form>
          )}

          {/* Multi-Client Selection Bar & Contextual Status Menu */}
          {!loading && filteredClients.length > 0 && (
            <div className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl px-4 py-3 space-y-3'>
              <div className='flex flex-wrap items-center justify-between gap-3'>
                <div className='flex items-center gap-3'>
                  <label className='inline-flex items-center gap-2.5 text-xs font-medium text-gray-700 dark:text-gray-200 cursor-pointer select-none'>
                    <input ref={selectAllCheckboxRef} type='checkbox' checked={allFilteredSelected} onChange={toggleSelectAllFiltered} className='w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-[#6b1102] focus:ring-[#6b1102] cursor-pointer' />
                    <span>Tout sélectionner</span>
                  </label>
                  <span className='text-xs text-gray-500 dark:text-gray-400 tabular-nums'>{selectedClientIds.length > 0 ? `${selectedClientIds.length} client(s) sélectionné(s)` : 'Cochez un ou plusieurs clients (ou clic droit sur une fiche)'}</span>
                  {selectedClientIds.length > 0 && (
                    <button type='button' onClick={() => setSelectedClientIds([])} className='inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900 dark:hover:text-white cursor-pointer'>
                      <X className='w-3.5 h-3.5' />
                      <span>Désélectionner</span>
                    </button>
                  )}
                </div>

                <div className='flex flex-wrap items-center gap-2'>
                  {/* Menu contextuel de statut */}
                  <div ref={statusMenuRef} className='relative'>
                    <button type='button' disabled={selectedClientIds.length === 0} onClick={() => setStatusMenuOpen((v) => !v)} className='inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-gray-800 dark:text-gray-100 transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                      <span>Appliquer un statut</span>
                      {selectedClientIds.length > 0 && <span className='font-mono text-[#6b1102] dark:text-[#ff8a7a]'>({selectedClientIds.length})</span>}
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${statusMenuOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {statusMenuOpen && selectedClientIds.length > 0 && (
                      <div className='absolute right-0 mt-1.5 w-64 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl py-1.5 z-40'>
                        <div className='px-3 py-1.5 border-b border-gray-100 dark:border-gray-800 text-[11px] font-semibold uppercase tracking-wider text-gray-400'>Statut pour {selectedClientIds.length} client(s)</div>
                        <button type='button' onClick={() => void handleBulkStatusChange(selectedClientIds, 'autorise')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-gray-800 dark:text-gray-100 cursor-pointer'>
                          <CheckCircle2 className='w-4 h-4 text-emerald-600 shrink-0' />
                          <div>
                            <div className='font-semibold text-emerald-700 dark:text-emerald-400'>Autoriser</div>
                            <div className='text-[11px] text-gray-500'>Accès actif (selon clés API)</div>
                          </div>
                        </button>
                        <button type='button' onClick={() => void handleBulkStatusChange(selectedClientIds, 'en_attente')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/30 text-gray-800 dark:text-gray-100 cursor-pointer'>
                          <Clock className='w-4 h-4 text-amber-600 shrink-0' />
                          <div>
                            <div className='font-semibold text-amber-700 dark:text-amber-400'>En attente</div>
                            <div className='text-[11px] text-gray-500'>Validation admin requise</div>
                          </div>
                        </button>
                        <button type='button' onClick={() => void handleBulkStatusChange(selectedClientIds, 'suspendu')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/30 text-gray-800 dark:text-gray-100 cursor-pointer'>
                          <PauseCircle className='w-4 h-4 text-amber-600 shrink-0' />
                          <div>
                            <div className='font-semibold text-amber-700 dark:text-amber-400'>Suspendre</div>
                            <div className='text-[11px] text-gray-500'>Zone de saisie uniquement bloquée</div>
                          </div>
                        </button>
                        <button type='button' onClick={() => void handleBulkStatusChange(selectedClientIds, 'bloque')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-red-50 dark:hover:bg-red-950/30 text-gray-800 dark:text-gray-100 cursor-pointer'>
                          <Ban className='w-4 h-4 text-red-600 shrink-0' />
                          <div>
                            <div className='font-semibold text-red-600 dark:text-red-400'>Bloquer</div>
                            <div className='text-[11px] text-gray-500'>Menu Démarrer et saisie bloqués</div>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  <button type='button' disabled={selectedClientIds.length === 0} onClick={() => setShowBulkSubDrawer((v) => !v)} className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                    <Plus className='w-3.5 h-3.5' />
                    <span>Attribuer logiciel</span>
                  </button>
                </div>
              </div>

              {showBulkSubDrawer && selectedClientIds.length > 0 && (
                <div className='pt-3 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-end gap-3 text-xs'>
                  <div>
                    <label className='block text-[11px] font-medium text-gray-500 mb-1'>Logiciel</label>
                    <select value={bulkSubSoftwareId} onChange={(e) => setBulkSubSoftwareId(e.target.value)} className='px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800'>
                      {softwares.map((sw) => (
                        <option key={sw.id} value={sw.id}>
                          {sw.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className='block text-[11px] font-medium text-gray-500 mb-1'>Début abonnement</label>
                    <input type='date' value={bulkSubDebut} onChange={(e) => setBulkSubDebut(e.target.value)} className='px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums' />
                  </div>
                  <div>
                    <label className='block text-[11px] font-medium text-gray-500 mb-1'>Fin abonnement</label>
                    <input type='date' value={bulkSubFin} onChange={(e) => setBulkSubFin(e.target.value)} className='px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums' />
                  </div>
                  <div>
                    <label className='block text-[11px] font-medium text-gray-500 mb-1'>Clé API commune (ou vide = auto)</label>
                    <div className='flex items-center gap-1'>
                      <input type='text' value={bulkSubApiKey} onChange={(e) => setBulkSubApiKey(e.target.value.toUpperCase())} placeholder='Auto / ZRAT-3427' maxLength={9} className='w-36 px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono uppercase' />
                      <button type='button' onClick={() => setBulkSubApiKey(generateClientApiKey())} title='Générer une clé API' className='p-1.5 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
                        <RefreshCw className='w-3.5 h-3.5' />
                      </button>
                    </div>
                  </div>
                  <div className='flex items-center gap-2 ml-auto'>
                    <button type='button' onClick={() => setShowBulkSubDrawer(false)} className='px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 cursor-pointer'>
                      Annuler
                    </button>
                    <button type='button' onClick={() => void handleBulkAddSubscription()} className='px-4 py-1.5 rounded-md bg-[#6b1102] text-white font-semibold cursor-pointer'>
                      Appliquer à {selectedClientIds.length} client(s)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {loading ? (
            <div className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-8 text-center text-xs text-gray-500'>Chargement des clients SaaS...</div>
          ) : filteredClients.length === 0 ? (
            <div className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-8 text-center text-xs text-gray-500'>Aucun client ne correspond aux critères sélectionnés.</div>
          ) : (
            <div className='space-y-4'>
              {filteredClients.map((client) => {
                const statusInfo = getStatusDisplay(client.status);
                const isAddingSub = addSubClientId === client.id;
                const isEditingPwd = passwordEditClientId === client.id;
                const isSelected = selectedClientIds.includes(client.id);

                return (
                  <div key={client.id} onContextMenu={(e) => handleClientContextMenu(e, client.id)} className={`bg-white dark:bg-gray-900 border rounded-xl overflow-hidden transition-colors ${isSelected ? 'border-[#6b1102] ring-1 ring-[#6b1102]/30' : 'border-gray-200 dark:border-gray-800'}`}>
                    {/* Client Header Row */}
                    <div className='px-5 py-4 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-4'>
                      <div className='flex items-center gap-3.5 flex-1 min-w-[280px]'>
                        <input type='checkbox' checked={isSelected} onChange={() => toggleSelectClient(client.id)} aria-label={`Sélectionner Client ${client.no}`} className='w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-[#6b1102] focus:ring-[#6b1102] cursor-pointer shrink-0' />
                        <div className='grid grid-cols-2 sm:grid-cols-6 gap-4 text-xs flex-1'>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>No</div>
                            <div className='font-mono tabular-nums font-semibold text-gray-900 dark:text-white'>Client {client.no}</div>
                          </div>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>Nom</div>
                            <div className='font-medium text-gray-900 dark:text-gray-100'>{client.nom || '—'}</div>
                          </div>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>Prénom</div>
                            <div className='font-medium text-gray-900 dark:text-gray-100'>{client.prenom || '—'}</div>
                          </div>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>Email / Login</div>
                            <div className='font-medium text-gray-900 dark:text-gray-100 truncate' title={client.email || client.username}>
                              {client.email || client.username}
                            </div>
                          </div>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>Mot passe login</div>
                            {isEditingPwd ? (
                              <div className='flex items-center gap-1 mt-0.5'>
                                <input type='text' value={passwordDraft} onChange={(e) => setPasswordDraft(e.target.value)} placeholder='Nouveau' className='w-24 px-2 py-1 rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs' />
                                <button type='button' onClick={() => void handleSaveNewPassword(client.id)} className='px-2 py-1 rounded bg-[#6b1102] text-white text-[11px] cursor-pointer'>
                                  OK
                                </button>
                              </div>
                            ) : (
                              <button
                                type='button'
                                onClick={() => {
                                  setPasswordEditClientId(client.id);
                                  setPasswordDraft('');
                                }}
                                className='inline-flex items-center gap-1 font-mono text-gray-700 dark:text-gray-300 hover:text-[#6b1102] cursor-pointer'
                              >
                                <Lock className='w-3 h-3' />
                                <span>•••••••• · Modifier</span>
                              </button>
                            )}
                          </div>
                          <div>
                            <div className='text-[11px] text-gray-500 dark:text-gray-400'>Statut</div>
                            <div className={`font-semibold ${statusInfo.colorClass}`}>{statusInfo.label}</div>
                          </div>
                        </div>
                      </div>

                      {/* Admin Actions for Client Status */}
                      <div className='flex flex-wrap items-center gap-1.5 shrink-0'>
                        {client.status !== 'autorise' && (
                          <button type='button' onClick={() => void handleClientStatusChange(client.id, 'autorise')} className='px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                            {client.status === 'en_attente' ? "Lever l'attente" : 'Autoriser'}
                          </button>
                        )}
                        {client.status !== 'suspendu' && (
                          <button type='button' onClick={() => void handleClientStatusChange(client.id, 'suspendu')} className='px-3 py-1.5 rounded-md border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                            Suspendre
                          </button>
                        )}
                        {client.status !== 'bloque' && (
                          <button type='button' onClick={() => void handleClientStatusChange(client.id, 'bloque')} className='px-3 py-1.5 rounded-md border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0'>
                            Bloquer
                          </button>
                        )}
                        <button
                          type='button'
                          onClick={() => {
                            setAddSubClientId(isAddingSub ? null : client.id);
                            setSubApiKey(generateClientApiKey());
                          }}
                          className='inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0'
                        >
                          <Plus className='w-3.5 h-3.5' />
                          <span>Logiciel</span>
                        </button>
                      </div>
                    </div>

                    {/* Add Software Subscription Drawer */}
                    {isAddingSub && (
                      <div className='px-5 py-3 bg-gray-50/70 dark:bg-gray-800/30 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-end gap-3 text-xs'>
                        <div>
                          <label className='block text-[11px] font-medium text-gray-500 mb-1'>Logiciel</label>
                          <select value={subSoftwareId} onChange={(e) => setSubSoftwareId(e.target.value)} className='px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800'>
                            {softwares.map((sw) => (
                              <option key={sw.id} value={sw.id}>
                                {sw.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className='block text-[11px] font-medium text-gray-500 mb-1'>Début abonnement</label>
                          <input type='date' value={subDebut} onChange={(e) => setSubDebut(e.target.value)} className='px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums' />
                        </div>
                        <div>
                          <label className='block text-[11px] font-medium text-gray-500 mb-1'>Fin abonnement</label>
                          <input type='date' value={subFin} onChange={(e) => setSubFin(e.target.value)} className='px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums' />
                        </div>
                        <div>
                          <label className='block text-[11px] font-medium text-gray-500 mb-1'>Clé API (ex: ZRAT-3427)</label>
                          <div className='flex items-center gap-1'>
                            <input type='text' value={subApiKey} onChange={(e) => setSubApiKey(e.target.value.toUpperCase())} maxLength={9} className='w-32 px-2.5 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono uppercase' />
                            <button type='button' onClick={() => setSubApiKey(generateClientApiKey())} title='Générer une clé API' className='p-1.5 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
                              <RefreshCw className='w-3.5 h-3.5' />
                            </button>
                          </div>
                        </div>
                        <div className='flex items-center gap-2 ml-auto'>
                          <button type='button' onClick={() => setAddSubClientId(null)} className='px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-700 cursor-pointer'>
                            Annuler
                          </button>
                          <button type='button' onClick={() => void handleAddSubscription(client.id)} className='px-4 py-1.5 rounded-md bg-[#6b1102] text-white font-semibold cursor-pointer'>
                            Attribuer
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Subscriptions Table per Client */}
                    <div className='overflow-x-auto'>
                      <table className='min-w-full text-xs'>
                        <thead>
                          <tr className='border-b border-gray-100 dark:border-gray-800 text-gray-500 dark:text-gray-400'>
                            <th className='px-4 py-2 text-left font-semibold'>No</th>
                            <th className='px-4 py-2 text-left font-semibold'>Logiciel</th>
                            <th className='px-4 py-2 text-left font-semibold'>Début abonnement</th>
                            <th className='px-4 py-2 text-left font-semibold'>Fin abonnement</th>
                            <th className='px-4 py-2 text-left font-semibold'>Clé API (Back-end)</th>
                            <th className='px-4 py-2 text-left font-semibold'>Conformité Client</th>
                            <th className='px-4 py-2 text-right font-semibold'>Actions</th>
                          </tr>
                        </thead>
                        <tbody className='divide-y divide-gray-100 dark:divide-gray-800'>
                          {client.subscriptions.length === 0 ? (
                            <tr>
                              <td colSpan={7} className='px-4 py-3 text-gray-400 dark:text-gray-500'>
                                0 abonnement logiciel attribué à ce client.
                              </td>
                            </tr>
                          ) : (
                            client.subscriptions.map((sub) => {
                              const edit = subEdits[sub.id] || {
                                debutAbonnement: sub.debutAbonnement,
                                finAbonnement: sub.finAbonnement,
                                apiKey: sub.apiKey,
                              };
                              return (
                                <tr key={sub.id} className='hover:bg-gray-50 dark:hover:bg-gray-800/40'>
                                  <td className='px-4 py-2 font-mono tabular-nums text-gray-500'>{sub.no}</td>
                                  <td className='px-4 py-2 font-semibold text-gray-900 dark:text-gray-100 whitespace-nowrap'>{sub.softwareName}</td>
                                  <td className='px-4 py-2'>
                                    <input
                                      type='date'
                                      value={edit.debutAbonnement}
                                      onChange={(e) =>
                                        setSubEdits((prev) => ({
                                          ...prev,
                                          [sub.id]: { ...edit, debutAbonnement: e.target.value },
                                        }))
                                      }
                                      className='px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums text-xs'
                                    />
                                  </td>
                                  <td className='px-4 py-2'>
                                    <input
                                      type='date'
                                      value={edit.finAbonnement}
                                      onChange={(e) =>
                                        setSubEdits((prev) => ({
                                          ...prev,
                                          [sub.id]: { ...edit, finAbonnement: e.target.value },
                                        }))
                                      }
                                      className='px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono tabular-nums text-xs'
                                    />
                                  </td>
                                  <td className='px-4 py-2'>
                                    <div className='flex items-center gap-1'>
                                      <KeyRound className='w-3 h-3 text-gray-400 shrink-0' />
                                      <input
                                        type='text'
                                        value={edit.apiKey}
                                        maxLength={9}
                                        onChange={(e) =>
                                          setSubEdits((prev) => ({
                                            ...prev,
                                            [sub.id]: { ...edit, apiKey: e.target.value.toUpperCase() },
                                          }))
                                        }
                                        className='w-28 px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-mono uppercase text-xs'
                                      />
                                      <button
                                        type='button'
                                        title='Générer nouvelle clé'
                                        onClick={() =>
                                          setSubEdits((prev) => ({
                                            ...prev,
                                            [sub.id]: { ...edit, apiKey: generateClientApiKey() },
                                          }))
                                        }
                                        className='p-1 rounded border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'
                                      >
                                        <RefreshCw className='w-3 h-3' />
                                      </button>
                                    </div>
                                  </td>
                                  <td className='px-4 py-2 whitespace-nowrap'>
                                    {sub.apiKeyConform && sub.periodValid ? (
                                      <span className='text-emerald-700 dark:text-emerald-400 font-medium'>Conforme · {sub.daysRemaining} j</span>
                                    ) : (
                                      <span className='text-gray-500 dark:text-gray-400'>
                                        {sub.periodValid ? 'Clé client en attente' : 'Période expirée'} · Saisie : <span className='font-mono'>{sub.clientApiKey || '—'}</span>
                                      </span>
                                    )}
                                  </td>
                                  <td className='px-4 py-2 text-right whitespace-nowrap'>
                                    <div className='inline-flex items-center gap-1.5'>
                                      <button type='button' onClick={() => void handleUpdateSubscription(client.id, sub)} title='Enregistrer' className='inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200 font-medium cursor-pointer'>
                                        <Save className='w-3 h-3' />
                                        <span>Sauver</span>
                                      </button>
                                      <button type='button' onClick={() => void handleDeleteSubscription(client.id, sub.id)} title='Supprimer' className='p-1.5 rounded border border-gray-200 dark:border-gray-800 hover:bg-red-50 dark:hover:bg-red-950/40 text-gray-500 hover:text-red-600 cursor-pointer'>
                                        <Trash2 className='w-3.5 h-3.5' />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Right-click Floating Context Menu for Selected Clients Status */}
      {contextMenu && (
        <div ref={contextMenuRef} style={{ top: contextMenu.y, left: contextMenu.x }} className='fixed z-50 w-60 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl py-1.5'>
          <div className='px-3.5 py-1.5 border-b border-gray-100 dark:border-gray-800 text-[11px] font-semibold uppercase tracking-wider text-gray-400'>
            Appliquer statut ({contextMenu.clientIds.length} client{contextMenu.clientIds.length > 1 ? 's' : ''})
          </div>
          <button type='button' onClick={() => void handleBulkStatusChange(contextMenu.clientIds, 'autorise')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 font-semibold cursor-pointer'>
            <CheckCircle2 className='w-4 h-4 shrink-0' />
            <span>Autoriser</span>
          </button>
          <button type='button' onClick={() => void handleBulkStatusChange(contextMenu.clientIds, 'en_attente')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-400 font-semibold cursor-pointer'>
            <Clock className='w-4 h-4 shrink-0' />
            <span>Mettre en attente</span>
          </button>
          <button type='button' onClick={() => void handleBulkStatusChange(contextMenu.clientIds, 'suspendu')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-400 font-semibold cursor-pointer'>
            <PauseCircle className='w-4 h-4 shrink-0' />
            <span>Suspendre</span>
          </button>
          <button type='button' onClick={() => void handleBulkStatusChange(contextMenu.clientIds, 'bloque')} className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 font-semibold cursor-pointer'>
            <Ban className='w-4 h-4 shrink-0' />
            <span>Bloquer</span>
          </button>
          <div className='my-1 border-t border-gray-100 dark:border-gray-800' />
          <button
            type='button'
            onClick={() => {
              setContextMenu(null);
              setShowBulkSubDrawer(true);
            }}
            className='w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200 font-medium cursor-pointer'
          >
            <Plus className='w-4 h-4 shrink-0' />
            <span>Attribuer un logiciel...</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
