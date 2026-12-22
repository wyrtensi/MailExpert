// The sidebar's mailbox filter and ?box= in the address, mounted through MailApp.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { transform } from 'sucrase';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('react-i18next/dist/es/index.js') || url.endsWith('/react-i18next')) {
      return { format: 'module', shortCircuit: true, source: [
        'export const useTranslation = () => ({ t: (k) => k, i18n: { language: "en", changeLanguage: () => {} } });',
        'export const initReactI18next = { type: "3rdParty", init: () => {} };',
        'export const Trans = ({ children }) => children ?? null;',
        'export const I18nextProvider = ({ children }) => children ?? null;',
        'export default { useTranslation, initReactI18next };',
      ].join('\n') };
    }
    if (url.endsWith('.json')) {
      return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(new URL(url), 'utf8')}` };
    }
    const shimViteEnv = (code) => code.replaceAll('import.meta.env', 'globalThis.__VITE_ENV__');
    if (url.endsWith('.jsx')) {
      const out = transform(readFileSync(new URL(url), 'utf8'), { transforms: ['jsx'], jsxRuntime: 'automatic', filePath: url });
      return { format: 'module', shortCircuit: true, source: shimViteEnv(out.code) };
    }
    if (url.startsWith('file:') && url.endsWith('.js')) {
      const code = readFileSync(new URL(url), 'utf8');
      if (code.includes('import.meta.env')) return { format: 'module', shortCircuit: true, source: shimViteEnv(code) };
    }
    return nextLoad(url, context);
  },
});

const dom = new JSDOM('<div id="root"></div>', { url: 'https://mail.example.invalid', pretendToBeVisual: true });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage,
  CustomEvent: dom.window.CustomEvent, Node: dom.window.Node, Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement, getComputedStyle: dom.window.getComputedStyle,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  Image: dom.window.Image,
  IS_REACT_ACT_ENVIRONMENT: true,
});
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.__VITE_ENV__ = { MODE: 'test', DEV: false, PROD: true };
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '' });


const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { useStore } = await import('../store/index.js');
const { api } = await import('../utils/api.js');
const { default: MailApp } = await import('../components/MailApp.jsx');

globalThis.sessionStorage = dom.window.sessionStorage;
globalThis.history = dom.window.history;
// Background fetches of the shell settle outside act(); that warning is noise here.
const originalConsoleError = console.error;
console.error = (...args) => { if (!String(args[0]).includes('not wrapped in act')) originalConsoleError(...args); };
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
globalThis.WebSocket = class { constructor() { this.readyState = 0; } close() {} send() {} addEventListener() {} removeEventListener() {} };
dom.window.WebSocket = globalThis.WebSocket;
const noop = () => Promise.resolve([]);
for (const name of ['getAccounts', 'getFolders', 'getPreferences']) api[name] = noop;
const mailbox = (id) => ({ id, name: id, email_address: `${id}@example.invalid`, color: '#7c3aed', protocol: 'imap', enabled: true, health: 'healthy', aliases: [] });
const accounts = [mailbox('jane'), mailbox('sales')];
api.getAccounts = () => Promise.resolve(accounts);
api.resolveMessage = () => new Promise(() => {});
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ messages: [], total: 0, contacts: [], items: [], folders: [] }), text: async () => '' });
api.todoist = { status: () => Promise.resolve({ connected: false }) };

const settle = () => React.act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('the mailbox filter in the address (?box=)', () => {
  let host, root;
  before(() => {
    host = dom.window.document.createElement('div');
    dom.window.document.body.appendChild(host);
    root = createRoot(host);
  });
  after(async () => {
    await React.act(async () => root.unmount());
    host.remove();
  });

  const address = () => `${window.location.pathname}${window.location.search}`;
  const box = () => new URLSearchParams(window.location.search).get('box');
  const mount = async (url, { width = 1200, state = {} } = {}) => {
    await React.act(async () => root.render(null));
    dom.window.innerWidth = width;
    history.replaceState(null, '', url);
    useStore.setState({
      accounts, accountsReady: true, user: { id: 'u1', isAdmin: false }, showAdmin: false, showAddAccountDialog: false,
      showContacts: false, composing: false, selectedMessageId: null, selectedAccountId: null, selectedFolder: 'INBOX',
      searchQuery: '', accountFilter: '', sidebarCollapsed: false, mobileSidebarOpen: false, aliasesAsAccounts: false, ...state,
    });
    await React.act(async () => { root.render(React.createElement(MailApp)); });
    await settle();
  };
  // What the lock screen does: MailApp goes away and comes back, the store stays.
  const remount = async () => {
    await React.act(async () => root.render(null));
    await React.act(async () => { root.render(React.createElement(MailApp)); });
    await settle();
  };
  const type = (value) => React.act(async () => { useStore.getState().setAccountFilter(value); });

  test('opens_with_filter', async () => {
    await mount('/?box=jane');
    assert.equal(useStore.getState().accountFilter, 'jane');
    assert.equal(box(), 'jane');
    assert.equal(document.querySelector('input[type="search"][aria-label="sidebar.accountFilter.label"]').value, 'jane');
  });

  test('typing_updates_url', async () => {
    await mount('/');
    const length = history.length;
    await type('sales');
    assert.equal(box(), 'sales');
    await type('');
    assert.equal(window.location.search, '');
    assert.equal(history.length, length);
  });

  test('mobile_opens_drawer', async () => {
    await mount('/?box=jane', { width: 500 });
    assert.equal(useStore.getState().mobileSidebarOpen, true);
    await mount('/', { width: 500 });
    assert.equal(useStore.getState().mobileSidebarOpen, false);
    await mount('/?box=%20', { width: 500, state: { sidebarCollapsed: true } });
    assert.equal(useStore.getState().mobileSidebarOpen, false);
    assert.equal(useStore.getState().sidebarCollapsed, true);
    assert.equal(address(), '/');
  });

  test('collapsed_sidebar_expands without changing the saved setting', async () => {
    localStorage.setItem('mailexpert_sidebar_collapsed', 'true');
    await mount('/?box=jane', { state: { sidebarCollapsed: true } });
    assert.equal(useStore.getState().sidebarCollapsed, false);
    assert.equal(localStorage.getItem('mailexpert_sidebar_collapsed'), 'true');
    localStorage.removeItem('mailexpert_sidebar_collapsed');
  });

  test('after_sign_in the stashed filter is applied once', async () => {
    sessionStorage.setItem('mailexpert_box', 'jane');
    await mount('/');
    assert.equal(useStore.getState().accountFilter, 'jane');
    assert.equal(box(), 'jane');
    assert.equal(sessionStorage.getItem('mailexpert_box'), null);
  });

  test('keeps_box_with_message_link', async () => {
    await mount('/?box=jane&m=x');
    assert.equal(address(), '/?box=jane');
  });

  test('mobile_message_and_back keeps the current filter in the address', async () => {
    await mount('/?box=jane', { width: 500 });
    await React.act(async () => { useStore.setState({ selectedMessageId: 'm1' }); });
    await settle();
    assert.equal(history.state?.mailexpert, 'message');
    assert.equal(box(), 'jane');
    await type('bob');
    assert.equal(box(), 'bob');
    assert.equal(history.state?.mailexpert, 'message', 'history.state is kept');
    await React.act(async () => { history.back(); });
    await settle();
    assert.equal(useStore.getState().selectedMessageId, null);
    assert.equal(box(), 'bob');
  });

  test('replace_state_throws: typing still works', async () => {
    await mount('/');
    const original = history.replaceState;
    history.replaceState = () => { throw new dom.window.DOMException('rate limit', 'SecurityError'); };
    try {
      await type('x');
      assert.equal(useStore.getState().accountFilter, 'x');
    } finally {
      history.replaceState = original;
    }
  });

  test('unlock_is_not_a_link: a remount keeps a collapsed sidebar and a closed drawer', async () => {
    await mount('/?box=jane');
    await React.act(async () => { useStore.setState({ sidebarCollapsed: true }); });
    await remount();
    assert.equal(useStore.getState().sidebarCollapsed, true);
    await mount('/?box=jane', { width: 500 });
    await React.act(async () => { useStore.getState().setMobileSidebarOpen(false); });
    await remount();
    assert.equal(useStore.getState().mobileSidebarOpen, false);
    assert.equal(box(), 'jane');
  });

  test('strict_mode: the doubled effects of development still open the drawer', async () => {
    await React.act(async () => root.render(null));
    dom.window.innerWidth = 500;
    history.replaceState(null, '', '/?box=jane');
    useStore.setState({ accounts, accountFilter: '', selectedMessageId: null, mobileSidebarOpen: false });
    await React.act(async () => { root.render(React.createElement(React.StrictMode, null, React.createElement(MailApp))); });
    await settle();
    assert.equal(useStore.getState().mobileSidebarOpen, true);
  });

  test('oidc_return_keeps_box: cleaning the sign-in result leaves the filter in the address', async () => {
    sessionStorage.setItem('mailexpert_box', 'jane');
    await mount('/?oidc_success=login');
    assert.equal(address(), '/?box=jane');
  });

  test('push_state_throws: opening a letter after a rate-limited burst does not take the app down', async () => {
    await mount('/?box=jane', { width: 500 });
    const original = history.pushState;
    history.pushState = () => { throw new dom.window.DOMException('rate limit', 'SecurityError'); };
    try {
      await React.act(async () => { useStore.setState({ selectedMessageId: 'm1' }); });
      await settle();
      assert.ok(host.childElementCount > 0);
    } finally {
      history.pushState = original;
    }
  });

  test('alias_mode_untouched', async () => {
    await mount('/?box=jane');
    assert.equal(useStore.getState().aliasesAsAccounts, false);
  });
});
