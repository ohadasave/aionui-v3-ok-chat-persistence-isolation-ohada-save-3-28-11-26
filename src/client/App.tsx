import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Search, Trash2, LogOut, Moon, Sun, PanelLeftClose, PanelLeftOpen, Send, Copy, Check, ArrowUp, ArrowDown, User as UserIcon, Loader2, Sparkles, GitBranch, KeyRound, Shield, Lock, AlertTriangle } from 'lucide-react';
import { apiFetch, clearAuthToken, getAdminToken, setAdminToken } from './api';
import type { Conversation, Message, User, WorkflowType, ConsoEntry, SaasSoftwareInfo } from './types';
import AuthPage from './components/AuthPage';
import DemarrerMenu from './components/DemarrerMenu';
import MarkdownMessage from './components/MarkdownMessage';
import ApiKeyClientModal from './components/ApiKeyClientModal';
import AdminDashboard from './components/AdminDashboard';
import AdminPasswordModal from './components/AdminPasswordModal';
import ScreenSelector from './components/ScreenSelector';
import { debouncedAdjust, getCurrentScreenMode } from './utils/screenManager';

function formatShortDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(ts));
  } catch {
    return '';
  }
}

function formatTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  } catch {
    return '';
  }
}

function getTableSignature(table: HTMLTableElement): string {
  const existingId = table.getAttribute('data-table-id');
  if (existingId) return existingId;
  const headers = Array.from(table.querySelectorAll('th'))
    .map((th) => (th.textContent || '').trim())
    .join('|');
  const idx = table.getAttribute('data-table-index') || '0';
  return `${idx}:${headers.slice(0, 80)}`;
}

function mergeUniqueMessages(existing: Message[], incoming: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const m of existing) {
    byId.set(m.id, m);
  }
  for (const m of incoming) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

