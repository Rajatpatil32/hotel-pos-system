import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react()],

    server: {
      port: 3000,
      host: true,
      allowedHosts: 'all',          // replaces DANGEROUSLY_DISABLE_HOST_CHECK
      proxy: {
        '/api': {
          target: env.VITE_API_URL || 'http://localhost:4000',
          changeOrigin: true,
          secure: false,
        },
      },
    },

    build: {
      outDir: 'build',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom'],
          },
        },
      },
    },

    publicDir: 'public',

    // Support both VITE_ prefix (new) and REACT_APP_ (backwards compat)
    envPrefix: ['VITE_', 'REACT_APP_'],
  };
});