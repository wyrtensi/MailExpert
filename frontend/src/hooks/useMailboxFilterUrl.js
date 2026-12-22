import { useEffect, useRef } from 'react';
import { useStore } from '../store/index.js';
import { readMailboxFilter, withMailboxFilter } from '../utils/deepLink.js';

function syncAddress() {
  const { pathname, search, hash, href } = window.location;
  const next = withMailboxFilter(href, useStore.getState().accountFilter);
  if (next === `${pathname}${search}${hash}`) return;
  try {
    history.replaceState(history.state, '', next);
  } catch { /* Safari rate-limits replaceState; the next change writes the address */ }
}

// Ties the sidebar's mailbox filter to /?box=: the link (or the value App.jsx stashed for the
// sign-in) fills the filter once, after that the store is the source and the address follows it.
export function useMailboxFilterUrl(isMobile) {
  // A ref, so that StrictMode's second run of the effect repeats the first one's answer.
  const fromLink = useRef(null);
  useEffect(() => {
    const box = readMailboxFilter(new URLSearchParams(window.location.search))
      || sessionStorage.getItem('mailexpert_box');
    sessionStorage.removeItem('mailexpert_box');
    const { accountFilter, setAccountFilter, setMobileSidebarOpen } = useStore.getState();
    // A remount after unlocking finds its own filter in the store: nobody opened a link.
    fromLink.current ??= Boolean(box) && box !== accountFilter.trim();
    if (fromLink.current) {
      setAccountFilter(box);
      // The filter is hidden in a collapsed sidebar; the saved collapse setting stays as it was.
      useStore.setState({ sidebarCollapsed: false });
      if (isMobile) setMobileSidebarOpen(true);
    }
    syncAddress();
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.accountFilter !== prev.accountFilter) syncAddress();
    });
    // Back and forward land on an entry with an older filter.
    window.addEventListener('popstate', syncAddress);
    return () => {
      unsubscribe();
      window.removeEventListener('popstate', syncAddress);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
