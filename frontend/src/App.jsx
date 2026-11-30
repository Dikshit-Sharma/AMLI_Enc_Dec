import React, { useState } from 'react';
import { Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import { logAnalyticsEvent } from './firebase';
import './App.css';
import SmartTextArea from './SmartTextArea';
import HomePage from './HomePage';
import ArtifactsPage from './ArtifactsPage';
import CipherTool from './CipherTool';
import LibraryPage from './LibraryPage';
import CredentialsPage from './CredentialsPage';
import BSAPage from './BSAPage';
import ApiDetailsPage from './ApiDetailsPage';
import ApiGeneratorPage from './ApiGeneratorPage';
import ClipboardPage from './ClipboardPage';
import ExportPage from './ExportPage';
import HotkeyHelp from './HotkeyHelp';
import useHotkeys from './hooks/useHotkeys';
import OnboardingBot from './OnboardingBot';
import QuickAnswerBot from './QuickAnswerBot';
import CommandPalette from './CommandPalette';
import TerminalCLI from './cli/TerminalCLI';

function FloatingExportButton() {
  const navigate = useNavigate();
  const location = useLocation();

  // Hide on the export page and cipher page
  if (location.pathname === '/export' || location.pathname === '/cipher') return null;

  return (
    <button
      className="floating-export-btn"
      onClick={() => {
        logAnalyticsEvent('obsidian_export_click', { source: 'floating_button', from_page: location.pathname });
        navigate('/export');
      }}
      title="Export to Obsidian"
    >
      &#x1f4d6;
    </button>
  );
}

function App() {
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'light');
  const [showHotkeys, setShowHotkeys] = useState(false);
  const [showCmdPalette, setShowCmdPalette] = useState(false);
  const [showCLI, setShowCLI] = useState(false);

  const location = useLocation();

  useHotkeys({
    onToggleHelp: () => setShowHotkeys((p) => !p),
    onEscape: () => setShowHotkeys(false),
  });

  React.useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowCmdPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Ctrl+Shift+D toggles the CLI terminal
  React.useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        setShowCLI((p) => !p);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  React.useEffect(() => {
    const isCipherPage = location.pathname === '/cipher';
    if (isCipherPage) {
      document.body.classList.add('layout-fixed');
    } else {
      document.body.classList.remove('layout-fixed');
    }
    return () => document.body.classList.remove('layout-fixed');
  }, [location.pathname]);

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  React.useEffect(() => {
    logAnalyticsEvent('page_view', { page_path: location.pathname, page_title: document.title });
    Sentry.getCurrentScope().setTag('page', location.pathname);
  }, [location.pathname]);

  React.useEffect(() => {
    const start = Date.now();
    const handleUnload = () => {
      const duration = Math.round((Date.now() - start) / 1000);
      logAnalyticsEvent('session_duration', { duration_seconds: duration, pathname: location.pathname });
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => { window.removeEventListener('beforeunload', handleUnload); handleUnload(); };
  }, []);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
    logAnalyticsEvent('theme_toggle', { theme: theme === 'light' ? 'dark' : 'light' });
  };

  return (
    <>
      <OnboardingBot />
      <QuickAnswerBot />
      <Routes>
      <Route path="/" element={<HomePage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/artifacts" element={<ArtifactsPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/library" element={<LibraryPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/credentials" element={<CredentialsPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/bsa" element={<BSAPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/api-details" element={<ApiDetailsPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/api-details/:apiId" element={<ApiDetailsPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/api-generator" element={<ApiGeneratorPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/clipboard" element={<ClipboardPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/clipboard/:id" element={<ClipboardPage theme={theme} toggleTheme={toggleTheme} />} />
      <Route path="/export" element={<ExportPage theme={theme} toggleTheme={toggleTheme} />} />

      <Route path="/cipher" element={<CipherTool theme={theme} toggleTheme={toggleTheme} />} />
    </Routes>

    <FloatingExportButton />
    <CommandPalette open={showCmdPalette} onClose={() => setShowCmdPalette(false)} />
    {showHotkeys && <HotkeyHelp onClose={() => setShowHotkeys(false)} />}
    {showCLI && (
      <CLIHost
        theme={theme}
        toggleTheme={toggleTheme}
        onClose={() => setShowCLI(false)}
      />
    )}
    </>
  );
}

/** Provides useNavigate to the CLI */
function CLIHost({ theme, toggleTheme, onClose }) {
  const navigate = useNavigate();
  return (
    <TerminalCLI
      theme={theme}
      toggleTheme={toggleTheme}
      onClose={onClose}
      isOpen
      navigate={navigate}
    />
  );
}

export default App;
