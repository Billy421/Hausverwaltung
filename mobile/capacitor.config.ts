import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.hausverwaltung.mobil',
  appName: 'HV Mobil',
  webDir: 'dist',
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: '',
      resetWhenUpdate: true,
      httpsOnly: false,
    },
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
