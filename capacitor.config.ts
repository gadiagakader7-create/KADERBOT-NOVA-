import type { CapacitorConfig } from '@capacitor/cli';

const RENDER_BASE_URL =
  process.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ||
  'https://kaderbot-nova.onrender.com';

const config: CapacitorConfig = {
  appId: 'com.kaderbot.nova',
  appName: 'XHYBRIS Nova',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
    CapacitorUpdater: {
      // Mises à jour gérées manuellement par src/services/otaService.ts :
      // téléchargement silencieux en arrière-plan + activation au redémarrage (jamais en pleine discussion).
      autoUpdate: false,
      updateUrl: `${RENDER_BASE_URL}/api/mobile/update`,
      statsUrl: '',
      appReadyTimeout: 10000,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
    },
  },
};

export default config;
