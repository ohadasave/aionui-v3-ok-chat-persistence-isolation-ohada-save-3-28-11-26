import React, { useState, useEffect } from 'react';
import { Monitor } from 'lucide-react';
import { getCurrentScreenMode, setScreenMode, type ScreenMode } from '../utils/screenManager';

interface ScreenSelectorProps {
  className?: string;
  showLabel?: boolean;
}

const screenModes: { mode: ScreenMode; name: string; description: string }[] = [
  {
    mode: 'wide',
    name: 'Wide screen',
    description: 'Élargit les tables modélisées',
  },
  {
    mode: 'middle',
    name: 'Middle screen',
    description: 'Largeur intermédiaire (-10%)',
  },
  {
    mode: 'normal',
    name: 'Normal screen',
    description: 'Largeur standard des tables',
  },
];

const ScreenSelector: React.FC<ScreenSelectorProps> = ({ className = '', showLabel = false }) => {
  const [currentMode, setCurrentMode] = useState<ScreenMode>(getCurrentScreenMode());
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleScreenModeChange = (event: Event) => {
      const customEvent = event as CustomEvent<{ mode: ScreenMode }>;
      if (customEvent.detail?.mode) {
        setCurrentMode(customEvent.detail.mode);
      }
    };

    window.addEventListener('clara-screen-mode-changed', handleScreenModeChange);
    return () => {
      window.removeEventListener('clara-screen-mode-changed', handleScreenModeChange);
    };
  }, []);

  const handleModeChange = (mode: ScreenMode) => {
    setScreenMode(mode);
    setCurrentMode(mode);
    setIsOpen(false);
  };

  const currentInfo = screenModes.find((s) => s.mode === currentMode) || screenModes[2];

  return (
    <div className={`relative ${className}`}>
      <button type='button' onClick={() => setIsOpen((prev) => !prev)} className='flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-gray-200 dark:border-gray-700 cursor-pointer' title="Mode d'affichage écran">
        <Monitor className={`w-4 h-4 ${currentMode === 'wide' ? 'text-blue-600 dark:text-blue-400' : currentMode === 'middle' ? 'text-orange-500' : 'text-gray-600 dark:text-gray-300'}`} />
        {showLabel && <span className='text-xs font-medium text-gray-700 dark:text-gray-200'>{currentInfo.name}</span>}
      </button>

      {isOpen && (
        <>
          <div className='fixed inset-0 z-40' onClick={() => setIsOpen(false)} />
          <div className='absolute top-full mt-2 right-0 z-50 w-64 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden'>
            <div className='px-4 py-2.5 border-b border-gray-200 dark:border-gray-700'>
              <h3 className='text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wide'>Mode d&apos;affichage</h3>
            </div>
            <div className='py-1'>
              {screenModes.map((item) => {
                const isActive = item.mode === currentMode;
                return (
                  <button key={item.mode} type='button' onClick={() => handleModeChange(item.mode)} className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/70 transition-colors cursor-pointer ${isActive ? 'bg-gray-100 dark:bg-gray-700/60' : ''}`}>
                    <Monitor className={`w-5 h-5 shrink-0 ${item.mode === 'wide' ? 'text-blue-500' : item.mode === 'middle' ? 'text-orange-500' : 'text-gray-500 dark:text-gray-400'}`} />
                    <div className='flex-1 min-w-0'>
                      <div className='text-sm font-medium text-gray-900 dark:text-white'>{item.name}</div>
                      <div className='text-xs text-gray-500 dark:text-gray-400'>{item.description}</div>
                    </div>
                    {isActive && <div className='w-2 h-2 rounded-full bg-green-500 shrink-0' />}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ScreenSelector;
