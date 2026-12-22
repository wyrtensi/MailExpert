// Durable permalinks to one email: /?m=<ref>&a=<account>. The ref is the stable Message-ID
// header (the row UUID only when there is none), so the link survives the email moving folders
// or being re-synced (#270, #375). The account names the mailbox the link was copied from: one
// email delivered to two mailboxes has the same Message-ID in both, and opening a link marks the
// copy it resolves to as read, which in a shared mailbox the whole team sees. Links made before
// the account was added carry only m and still resolve, to a fixed copy.

// The link for a message row, or null when it has nothing to resolve by.
export function messageDeepLink(origin, message) {
  const ref = message?.message_id || message?.id;
  if (!ref) return null;
  const params = new URLSearchParams({ m: ref });
  if (message.account_id) params.set('a', message.account_id);
  return `${origin}/?${params}`;
}

// { ref, accountId } from a link's query string (URLSearchParams), or null without a ref.
export function readDeepLink(params) {
  const ref = params?.get('m');
  if (!ref) return null;
  return { ref, accountId: params.get('a') || null };
}

// The sidebar's mailbox filter in a link: /?box=<text> (hooks/useMailboxFilterUrl.js).
export function readMailboxFilter(params) {
  return params?.get('box')?.trim() || '';
}

// Path, query and hash of `url` (full or relative) with box set to the filter, or removed.
export function withMailboxFilter(url, filter) {
  const next = new URL(url, 'https://base.invalid');
  const box = filter.trim();
  if (box) next.searchParams.set('box', box);
  else next.searchParams.delete('box');
  // @ is legal in a query: keep the address readable. A literal %40 is %2540 here and stays.
  return `${next.pathname}${next.search.replaceAll('%40', '@')}${next.hash}`;
}
