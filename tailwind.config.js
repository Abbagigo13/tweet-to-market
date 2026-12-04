/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#0a0a0b', 2: '#101012', 3: '#161619', 4: '#1d1d21' },
        line: { DEFAULT: '#25252a', strong: '#34343b' },
        signal: { DEFAULT: '#ff5a1f', soft: '#ff7a47', deep: '#c93f0e' },
        bone: { DEFAULT: '#ecebe6', dim: '#a3a29b', mute: '#6f6e69' },
        cool: { DEFAULT: '#b9c2cf', deep: '#7d8797' },
        ok: '#4ade80',
        bad: '#f87171',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'sans-serif'],
        sans: ['"DM Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Menlo', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(255,90,31,0.5), 0 0 32px -6px rgba(255,90,31,0.45)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        pulseDot: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
      },
      animation: {
        shimmer: 'shimmer 1.4s infinite',
        pulseDot: 'pulseDot 1.8s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
