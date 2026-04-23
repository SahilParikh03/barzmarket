/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#080F1E',
          900: '#0B1426',
          800: '#111D35',
          700: '#162240',
          600: '#1E2D4A',
          500: '#2A3F5F',
          400: '#3D5478',
        },
        brand: {
          blue: '#3B82F6',
          'blue-light': '#60A5FA',
          'blue-dark': '#2563EB',
        },
        muted: '#8899B4',
        divider: '#1E2D4A',
      },
      fontFamily: {
        sans: ['var(--font-jakarta)', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'JetBrains Mono', 'Space Mono', 'monospace'],
      },
    },
  },
  plugins: [],
}
