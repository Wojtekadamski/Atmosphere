import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Native Android uses a restricted online WebView; PWA caching is for browsers.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !navigator.userAgent.includes('AtmosphereAndroid')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(error =>
      console.warn('PWA shell registration unavailable', error));
  });
}
