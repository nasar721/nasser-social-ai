import React from 'react'; import ReactDOM from 'react-dom/client'; import App from './App'; import './style.css';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.warn('NASSER AI offline shell registration failed:', error);
    });
  });
}
