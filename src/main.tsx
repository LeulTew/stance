import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';
import { captureInstallPrompt } from './lib/install';
import { bootRuntime } from './lib/runtime';
import { initTelegramBridge } from './lib/telegram';

const runtime = bootRuntime();
if (runtime.isTma) {
  void initTelegramBridge();
}

captureInstallPrompt();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Restricted webviews can block service workers cleanly.
    });
  });
}
