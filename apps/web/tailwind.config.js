/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        paper: token('paper'),
        ink: token('ink'),
        card: token('card'),
        line: token('line'),
        mist: token('mist'),
        pine: token('pine'),
        clay: token('clay'),
        gold: token('gold'),
        // Filled buttons and selected states. Text on it is always white.
        brand: token('brand'),
        'brand-dark': token('brand-dark'),
        // Accent used as text or icon colour on paper/card.
        accent: token('accent'),
        sunk: token('sunk'),
      },
      fontFamily: {
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: '8px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(22, 22, 22, 0.06), 0 8px 24px rgba(22, 22, 22, 0.04)',
        lift: '0 2px 4px rgba(22, 22, 22, 0.06), 0 18px 40px rgba(22, 22, 22, 0.08)',
      },
    },
  },
  plugins: [],
};
