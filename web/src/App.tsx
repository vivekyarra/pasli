import { useCallback, useEffect, useMemo, useState } from 'react';
import { ParentApp } from './ParentApp';
import { AboutScreen } from './screens/About';
import { AshaLoginScreen } from './screens/AshaLogin';
import { AshaAlertScreen, AshaDashboardScreen } from './screens/Asha';
import { ValidateScreen } from './screens/Validate';
import { Snow } from './components/Winter';
import { loadAshaAuth, saveAshaAuth, type AshaAuth } from './state';

type Route =
  | { name: 'home' }
  | { name: 'link'; code: string }
  | { name: 'about' }
  | { name: 'validate' }
  | { name: 'ashaLogin' }
  | { name: 'asha' }
  | { name: 'ashaAlert'; id: string };

function parseHash(hash: string): Route {
  const raw = (hash || '').replace(/^#/, '') || '/';
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const path = (pathPart.replace(/\/+$/, '') || '/').replace(/^\/care(?=\/|$)/, '/asha');
  const params = new URLSearchParams(queryPart);

  if (path === '/link') {
    return { name: 'link', code: (params.get('code') || '').trim().toUpperCase().slice(0, 6) };
  }
  if (path === '/about') return { name: 'about' };
  if (path === '/validate') return { name: 'validate' };
  if (path === '/asha/login') return { name: 'ashaLogin' };
  if (path === '/asha') return { name: 'asha' };
  const m = path.match(/^\/asha\/alert\/([^/]+)$/);
  if (m) {
    try {
      return { name: 'ashaAlert', id: decodeURIComponent(m[1]) };
    } catch {
      return { name: 'ashaAlert', id: m[1] };
    }
  }
  return { name: 'home' };
}

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  const [auth, setAuth] = useState<AshaAuth | null>(() => loadAshaAuth());

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const route = useMemo(() => parseHash(hash), [hash]);
  const go = useCallback((h: string) => {
    if (window.location.hash === h) setHash(h);
    else window.location.hash = h;
  }, []);

  const signedOut = useCallback(() => {
    saveAshaAuth(null);
    setAuth(null);
    go('#/care/login');
  }, [go]);

  const needsAuth = route.name === 'asha' || route.name === 'ashaAlert';
  useEffect(() => {
    if (needsAuth && !auth) go('#/care/login');
  }, [needsAuth, auth, go]);

  let content;
  switch (route.name) {
    case 'link':
      content = (
        <ParentApp
          key={`link-${route.code}`}
          initialScreen="link"
          initialCode={route.code}
          onExitToHome={() => go('#/')}
        />
      );
      break;
    case 'about':
      content = <AboutScreen onBack={() => go('#/')} />;
      break;
    case 'validate':
      content = <ValidateScreen onBack={() => go('#/')} />;
      break;
    case 'ashaLogin':
      content = (
        <AshaLoginScreen
          onBack={() => go('#/')}
          onLoggedIn={() => {
            setAuth(loadAshaAuth());
            go('#/care');
          }}
        />
      );
      break;
    case 'asha':
      content =
        auth && route.name === 'asha' ? (
          <AshaDashboardScreen
            token={auth.token}
            onSignedOut={signedOut}
            onOpenAlert={(id) => go(`#/care/alert/${encodeURIComponent(id)}`)}
          />
        ) : (
          <div className="screen">
            <div className="state-card">
              <span className="spinner" />
            </div>
          </div>
        );
      break;
    case 'ashaAlert':
      content =
        auth && route.name === 'ashaAlert' ? (
          <AshaAlertScreen
            token={auth.token}
            alertId={route.id}
            onBack={() => go('#/care')}
            onSignedOut={signedOut}
          />
        ) : (
          <div className="screen">
            <div className="state-card">
              <span className="spinner" />
            </div>
          </div>
        );
      break;
    case 'home':
    default:
      content = <ParentApp key="home" />;
      break;
  }

  return (
    <div className="app">
      <Snow />
      {content}
    </div>
  );
}
