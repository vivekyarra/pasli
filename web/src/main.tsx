import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { I18nProvider } from './i18n';
import './styles.css';

// Offline-first: the service worker precaches the app shell, audio clips and icons.
registerSW({ immediate: true });

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );
}
