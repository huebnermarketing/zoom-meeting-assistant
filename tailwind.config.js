/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Surface scale — bound to OKLCH custom properties in globals.css
        surface: {
          base: 'var(--surface-base)',
          raised: 'var(--surface-raised)',
          overlay: 'var(--surface-overlay)',
          // Legacy aliases — kept until callers migrate
          primary: 'var(--surface-base)',
          secondary: 'var(--surface-raised)',
        },
        // Border roles
        'border-subtle': 'var(--border-subtle)',
        'border-default': 'var(--border-default)',
        'border-strong': 'var(--border-strong)',
        // State colors — always paired with a non-color signal
        state: {
          go: 'var(--state-go)',
          stop: 'var(--state-stop)',
          warn: 'var(--state-warn)',
        },
        accent: {
          active: 'var(--accent-active)',
        },
      },
      transitionDuration: {
        instant: 'var(--duration-instant)',
        fast: 'var(--duration-fast)',
        base: 'var(--duration-base)',
        slow: 'var(--duration-slow)',
      },
      transitionTimingFunction: {
        'out-expo': 'var(--ease-out-expo)',
        'out-soft': 'var(--ease-out)',
      },
    },
  },
  plugins: [],
};
