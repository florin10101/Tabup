import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppThemeProvider } from './components/app-theme-provider';
import { ToasterProvider } from './components/toaster-provider';
import { PreventZoom } from './components/prevent-zoom';
import { NativeKeyboardHandler } from './components/native-keyboard-handler';
import { KeyboardInsetSync } from './components/keyboard-inset-sync';
import { NativeChromeProvider } from './components/native/native-chrome-provider';
import './app/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <NativeChromeProvider>
        <AppThemeProvider>
          <PreventZoom />
          <NativeKeyboardHandler />
          <KeyboardInsetSync />
          <App />
          <ToasterProvider />
        </AppThemeProvider>
      </NativeChromeProvider>
    </BrowserRouter>
  </React.StrictMode>
);
