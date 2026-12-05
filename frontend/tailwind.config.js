/** @type {import('tailwindcss').Config} */
export default {
  // `app/` holds the App Router routes; `src/` holds the shared components
  // they render. Both must be scanned or route-level utilities get purged.
  content: ['./app/**/*.{js,ts,jsx,tsx}', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--surface-canvas) / <alpha-value>)',
        base: 'rgb(var(--surface-base) / <alpha-value>)',
        raised: 'rgb(var(--surface-raised) / <alpha-value>)',
        overlay: 'rgb(var(--surface-overlay) / <alpha-value>)',
        inset: 'rgb(var(--surface-inset) / <alpha-value>)',
        glass: 'rgb(var(--surface-glass) / <alpha-value>)',
        hairline: 'rgb(var(--border-subtle) / var(--border-subtle-alpha))',
        ink: {
          DEFAULT: 'rgb(var(--text-primary) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
          muted: 'rgb(var(--text-muted) / <alpha-value>)',
          faint: 'rgb(var(--text-faint) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          bright: 'rgb(var(--accent-bright) / <alpha-value>)',
          deep: 'rgb(var(--accent-deep) / <alpha-value>)',
          contrast: 'rgb(var(--accent-contrast) / <alpha-value>)',
        },
        signal: 'rgb(var(--accent-2) / <alpha-value>)',
        success: 'rgb(var(--success) / <alpha-value>)',
        warning: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
        info: 'rgb(var(--info) / <alpha-value>)',
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
      },
      boxShadow: {
        raised: 'var(--shadow-raised)',
        e1: 'var(--shadow-e1)',
        e2: 'var(--shadow-e2)',
        e3: 'var(--shadow-e3)',
        e4: 'var(--shadow-e4)',
        glow: 'var(--shadow-glow-accent)',
      },
      letterSpacing: {
        display: 'var(--tracking-display)',
        eyebrow: '0.14em',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['var(--font-mono)', 'Menlo', 'monospace'],
      },
      transitionTimingFunction: {
        standard: 'var(--ease-standard)',
        enter: 'var(--ease-enter)',
        exit: 'var(--ease-exit)',
      },
      transitionDuration: {
        instant: 'var(--motion-instant)',
        fast: 'var(--motion-fast)',
        dropdown: 'var(--motion-dropdown)',
        page: 'var(--motion-page)',
        modal: 'var(--motion-modal)',
        sidebar: 'var(--motion-sidebar)',
        panel: 'var(--motion-panel)',
        reveal: 'var(--motion-reveal)',
      },
      zIndex: {
        'layer-foundation': 'var(--layer-foundation)',
        'layer-surface': 'var(--layer-surface)',
        'layer-shell': 'var(--layer-shell)',
        'layer-floating': 'var(--layer-floating)',
        'layer-scrim': 'var(--layer-scrim)',
        'layer-modal': 'var(--layer-modal)',
        'layer-toast': 'var(--layer-toast)',
      },
    },
  },
  plugins: [],
};
