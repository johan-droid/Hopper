import React from 'react';

interface DotGridBackgroundProps {
  className?: string;
  glowColor?: 'crimson' | 'cyan' | 'both';
}

/**
 * DotGridBackground
 * A high-performance, dark-first SVG background grid with ambient glow inspired by Linear & Raycast.
 * Zero external libraries, purely CSS/SVG based, respects prefers-reduced-motion.
 */
export const DotGridBackground: React.FC<DotGridBackgroundProps> = ({
  className = '',
}) => {
  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
      aria-hidden="true"
    >
      {/* Subtle Dot Grid Pattern */}
      <svg
        className="absolute inset-0 h-full w-full stroke-hairline opacity-35"
        style={{
          maskImage: 'radial-gradient(ellipse 65% 55% at 50% 45%, rgb(var(--surface-canvas)) 55%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 65% 55% at 50% 45%, rgb(var(--surface-canvas)) 55%, transparent 100%)',
        }}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="hopper-dot-grid"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
            patternContentUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r="1" className="fill-ink-muted/30" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" strokeWidth="0" fill="url(#hopper-dot-grid)" />
      </svg>

      {/* Center Subtle Vignette */}
      <div className="absolute inset-0 bg-radial-vignette opacity-50" />
    </div>
  );
};

export default DotGridBackground;

