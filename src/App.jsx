import React, { useEffect, useState } from 'react';
import { useStore } from './store.jsx';
import Dashboard from './components/Dashboard.jsx';
import ActivityList from './components/ActivityList.jsx';
import ActivityDetail from './components/ActivityDetail.jsx';
import ShoesPage from './components/ShoesPage.jsx';
import ImportPage from './components/ImportPage.jsx';
import SettingsPage from './components/SettingsPage.jsx';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#/, '');
}

const NAV = [
  ['/', 'Dashboard'],
  ['/activities', 'Activities'],
  ['/shoes', 'Shoes'],
  ['/import', 'Import'],
  ['/settings', 'Settings'],
];

export default function App() {
  const { ready } = useStore();
  const route = useHashRoute().split('?')[0];

  let page = null;
  if (!ready) {
    page = <div className="empty">loading…</div>;
  } else if (route.startsWith('/activity/')) {
    page = <ActivityDetail id={route.slice('/activity/'.length)} />;
  } else if (route === '/activities') {
    page = <ActivityList />;
  } else if (route === '/shoes') {
    page = <ShoesPage />;
  } else if (route === '/import') {
    page = <ImportPage />;
  } else if (route === '/settings') {
    page = <SettingsPage />;
  } else {
    page = <Dashboard />;
  }

  return (
    <>
      <header className="hdr">
        <a className="wordmark" href="#/">RUNLOG</a>
        <nav className="nav" aria-label="Primary">
          {NAV.map(([path, label]) => (
            <a
              key={path}
              href={`#${path}`}
              className={
                (path === '/' && (route === '/' || route === '')) ||
                (path !== '/' &&
                  (route === path || (path === '/activities' && route.startsWith('/activity/'))))
                  ? 'active'
                  : ''
              }
            >
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main>{page}</main>
    </>
  );
}
