import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { AuthProvider } from './auth/AuthContext.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { applyStoredTheme } from './lib/theme.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

applyStoredTheme();

// Demander au navigateur de ne pas évincer la base locale en cas de manque d'espace de stockage.
void navigator.storage?.persist?.().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
