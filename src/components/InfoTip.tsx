import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';

interface InfoTipProps {
  text: string;
  title?: string;
  className?: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({ text, title, className = '' }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeBelow: boolean }>({
    top: 0,
    left: 0,
    placeBelow: false,
  });
  const btnRef = useRef<HTMLButtonElement>(null);

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipW = 260;
    const margin = 10;
    const placeBelow = rect.top < 110;
    const left = Math.max(
      margin,
      Math.min(window.innerWidth - tooltipW - margin, rect.left + rect.width / 2 - tooltipW / 2)
    );
    const top = placeBelow ? rect.bottom + 6 : rect.top - 6;
    setCoords({ top, left, placeBelow });
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const handleScrollOrResize = () => setOpen(false);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  return (
    <span className={`inline-flex items-center align-middle ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onMouseEnter={() => {
          updatePos();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePos();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          updatePos();
          setOpen((prev) => !prev);
        }}
        aria-label={title ? `${title}: ${text}` : text}
        className="inline-flex items-center justify-center p-0.5 text-slate-400 hover:text-sky-600 dark:text-slate-500 dark:hover:text-sky-400 rounded-full focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 cursor-help"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 260,
              transform: coords.placeBelow ? 'translateY(0)' : 'translateY(-100%)',
              zIndex: 9999,
            }}
            className="pointer-events-none px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 text-white dark:text-slate-100 text-[11px] leading-relaxed shadow-lg font-sans font-normal not-italic text-left"
          >
            {title && <div className="font-semibold text-sky-300 mb-0.5">{title}</div>}
            <div>{text}</div>
          </div>,
          document.body
        )}
    </span>
  );
};
