/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        slate: { 50: 'rgb(var(--c-slate-50) / <alpha-value>)', 100: 'rgb(var(--c-slate-100) / <alpha-value>)', 200: 'rgb(var(--c-slate-200) / <alpha-value>)', 300: 'rgb(var(--c-slate-300) / <alpha-value>)', 400: 'rgb(var(--c-slate-400) / <alpha-value>)', 500: 'rgb(var(--c-slate-500) / <alpha-value>)', 600: 'rgb(var(--c-slate-600) / <alpha-value>)', 700: 'rgb(var(--c-slate-700) / <alpha-value>)', 800: 'rgb(var(--c-slate-800) / <alpha-value>)', 900: 'rgb(var(--c-slate-900) / <alpha-value>)' },
        primary: { 50: 'rgb(var(--c-primary-50) / <alpha-value>)', 100: 'rgb(var(--c-primary-100) / <alpha-value>)', 200: 'rgb(var(--c-primary-200) / <alpha-value>)', 300: 'rgb(var(--c-primary-300) / <alpha-value>)', 400: 'rgb(var(--c-primary-400) / <alpha-value>)', 500: 'rgb(var(--c-primary-500) / <alpha-value>)', 600: 'rgb(var(--c-primary-600) / <alpha-value>)', 700: 'rgb(var(--c-primary-700) / <alpha-value>)', 800: 'rgb(var(--c-primary-800) / <alpha-value>)', 900: 'rgb(var(--c-primary-900) / <alpha-value>)' },
        mom: { 50: 'rgb(var(--c-mom-50) / <alpha-value>)', 100: 'rgb(var(--c-mom-100) / <alpha-value>)', 600: 'rgb(var(--c-mom-600) / <alpha-value>)', 700: 'rgb(var(--c-mom-700) / <alpha-value>)' },
        red: { 50: 'rgb(var(--c-red-50) / <alpha-value>)', 100: 'rgb(var(--c-red-100) / <alpha-value>)', 200: 'rgb(var(--c-red-200) / <alpha-value>)', 500: 'rgb(var(--c-red-500) / <alpha-value>)', 700: 'rgb(var(--c-red-700) / <alpha-value>)', 800: 'rgb(var(--c-red-800) / <alpha-value>)', 900: 'rgb(var(--c-red-900) / <alpha-value>)' },
        amber: { 50: 'rgb(var(--c-amber-50) / <alpha-value>)', 100: 'rgb(var(--c-amber-100) / <alpha-value>)', 800: 'rgb(var(--c-amber-800) / <alpha-value>)', 900: 'rgb(var(--c-amber-900) / <alpha-value>)' },
        surface: { 'DEFAULT': 'rgb(var(--c-surface-DEFAULT) / <alpha-value>)' },
        elevated: 'rgb(var(--c-elevated) / <alpha-value>)',
        milk: 'rgb(var(--c-milk) / <alpha-value>)',
        solid: 'rgb(var(--c-solid) / <alpha-value>)',
        formula: 'rgb(var(--c-formula) / <alpha-value>)',
        momc: 'rgb(var(--c-momc) / <alpha-value>)',
        rx: 'rgb(var(--c-rx) / <alpha-value>)',
        ok: 'rgb(var(--c-ok) / <alpha-value>)',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
