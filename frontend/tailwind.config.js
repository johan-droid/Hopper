/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--surface-canvas) / <alpha-value>)',
        raised: 'rgb(var(--surface-raised) / <alpha-value>)',
        overlay: 'rgb(var(--surface-overlay) / <alpha-value>)',
        inset: 'rgb(var(--surface-inset) / <alpha-value>)',
        hairline: 'rgb(var(--border-subtle) / var(--border-subtle-alpha))',
        ink: {
          DEFAULT: 'rgb(var(--text-primary) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
          muted: 'rgb(var(--text-muted) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          contrast: 'rgb(var(--accent-contrast) / <alpha-value>)',
        },
        success: 'rgb(var(--success) / <alpha-value>)',
        warning: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
        info: 'rgb(var(--info) / <alpha-value>)',
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
      },
      boxShadow: {
        raised: 'var(--shadow-raised)',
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
