import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { AppStateProvider } from './state';
import './index.css';

const isStatic = import.meta.env.VITE_STATIC === '1';
const Router = isStatic ? HashRouter : BrowserRouter;
if (isStatic) await import('./local/staticApi');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <AppStateProvider>
        <App />
      </AppStateProvider>
    </Router>
  </React.StrictMode>,
);
