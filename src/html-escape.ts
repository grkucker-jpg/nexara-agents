// Escape user-controlled text before embedding it in HTML (e.g. notification
// email bodies) to prevent HTML/link injection.
const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, c => MAP[c])
}
