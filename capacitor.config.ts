import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.skifriend.app',
  appName: 'Ski Friend',
  webDir: 'dist',
  server: {
    url: 'https://skifriend.5-101-113-61.sslip.io',
    cleartext: false,
    allowNavigation: ['skifriend.5-101-113-61.sslip.io']
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#071321',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile'
  }
};

export default config;
