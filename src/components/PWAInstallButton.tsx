import React, { useState } from 'react';
import { Download, MonitorDown, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return !isOnline ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-md whitespace-nowrap shrink-0">
        <WifiOff className="w-3 h-3" />
        Offline Ready
      </span>
    ) : null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install PaleoStrat onto your computer or tablet for instant offline use"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded-md hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <MonitorDown className="w-3.5 h-3.5" />
        Install Offline App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title="How to run PaleoStrat offline as a standalone desktop or mobile app"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
        Offline App
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Use PaleoStrat Offline (Plug &amp; Play)
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  All calculations run 100% locally in your browser—no internet connection or server required after caching.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded cursor-pointer"
                aria-label="Close offline guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {isIOS ? (
                <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    iPhone / iPad (Safari)
                  </div>
                  1. Tap <strong>Share</strong> in Safari&apos;s toolbar.<br />
                  2. Tap <strong>Add to Home Screen</strong> to install PaleoStrat as an offline app.
                </div>
              ) : (
                <>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                      Desktop (Chrome / Edge / Brave)
                    </div>
                    Open the published app link in a normal browser tab (not inside a frame) and click the{' '}
                    <strong>Install</strong> icon in the right side of the address bar, or{' '}
                    <strong>Menu → Save and share → Install PaleoStrat</strong>.
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                      Air-Gapped Lab / USB Drive
                    </div>
                    From the GitHub repository, run{' '}
                    <code className="font-mono px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                      npm install &amp;&amp; npm run build &amp;&amp; npm run preview
                    </code>{' '}
                    to launch locally with zero internet access.
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-md bg-slate-900 dark:bg-sky-600 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