function appendUniqueMessage(prev: Message[], msg: Message): Message[] {
  if (prev.some((m) => m.id === msg.id)) {
    return prev.map((m) => (m.id === msg.id ? msg : m));
  }
  return [...prev, msg];
}

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('eaudit_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [newWorkflowType, setNewWorkflowType] = useState<WorkflowType>('n8n');

  const [inputText, setInputText] = useState('');
  const [selectedSoftwareId, setSelectedSoftwareId] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [softwares, setSoftwares] = useState<SaasSoftwareInfo[]>([]);
  const [activeView, setActiveView] = useState<'chat' | 'admin'>('chat');
  const [apiKeysModalOpen, setApiKeysModalOpen] = useState(false);
  const [adminPasswordModalOpen, setAdminPasswordModalOpen] = useState(false);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeConversationIdRef = useRef<string | null>(activeConversationId);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('eaudit_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [isDark]);

  // Check current session
  useEffect(() => {
    let mounted = true;
    const checkAuth = async () => {
      try {
        const { ok, data } = await apiFetch<{ success: boolean; user?: User }>('/api/auth/user');
        if (mounted && ok && data.success && data.user) {
          setUser(data.user);
        }
      } finally {
        if (mounted) setAuthChecking(false);
      }
    };
    void checkAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const loadConversations = useCallback(async (selectFirstIfNone = true) => {
    const { ok, data } = await apiFetch<{ success: boolean; conversations?: Conversation[] }>('/api/conversations');
    if (ok && data.success && Array.isArray(data.conversations)) {
      setConversations(data.conversations);
      if (selectFirstIfNone && data.conversations.length > 0) {
        setActiveConversationId((prev) => prev || data.conversations![0].id);
      }
    }
  }, []);

  const refreshClientSubscriptions = useCallback(async () => {
    const { ok, data } = await apiFetch<{ success: boolean; softwares?: SaasSoftwareInfo[]; user?: User }>('/api/client/subscriptions');
    if (ok && data.success) {
      if (Array.isArray(data.softwares)) {
        setSoftwares(data.softwares);
      }
      if (data.user) {
        setUser(data.user);
      }
    }
  }, []);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (userId) {
      void loadConversations(true);
      void refreshClientSubscriptions();
    } else {
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      setSoftwares([]);
      setActiveView('chat');
      setApiKeysModalOpen(false);
      setSelectedSoftwareId(undefined);
    }
  }, [userId, loadConversations, refreshClientSubscriptions]);

  const loadConversationMessages = useCallback(async (convId: string) => {
    setLoadingConv(true);
    try {
      const { ok, data } = await apiFetch<{ success: boolean; conversation?: Conversation; messages?: Message[] }>(`/api/conversations/${convId}`);
      if (ok && data.success && activeConversationIdRef.current === convId) {
        const loaded = Array.isArray(data.messages) ? data.messages : [];
        setMessages((prev) =>
          mergeUniqueMessages(
            prev.filter((m) => m.conversationId === convId),
            loaded
          )
        );
      }
    } finally {
      if (activeConversationIdRef.current === convId) {
        setLoadingConv(false);
      }
    }
  }, []);

  useEffect(() => {
    if (activeConversationId) {
      void loadConversationMessages(activeConversationId);
    } else {
      setMessages([]);
    }
  }, [activeConversationId, loadConversationMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    const mode = getCurrentScreenMode();
    if (mode === 'normal' || activeView !== 'chat') return;
    const timer = setTimeout(() => {
      debouncedAdjust();
    }, 220);
    return () => clearTimeout(timer);
  }, [sidebarOpen, activeView, activeConversationId, messages.length]);

  // Expose claraverseSyncAPI bridge for public/scripts/conso.js
  useEffect(() => {
    window.claraverseSyncAPI = {
      getCurrentSessionId: () => activeConversationId || 'default_session',
      getSavedConsolidation: (table: HTMLTableElement): ConsoEntry | null => {
        const msgId = table.getAttribute('data-message-id');
        const sig = getTableSignature(table);
        const msg = msgId ? messages.find((m) => m.id === msgId) : [...messages].reverse().find((m) => m.role === 'assistant');
        const consoData = msg?.metadata?.consoData;
        if (!consoData) return null;
        return consoData[sig] || Object.values(consoData)[0] || null;
      },
      saveConsolidation: (table: HTMLTableElement, payload: { fullContent?: string; simpleContent?: string }) => {
        if (!activeConversationId) return;
        const msgId = table.getAttribute('data-message-id') || [...messages].reverse().find((m) => m.role === 'assistant')?.id;
        if (!msgId) return;
        const sig = getTableSignature(table);
        void apiFetch(`/api/conversations/${activeConversationId}/messages/${msgId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            metadataPatch: {
              consoData: {
                [sig]: {
                  fullContent: payload.fullContent,
                  simpleContent: payload.simpleContent,
                  updatedAt: Date.now(),
                },
              },
            },
          }),
        });
      },
      forceSaveTable: () => {
        // Table edits and consolidation are persisted via PATCH /api/conversations/:id/messages/:messageId
      },
      saveAllTables: () => {
        // Handled via message metadata patch
      },
    };
    return () => {
      delete window.claraverseSyncAPI;
    };
  }, [activeConversationId, messages]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    clearAuthToken();
    setUser(null);
  };

  const handleCreateConversation = async (typeOverride?: WorkflowType): Promise<Conversation | null> => {
    const wfType = typeOverride ?? newWorkflowType;
    const { ok, data } = await apiFetch<{ success: boolean; conversation?: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ name: 'Nouvelle mission E-audit', type: wfType }),
    });
    if (ok && data.success && data.conversation) {
      const created = data.conversation;
      setConversations((prev) => (prev.some((c) => c.id === created.id) ? prev : [created, ...prev]));
      activeConversationIdRef.current = created.id;
      setActiveConversationId(created.id);
      setMessages([]);
      return created;
    }
    return null;
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    const { ok } = await apiFetch(`/api/conversations/${convId}`, { method: 'DELETE' });
    if (ok) {
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== convId);
        if (activeConversationId === convId) {
          setActiveConversationId(next[0]?.id ?? null);
        }
        return next;
      });
    }
  };

  const pollJobCompletion = async (convId: string, jobId: string): Promise<void> => {
    const maxAttempts = 160; // up to ~5 min 20s
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const { ok, data } = await apiFetch<{
        success: boolean;
        status: 'pending' | 'completed';
        assistantMessage?: Message;
        conversation?: Conversation;
      }>(`/api/conversations/${convId}/jobs/${jobId}`);

      if (!ok || !data.success) break;
      if (data.status === 'completed') {
        if (data.assistantMessage) {
          setMessages((prev) => appendUniqueMessage(prev, data.assistantMessage!));
        }
        if (data.conversation) {
          setConversations((prev) => prev.map((c) => (c.id === data.conversation!.id ? data.conversation! : c)));
        }
        return;
      }
    }
  };

  const handleSendMessage = async () => {
    const trimmed = inputText.trim();
    const isInputBlockedNow = user && user.role !== 'admin' && (user.status === 'bloque' || user.status === 'suspendu' || user.status === 'en_attente');
    if (!trimmed || sending || isInputBlockedNow) return;

    const softwareHint = selectedSoftwareId;
    setSending(true);
    setInputText('');
    setSelectedSoftwareId(undefined);

    try {
      let targetConvId = activeConversationId;
      if (!targetConvId) {
        const created = await handleCreateConversation();
        if (!created) return;
        targetConvId = created.id;
      }

      const { ok, data } = await apiFetch<{
        success: boolean;
        pending?: boolean;
        jobId?: string;
        userMessage?: Message;
        assistantMessage?: Message;
        conversation?: Conversation;
      }>(`/api/conversations/${targetConvId}/send`, {
        method: 'POST',
        body: JSON.stringify({ content: trimmed, softwareId: softwareHint }),
      });

      if (!ok || !data.success) return;

      if (data.userMessage) {
        setMessages((prev) => appendUniqueMessage(prev, data.userMessage!));
      }
      if (data.conversation) {
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === data.conversation!.id);
          const updated = exists ? prev.map((c) => (c.id === data.conversation!.id ? data.conversation! : c)) : [data.conversation!, ...prev];
          return [...updated].sort((a, b) => b.updatedAt - a.updatedAt);
        });
      }

      if (data.pending && data.jobId) {
        await pollJobCompletion(targetConvId, data.jobId);
      } else if (data.assistantMessage) {
        setMessages((prev) => appendUniqueMessage(prev, data.assistantMessage!));
      }
    } finally {
      setSending(false);
    }
  };

  const handleUpdateMessageContent = async (messageId: string, newContent: string) => {
    if (!activeConversationId) return;
    const { ok, data } = await apiFetch<{ success: boolean; message?: Message }>(`/api/conversations/${activeConversationId}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content: newContent }),
    });
    if (ok && data.success && data.message) {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? data.message! : m)));
    }
  };

  const handleInsertCommand = (command: string, softwareId?: string) => {
    if (softwareId) {
      setSelectedSoftwareId(softwareId);
    }
    setInputText((prev) => (prev.trim() ? `${prev.trim()}\n${command}` : command));
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const scrollToTop = () => {
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleAdminButtonClick = () => {
    if (activeView === 'admin') {
      setActiveView('chat');
      return;
    }
    if (getAdminToken()) {
      setActiveView('admin');
      return;
    }
    setAdminPasswordModalOpen(true);
  };

  const handleVerifyAdminPassword = async (password: string): Promise<string | null> => {
    try {
      const { ok, data } = await apiFetch<{ success: boolean; adminToken?: string; message?: string }>('/api/admin/unlock', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      if (!ok || !data.success || !data.adminToken) {
        return data.message || 'Mot de passe administrateur incorrect.';
      }
      setAdminToken(data.adminToken);
      setAdminPasswordModalOpen(false);
      setActiveView('admin');
      return null;
    } catch {
      return 'Impossible de joindre le serveur E-audit.';
    }
  };

  if (authChecking) {
    return (
      <div className='min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 text-gray-600 dark:text-gray-300'>
        <div className='flex items-center gap-3'>
          <Loader2 className='w-5 h-5 animate-spin text-[#6b1102]' />
          <span className='text-sm font-medium'>Chargement d&apos;E-audit...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthPage
        onAuthenticated={(authenticatedUser, openAdmin) => {
          setUser(authenticatedUser);
          if (openAdmin) {
            setActiveView('admin');
          }
        }}
      />
    );
  }

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const filteredConversations = conversations.filter((c) => c.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));
  const clientStatus = user.status || 'autorise';
  const isBlocked = user.role !== 'admin' && clientStatus === 'bloque';
  const isInputLocked = user.role !== 'admin' && (clientStatus === 'bloque' || clientStatus === 'suspendu' || clientStatus === 'en_attente');
  const activeUnlockedCount = user.role === 'admin' ? softwares.length : Object.values(user.softwareAccess || {}).filter((s) => s.nodeUnlocked).length;

  return (
    <div className='flex h-screen w-screen overflow-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100'>
      {/* Sidebar */}
      <aside className={`${sidebarOpen ? 'w-72' : 'w-0 overflow-hidden'} shrink-0 flex flex-col bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 transition-all duration-200`}>
        <div className='p-4 flex items-center justify-between border-b border-gray-100 dark:border-gray-800'>
          <div className='flex items-center gap-2.5'>
            <img src='/logo.png' alt='E-audit' className='w-9 h-9 rounded-lg object-contain' />
            <div>
              <div className='font-bold text-base leading-tight text-gray-900 dark:text-white'>E-audit</div>
              <div className='text-[10px] font-semibold tracking-wider text-gray-500 dark:text-gray-400 uppercase'>AUDIT &amp; CONTRÔLE</div>
            </div>
          </div>
          <button type='button' onClick={() => setSidebarOpen(false)} title='Réduire le panneau' className='p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
            <PanelLeftClose className='w-4 h-4' />
          </button>
        </div>

        <div className='p-3 space-y-2.5'>
          <button type='button' onClick={() => void handleCreateConversation()} className='w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#6b1102] hover:bg-[#550d01] text-white font-semibold text-sm shadow-sm transition-colors cursor-pointer'>
            <Plus className='w-4 h-4' />
            <span>Nouvelle mission</span>
          </button>

          <div className='flex items-center gap-1 rounded-lg bg-gray-100 dark:bg-gray-800 p-1 text-xs'>
            <button type='button' onClick={() => setNewWorkflowType('n8n')} className={`flex-1 py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer ${newWorkflowType === 'n8n' ? 'bg-white dark:bg-gray-700 text-[#6b1102] dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}>
              Standard n8n
            </button>
            <button type='button' onClick={() => setNewWorkflowType('n8n-multi-workflow')} className={`flex-1 py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer ${newWorkflowType === 'n8n-multi-workflow' ? 'bg-white dark:bg-gray-700 text-[#6b1102] dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}>
              Multi-Workflow
            </button>
          </div>

          <div className='relative'>
            <Search className='w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2' />
            <input type='text' value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder='Rechercher...' className='w-full pl-8 pr-3 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-transparent focus:border-gray-300 dark:focus:border-gray-600 text-xs text-gray-800 dark:text-gray-100 placeholder-gray-400 focus:outline-none' />
          </div>
        </div>

        <div className='px-4 py-1.5 text-[11px] font-semibold tracking-wider text-gray-400 uppercase'>HISTORIQUE ({filteredConversations.length})</div>

        <div className='flex-1 overflow-y-auto px-2 pb-3 space-y-1 eaudit-scroll'>
          {filteredConversations.length === 0 ? (
            <div className='px-3 py-6 text-center text-xs text-gray-400'>Aucune mission trouvée</div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  role='button'
                  tabIndex={0}
                  onClick={() => {
                    setActiveConversationId(conv.id);
                    setActiveView('chat');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setActiveConversationId(conv.id);
                      setActiveView('chat');
                    }
                  }}
                  className={`group flex items-start justify-between gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${isActive && activeView === 'chat' ? 'bg-[#6b1102]/10 dark:bg-[#6b1102]/25 text-[#6b1102] dark:text-[#ff8a7a]' : 'hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300'}`}
                >
                  <div className='min-w-0 flex-1'>
                    <div className='text-xs font-medium truncate'>{conv.name}</div>
                    <div className='mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500'>
                      <span>{conv.type === 'n8n-multi-workflow' ? 'multi' : 'n8n'}</span>
                      <span>·</span>
                      <span>{formatShortDate(conv.updatedAt)}</span>
                    </div>
                  </div>
                  <button type='button' onClick={(e) => void handleDeleteConversation(e, conv.id)} title='Supprimer cette mission' className='opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/40 text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity cursor-pointer'>
                    <Trash2 className='w-3.5 h-3.5' />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* User Footer */}
        <div className='p-3 border-t border-gray-100 dark:border-gray-800 space-y-2'>
          <div className='flex items-center justify-between px-2 py-1.5'>
            <div className='flex items-center gap-2.5 min-w-0'>
              <div className='w-8 h-8 rounded-full bg-[#6b1102]/10 dark:bg-[#6b1102]/30 text-[#6b1102] dark:text-[#ff8a7a] flex items-center justify-center shrink-0'>
                <UserIcon className='w-4 h-4' />
              </div>
              <div className='min-w-0'>
                <div className='text-xs font-semibold text-gray-800 dark:text-gray-100 truncate'>{user.username}</div>
                <div className='text-[11px] text-gray-400'>{user.role === 'admin' ? 'Administrateur' : `${activeUnlockedCount}/${softwares.length || 11} logiciel(s)`}</div>
              </div>
            </div>
            <button type='button' onClick={() => setIsDark((prev) => !prev)} title={isDark ? 'Passer au thème clair' : 'Passer au thème sombre'} className='p-1.5 rounded-lg text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
              {isDark ? <Sun className='w-4 h-4' /> : <Moon className='w-4 h-4' />}
            </button>
          </div>
          <button type='button' onClick={handleAdminButtonClick} className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${activeView === 'admin' ? 'bg-[#6b1102] text-white' : 'bg-[#6b1102]/10 hover:bg-[#6b1102]/20 text-[#6b1102] dark:text-[#ff8a7a]'}`}>
            <Shield className='w-3.5 h-3.5' />
            <span>{activeView === 'admin' ? 'Retour au Chat' : 'Admin'}</span>
          </button>
          <button type='button' onClick={() => void handleLogout()} className='w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-300 transition-colors cursor-pointer'>
            <LogOut className='w-3.5 h-3.5' />
            <span>Se déconnecter</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className='flex-1 flex flex-col min-w-0 h-full'>
        {activeView === 'admin' ? (
          <AdminDashboard
            onBackToChat={() => {
              setActiveView('chat');
              void refreshClientSubscriptions();
            }}
          />
        ) : (
          <>
            {/* Top Header */}
            <header className='h-12 shrink-0 px-4 flex items-center justify-between bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800'>
              <div className='flex items-center gap-2.5'>
                {!sidebarOpen && (
                  <button type='button' onClick={() => setSidebarOpen(true)} title='Ouvrir le panneau' className='p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer'>
                    <PanelLeftOpen className='w-4 h-4' />
                  </button>
                )}
                <img src='/logo.png' alt='E-audit' className='w-6 h-6 rounded object-contain' />
                <span className='font-bold text-sm text-gray-900 dark:text-white'>E-audit</span>
              </div>
              <div className='flex items-center gap-3'>
                <span className='hidden sm:block text-xs text-gray-400 dark:text-gray-500'>Automatisez vos activités, d&apos;audit, risque et contrôle</span>
                <ScreenSelector showLabel={false} />
                <button type='button' onClick={handleAdminButtonClick} className='inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#6b1102]/10 hover:bg-[#6b1102]/20 text-[#6b1102] dark:text-[#ff8a7a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0' title='Accéder à la Page Admin'>
                  <Shield className='w-3.5 h-3.5' />
                  <span>Admin</span>
                </button>
              </div>
            </header>

            {/* Active Conversation Sub-header */}
            {activeConversation && (
              <div className='h-10 shrink-0 px-4 flex items-center justify-between bg-white/70 dark:bg-gray-900/70 border-b border-gray-200 dark:border-gray-800 text-xs'>
                <div className='flex items-center gap-2 min-w-0'>
                  <span className='font-semibold text-gray-800 dark:text-gray-200 truncate'>{activeConversation.name}</span>
                  <span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#6b1102]/10 text-[#6b1102] dark:bg-[#6b1102]/30 dark:text-[#ff8a7a] font-medium shrink-0'>
                    <GitBranch className='w-3 h-3' />
                    {activeConversation.type === 'n8n-multi-workflow' ? 'multi-workflow' : 'n8n'}
                  </span>
                </div>
                <div className='flex items-center gap-2 text-gray-400 shrink-0'>
                  <button type='button' onClick={scrollToTop} title='Haut de la conversation' className='p-1 rounded hover:bg-gray-200/70 dark:hover:bg-gray-800 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer'>
                    <ArrowUp className='w-3.5 h-3.5' />
                  </button>
                  <button type='button' onClick={scrollToBottom} title='Bas de la conversation' className='p-1 rounded hover:bg-gray-200/70 dark:hover:bg-gray-800 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer'>
                    <ArrowDown className='w-3.5 h-3.5' />
                  </button>
                  <span>{messages.length} message(s)</span>
                </div>
              </div>
            )}

            {/* Messages Scroll Area */}
            <div ref={messagesContainerRef} data-widescreen-scroll='true' className='flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-5 eaudit-scroll'>
              {loadingConv ? (
                <div className='h-full flex items-center justify-center text-sm text-gray-400 gap-2'>
                  <Loader2 className='w-4 h-4 animate-spin text-[#6b1102]' />
                  <span>Chargement de la mission...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className='max-w-2xl mx-auto mt-10 text-center space-y-6'>
                  <div className='inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white dark:bg-gray-900 shadow-md border border-gray-200 dark:border-gray-800'>
                    <img src='/logo.png' alt='E-audit' className='w-11 h-11 object-contain' />
                  </div>
                  <div>
                    <h2 className='text-xl font-bold text-gray-900 dark:text-white'>Prêt pour votre mission E-audit</h2>
                    <p className='mt-2 text-sm text-gray-500 dark:text-gray-400'>
                      Utilisez le bouton <strong className='text-[#6b1102] dark:text-[#ff8a7a]'>Démarrer</strong> ci-dessous pour générer des programmes de travail, cartographies des risques, feuilles de couverture ou cours CIA.
                    </p>
                  </div>
                  <div className='grid grid-cols-1 sm:grid-cols-2 gap-3 text-left'>
                    {[
                      {
                        title: 'Feuille couverture · Caisse (AA200)',
                        cmd: '- [Demo] = Activate\n- [Command] = /feuille couverture\n- [Processus] = Trésorerie\n- [test] = AA200\n- [reference] = Caisse\n- [Nb de lignes] = 10',
                      },
                      {
                        title: 'Cartographie des risques · Trésorerie',
                        cmd: '- [Command] = /Cartographie des risques\n- [Processus] = Sécurité trésorerie\n- [Nb de lignes] = 20',
                      },
                    ].map((preset) => (
                      <button key={preset.title} type='button' onClick={() => handleInsertCommand(preset.cmd)} className='p-3.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:border-[#6b1102]/50 shadow-xs transition-all cursor-pointer group'>
                        <div className='flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-gray-100 group-hover:text-[#6b1102] dark:group-hover:text-[#ff8a7a]'>
                          <Sparkles className='w-3.5 h-3.5 text-[#6b1102] dark:text-[#ff8a7a]' />
                          <span>{preset.title}</span>
                        </div>
                        <p className='mt-1 text-[11px] text-gray-400 line-clamp-2 font-mono'>{preset.cmd}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div data-widescreen-target='container' className='max-w-5xl mx-auto space-y-5'>
                  {messages.map((msg) =>
                    msg.role === 'user' ? (
                      <div key={msg.id} className='flex justify-end'>
                        <div className='max-w-2xl rounded-2xl rounded-tr-sm bg-[#6b1102] text-white px-4 py-3 text-sm whitespace-pre-wrap shadow-sm'>{msg.content}</div>
                      </div>
                    ) : (
                      <div key={msg.id} className='flex items-start gap-3'>
                        <div className='w-8 h-8 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 flex items-center justify-center shrink-0 shadow-xs mt-1'>
                          <img src='/logo.png' alt='E-audit' className='w-6 h-6 object-contain' />
                        </div>
                        <div data-widescreen-target='bubble' className='flex-1 min-w-0'>
                          <div data-widescreen-target='bubble-inner' className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl rounded-tl-sm px-5 py-4 shadow-xs'>
                            <MarkdownMessage messageId={msg.id} content={msg.content} isDark={isDark} onUpdateMessageContent={handleUpdateMessageContent} />
                            <div className='mt-3 pt-2.5 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-400'>
                              <span>
                                {formatTime(msg.createdAt)}
                                {msg.metadata?.format ? ` · ${String(msg.metadata.format)}` : ''}
                              </span>
                              <button type='button' onClick={() => void handleCopyMessage(msg.id, msg.content)} className='inline-flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer'>
                                {copiedMsgId === msg.id ? <Check className='w-3.5 h-3.5 text-emerald-500' /> : <Copy className='w-3.5 h-3.5' />}
                                <span>{copiedMsgId === msg.id ? 'Copié' : 'Copier'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  )}

                  {sending && (
                    <div className='flex items-start gap-3'>
                      <div className='w-8 h-8 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 flex items-center justify-center shrink-0 shadow-xs mt-1'>
                        <img src='/logo.png' alt='E-audit' className='w-6 h-6 object-contain' />
                      </div>
                      <div className='bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl rounded-tl-sm px-5 py-4 shadow-xs flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400'>
                        <Loader2 className='w-4 h-4 animate-spin text-[#6b1102]' />
                        <span>Exécution du workflow n8n en cours...</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <div className='shrink-0 px-4 sm:px-8 pb-4 pt-2 bg-gray-50 dark:bg-gray-950'>
              <div className='max-w-4xl mx-auto space-y-2'>
                {isInputLocked && (
                  <div className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs ${isBlocked ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300' : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'}`}>
                    {isBlocked ? <Lock className='w-4 h-4 shrink-0' /> : <AlertTriangle className='w-4 h-4 shrink-0' />}
                    <span>{clientStatus === 'bloque' ? 'Compte bloqué : le Menu Démarrer et la zone de saisie sont verrouillés. Contactez l’administrateur.' : clientStatus === 'suspendu' ? 'Compte suspendu : la zone de saisie est bloquée. Vous pouvez consulter le menu Démarrer et vos clés API.' : 'Compte en attente de validation : la zone de saisie est bloquée jusqu’à activation par l’administrateur.'}</span>
                  </div>
                )}
                <div className={`bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm p-3 ${isInputLocked ? 'bg-gray-100/80 dark:bg-gray-900/60' : ''}`}>
                  <textarea
                    ref={textareaRef}
                    value={inputText}
                    disabled={isInputLocked || sending}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    rows={2}
                    placeholder={isInputLocked ? 'Zone de saisie verrouillée pour votre statut de compte.' : "Saisissez votre commande d'audit ou sélectionnez via Démarrer... (Entrée pour envoyer)"}
                    className='w-full resize-none bg-transparent text-sm text-gray-800 dark:text-gray-100 placeholder-gray-400 focus:outline-none px-1 py-1 max-h-48 disabled:opacity-60 disabled:cursor-not-allowed'
                  />
                  <div className='mt-2 flex items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-800'>
                    <div className='flex items-center gap-2 flex-wrap'>
                      <DemarrerMenu onInsertCommand={handleInsertCommand} disabled={sending || isBlocked} softwareAccess={user.softwareAccess} userRole={user.role} />
                      <button type='button' onClick={() => setApiKeysModalOpen(true)} className='inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-medium bg-gray-100/80 dark:bg-gray-800/80 text-gray-700 dark:text-gray-300 hover:bg-[#6b1102]/10 dark:hover:bg-[#6b1102]/20 hover:text-[#6b1102] dark:hover:text-[#ff6b5b] transition-colors cursor-pointer whitespace-nowrap shrink-0' title='Gérer mes clés API et consulter mes abonnements'>
                        <KeyRound className='w-4 h-4' />
                        <span>Clés API</span>
                      </button>
                    </div>
                    <button type='button' onClick={() => void handleSendMessage()} disabled={isInputLocked || sending || !inputText.trim()} className='inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#6b1102] hover:bg-[#550d01] disabled:opacity-40 text-white text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0'>
                      <Send className='w-4 h-4' />
                      <span>Envoyer</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <ApiKeyClientModal isOpen={apiKeysModalOpen} onClose={() => setApiKeysModalOpen(false)} user={user} softwares={softwares} onUserUpdated={(updatedUser) => setUser(updatedUser)} />

      <AdminPasswordModal isOpen={adminPasswordModalOpen} onClose={() => setAdminPasswordModalOpen(false)} onVerify={handleVerifyAdminPassword} />
    </div>
  );
};

export default App;
