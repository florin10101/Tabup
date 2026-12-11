import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppThemeProvider } from './components/app-theme-provider';
import { ToasterProvider } from './components/toaster-provider';
import { PreventZoom } from './components/prevent-zoom';
import { NativeKeyboardHandler } from './components/native-keyboard-handler';
import './app/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppThemeProvider>
        <PreventZoom />
        <NativeKeyboardHandler />
        <App />
        <ToasterProvider />
      </AppThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);
