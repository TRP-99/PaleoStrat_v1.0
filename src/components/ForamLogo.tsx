import React from 'react';

interface ForamLogoProps {
  className?: string;
}

/**
 * Hand-drawn Trochammina inflata doodle logo:
 * agglutinated trochospiral foraminifera with ~6 strongly inflated,
 * deeply lobulate outer chambers and a compact inner initial whorl.
 */
export const ForamLogo: React.FC<ForamLogoProps> = ({ className = 'w-8 h-8' }) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Final outer whorl of 6 strongly inflated, bulbous chambers (oldest -> youngest) */}
      <circle
        cx="22.7"
        cy="23.2"
        r="4.3"
        className="fill-amber-100 dark:fill-amber-950/90 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.4"
      />
      <circle
        cx="16.1"
        cy="26.9"
        r="4.7"
        className="fill-orange-100/90 dark:fill-stone-800 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.4"
      />
      <circle
        cx="9.3"
        cy="22.6"
        r="5.1"
        className="fill-amber-100 dark:fill-amber-950/90 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.45"
      />
      <circle
        cx="9.7"
        cy="14.1"
        r="5.5"
        className="fill-orange-100/90 dark:fill-stone-800 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.45"
      />
      <circle
        cx="18.1"
        cy="10.2"
        r="5.9"
        className="fill-amber-100 dark:fill-amber-950/90 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.5"
      />
      <circle
        cx="25.5"
        cy="16.3"
        r="6.3"
        className="fill-amber-50 dark:fill-stone-800 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.55"
      />

      {/* Deeply indented inner spiral whorl & central proloculus */}
      <circle
        cx="16.8"
        cy="19.1"
        r="3.7"
        className="fill-amber-200/80 dark:fill-amber-900/70 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.15"
      />
      <circle
        cx="18.2"
        cy="20.1"
        r="1.9"
        className="fill-orange-100 dark:fill-stone-800 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.1"
      />
      <circle
        cx="15.3"
        cy="20.2"
        r="1.7"
        className="fill-amber-100 dark:fill-amber-950 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.1"
      />
      <circle
        cx="15.3"
        cy="17.5"
        r="1.8"
        className="fill-orange-100 dark:fill-stone-800 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.1"
      />
      <circle
        cx="18.1"
        cy="17.2"
        r="2.0"
        className="fill-amber-100 dark:fill-amber-950 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="1.1"
      />
      <circle
        cx="16.8"
        cy="18.9"
        r="1.15"
        className="fill-amber-700 dark:fill-amber-400 stroke-stone-800 dark:stroke-amber-100"
        strokeWidth="0.9"
      />

      {/* Subtle umbilical / basal apertural lip on final chamber */}
      <path
        d="M20.2 21.1 C21.2 21.9, 22.9 22.1, 24.1 21.4"
        className="stroke-amber-800 dark:stroke-amber-300"
        strokeWidth="1.35"
        strokeLinecap="round"
      />

      {/* Fine agglutinated silt/quartz test grain speckles */}
      <circle cx="26.8" cy="14.2" r="0.65" className="fill-amber-800/75 dark:fill-amber-300/80" />
      <circle cx="28.3" cy="17.2" r="0.5" className="fill-stone-600 dark:fill-amber-200/70" />
      <circle cx="24.4" cy="12.6" r="0.45" className="fill-amber-800/70 dark:fill-amber-300/75" />
      <circle cx="17.4" cy="7.6" r="0.6" className="fill-amber-800/75 dark:fill-amber-300/80" />
      <circle cx="19.9" cy="8.9" r="0.45" className="fill-stone-600 dark:fill-amber-200/70" />
      <circle cx="7.4" cy="13.2" r="0.6" className="fill-amber-800/75 dark:fill-amber-300/80" />
      <circle cx="9.2" cy="11.1" r="0.45" className="fill-stone-600 dark:fill-amber-200/70" />
      <circle cx="6.8" cy="23.2" r="0.55" className="fill-amber-800/75 dark:fill-amber-300/80" />
      <circle cx="15.8" cy="29.0" r="0.55" className="fill-amber-800/75 dark:fill-amber-300/80" />
      <circle cx="23.9" cy="25.0" r="0.5" className="fill-stone-600 dark:fill-amber-200/70" />
    </svg>
  );
};
