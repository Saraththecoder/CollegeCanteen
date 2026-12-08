import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aits.canteen',
  appName: 'AITS Canteen',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
