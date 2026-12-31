import { isNative, printDocument } from '../native/native';

/** Prints an HTML fragment through a hidden iframe — no pop-up blocker involved. */
export function printHtml(title: string, body: string, css = '') {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  // the file name the "Save as PDF" box suggests: document name + today's date (e.g. "Sales Bill 25-12-2026")
  const now = new Date();
  const today = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
  title = `${title} ${today}`.replace(/[\\/:*?"<>|]/g, '-');
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:24px}${css}</style></head><body>${body}</body></html>`;
  if (isNative()) {
    void printDocument(title, page).catch(() => undefined);
    return;
  }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(page);
  doc.close();
  f.contentWindow!.focus();
  // Chrome names the PDF after the top page's title, not the iframe's — borrow it while the print box is open
  const oldTitle = document.title;
  const pictures = Promise.all([...doc.images].map((i) => i.decode().catch(() => undefined)));
  void Promise.race([pictures, new Promise((r) => setTimeout(r, 1500))]).then(() => {
    document.title = title;
    f.contentWindow!.print();
    document.title = oldTitle;
    setTimeout(() => f.remove(), 1500);
  });
}
