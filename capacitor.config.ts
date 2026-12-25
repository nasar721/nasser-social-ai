import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nasar721.nassersocialai',
  appName: 'NASSER SOCIAL AI',
  webDir: 'dist',
  // Keep the existing hosted origin so Supabase sessions and OAuth redirects
  // continue to use the already configured production web origin.
  // This first Android wrapper therefore requires an internet connection.
  server: {
    url: 'https://nasser-social-ai.vercel.app',
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
