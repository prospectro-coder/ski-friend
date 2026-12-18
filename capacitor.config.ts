import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.skifriend.app',
  appName: 'Ski Friend',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#071321',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile'
  }
};

export default config;
