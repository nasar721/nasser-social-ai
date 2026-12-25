import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './style.css';

// Register early so Chrome can discover and activate the PWA worker as soon
// as possible. This runs only in production builds (including Vercel Preview).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch((error) => {
      console.warn('PWA service worker registration failed:', error);
    });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
