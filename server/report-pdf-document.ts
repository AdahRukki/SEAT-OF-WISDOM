import { randomBytes } from "node:crypto";
import { REPORT_WIDTH_PX, REPORT_HEIGHT_PX, MIN_PRINT_FONT_PX, MIN_PRINT_FONT_PT, CSS_PIXELS_PER_MM, A4_WIDTH_MM, REPORT_MARGIN_MM } from "../shared/report-paper";

export type PdfLayoutReport = { html: string; name: string };
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** One native print document, isolated styles for each template. The only
 * executable script is our layout code. All raster assets are embedded; the
 * renderer may not load network URLs or local files. */
export function createReportPdfDocument(reports: PdfLayoutReport[], assets: Record<string,string>, nonce = randomBytes(16).toString("hex")): string {
  if (!/^[a-f0-9]{32}$/.test(nonce)) throw new Error("Invalid layout nonce");
  const payload = safeJson({ reports, assets,
    width: REPORT_WIDTH_PX, height: REPORT_HEIGHT_PX,
    minFont: MIN_PRINT_FONT_PX, minPt: MIN_PRINT_FONT_PT,
    paperWidth: A4_WIDTH_MM * CSS_PIXELS_PER_MM, margin: REPORT_MARGIN_MM * CSS_PIXELS_PER_MM });
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src 'none'; frame-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>Seat of Wisdom Academy reports</title><style>
@page{size:A4 portrait;margin:0}
html,body{margin:0;padding:0;background:white}
.pdf-sheet{position:relative;display:block;width:209.8mm;height:296.8mm;overflow:hidden;break-inside:avoid;page-break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.pdf-sheet+.pdf-sheet{break-before:page;page-break-before:always}
.pdf-host{position:absolute;transform-origin:top left;margin:0;padding:0;font-family:"Times New Roman","Liberation Serif",Times,serif}
</style></head><body><main id="pages"></main>
<script type="application/json" id="report-payload">${payload}</script>
<script nonce="${nonce}">
window.__reportPdfReady = (async () => {
  const {reports,assets,width,height,minFont,minPt,paperWidth,margin} = JSON.parse(document.getElementById("report-payload").textContent);
  const sheets = [], images = [], styles = new Map();
  const pages = document.getElementById("pages");
  for (const report of reports) {
    const parsed = new DOMParser().parseFromString(report.html, "text/html");
    const source = parsed.querySelector(".report-card");
    if (!source) throw new Error("Report layout missing");
    const css = [...parsed.querySelectorAll("style")].map(style => style.textContent).join("\\n").replace(/body\\s*>\\s*\\.report-card/g, ".report-card");
    let stylesheet = styles.get(css);
    if (!stylesheet) {
      stylesheet = new CSSStyleSheet();
      stylesheet.replaceSync(css + "\\n:host{display:block;print-color-adjust:exact;-webkit-print-color-adjust:exact}");
      // Use the exact measured screen layout when printing. Template-specific
      // @page and print declarations must not override the shared A4 geometry.
      for (let i = stylesheet.cssRules.length - 1; i >= 0; i--) {
        const rule = stylesheet.cssRules[i];
        if (rule.type === CSSRule.PAGE_RULE || (rule.type === CSSRule.MEDIA_RULE && /print/i.test(rule.media.mediaText))) stylesheet.deleteRule(i);
      }
      styles.set(css, stylesheet);
    }
    const sheet = document.createElement("section");
    sheet.className = "pdf-sheet";
    const host = document.createElement("div");
    host.className = "pdf-host";
    host.style.width = width + "px";
    const root = host.attachShadow({mode:"open"});
    root.adoptedStyleSheets = [stylesheet];
    const card = document.importNode(source,true);
    // Archived markup is still untrusted at the browser boundary. Only the
    // generated report card and known in-memory raster sources may render.
    card.querySelectorAll("script,link,iframe,object,embed,form,button,video,audio,svg,math,base,meta,style").forEach(node=>node.remove());
    for (const node of [card,...card.querySelectorAll("*")]) {
      for (const attr of [...node.attributes]) {
        if (/^on/i.test(attr.name) || /^(?:srcset|href|srcdoc|action|formaction|poster|background)$/i.test(attr.name)) node.removeAttribute(attr.name);
      }
    }
    for (const image of card.querySelectorAll("img")) {
      const src = image.getAttribute("src");
      if (!Object.prototype.hasOwnProperty.call(assets,src)) throw new Error("Unknown report image");
      image.src = assets[src];
      images.push(image);
    }
    for (const cell of card.querySelectorAll("td,th")) {
      const content = document.createElement("div");
      content.className = "report-cell-content";
      while (cell.firstChild) content.appendChild(cell.firstChild);
      cell.appendChild(content);
    }
    root.appendChild(card); sheet.appendChild(host); pages.appendChild(sheet);
    sheets.push({card,host,name:report.name});
  }
  await Promise.all(images.map(image=>image.decode()));
  await document.fonts.ready;
  // Read font sizes first, then write; avoid forcing layout after each label.
  for (const {card} of sheets) {
    const small = [...card.querySelectorAll("*")].filter(node=>[...node.childNodes].some(child=>child.nodeType===3 && child.textContent.trim()) && parseFloat(getComputedStyle(node).fontSize) < minFont);
    for (const node of small) node.style.setProperty("font-size",minFont+"px","important");
  }
  const measure = card => ({width:Math.ceil(Math.max(card.getBoundingClientRect().width,card.scrollWidth)),height:Math.ceil(Math.max(card.getBoundingClientRect().height,card.scrollHeight))});
  const dims = sheets.map(({card})=>measure(card));
  sheets.forEach(({card},i)=>{ if(dims[i].height>height || dims[i].width>width+1) card.classList.add("report-fit-compact"); });
  let smallPrint = 0;
  for (const {card,host} of sheets) {
    const measured = measure(card);
    if (!(measured.width>0 && measured.height>0)) throw new Error("Invalid report size");
    const scale = Math.min(1,width/measured.width,height/measured.height);
    host.style.left = (paperWidth-measured.width*scale)/2+"px";
    host.style.top = margin+"px";
    host.style.transform = "scale("+scale+")";
    if (scale*minPt < minPt-.15) smallPrint++;
  }
  return { pages: sheets.length, smallPrint };
})();
</script></body></html>`;
}
