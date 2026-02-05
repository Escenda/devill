/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{html,js,svelte,ts}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'system-ui', 'sans-serif']
      },
      colors: {
        ink: 'hsl(var(--ink))',
        muted: 'hsl(var(--muted))',
        bg: 'hsl(var(--bg))',
        panel: 'hsl(var(--panel))',
        border: 'hsl(var(--border))',
        ring: 'hsl(var(--ring))',
        accent: 'hsl(var(--accent))',
        'accent-2': 'hsl(var(--accent-2))',
        highlight: 'hsl(var(--highlight))'
      },
      boxShadow: {
        glow: '0 18px 50px -24px hsl(var(--accent) / 0.45)',
        soft: '0 12px 40px -24px hsl(210 20% 20% / 0.35)'
      },
      borderRadius: {
        xl: '1.25rem',
        '2xl': '1.75rem'
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' }
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' }
        }
      },
      animation: {
        'fade-up': 'fade-up 0.6s ease-out both',
        float: 'float 8s ease-in-out infinite'
      }
    }
  },
  plugins: []
};
