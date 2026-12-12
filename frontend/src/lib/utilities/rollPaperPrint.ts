/**
 * Roll-paper (80mm / 58mm thermal) page sizing.
 *
 * `@page { size: 80mm auto }` is not supported by Chrome: the height falls back to the printer's
 * default page length, so the printer feeds blank paper after the last line ("THANK YOU").
 * The script below measures the receipt in its print layout (after web fonts load) and sets an
 * exact `@page` height right before every print — toolbar button, auto-print, Ctrl+P and the PDF
 * fallback all go through it.
 *
 * Usage: put `measureCss` rules (scoped under `html.nx-measure`) that mimic the `@media print`
 * layout, and embed the returned script in the printable document.
 */
export function rollPaperFitScript(opts: {
  widthMm: number;
  marginMm: number;
  /** CSS selector of the element whose height is the printed content. */
  contentSelector: string;
}): string {
  const { widthMm, marginMm, contentSelector } = opts;
  return `
    (function () {
      var AUTO_RE = new RegExp('size:\\\\s*${widthMm}mm\\\\s+auto');
      function nxFitRollPage() {
        var hasAuto = Array.prototype.some.call(document.querySelectorAll('style:not(#nx-roll-page)'), function (s) {
          return AUTO_RE.test(s.textContent || '');
        });
        if (!hasAuto) return; // another page size (e.g. A5) was chosen: leave it alone
        var root = document.documentElement;
        root.classList.add('nx-measure');
        var el = document.querySelector(${JSON.stringify(contentSelector)});
        var px = el ? el.getBoundingClientRect().height : 0;
        root.classList.remove('nx-measure');
        if (!px) return;
        var mm = Math.ceil(px * 25.4 / 96 + ${marginMm * 2} + 1);
        var tag = document.getElementById('nx-roll-page');
        if (!tag) {
          tag = document.createElement('style');
          tag.id = 'nx-roll-page';
          document.head.appendChild(tag);
        }
        tag.textContent = '@page { size: ${widthMm}mm ' + mm + 'mm; margin: ${marginMm}mm; }';
      }
      var nativePrint = window.print.bind(window);
      window.print = function () {
        try { nxFitRollPage(); } catch (e) {}
        nativePrint();
      };
      window.addEventListener('beforeprint', function () {
        try { nxFitRollPage(); } catch (e) {}
      });
      window.nxFontsReady = function () {
        var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        return Promise.race([ready, new Promise(function (r) { setTimeout(r, 1500); })]);
      };
    })();
  `;
}
