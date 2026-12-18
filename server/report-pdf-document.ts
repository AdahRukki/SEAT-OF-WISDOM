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
.pdf-sheet{position:relative;display:flow-root;box-sizing:border-box;width:209.8mm;height:296.8mm;break-inside:avoid;page-break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.pdf-sheet+.pdf-sheet{break-before:page;page-break-before:always}
.pdf-position{display:flow-root;margin:0;padding:0}
.pdf-host{display:block;margin:0;padding:0;font-family:"Times New Roman","Liberation Serif",Times,serif}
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
      // Keep one stable layout in print media. Template-specific
      // @page and print declarations must not override the shared A4 geometry.
      for (let i = stylesheet.cssRules.length - 1; i >= 0; i--) {
        const rule = stylesheet.cssRules[i];
        if (rule.type === CSSRule.PAGE_RULE || (rule.type === CSSRule.MEDIA_RULE && /print/i.test(rule.media.mediaText))) stylesheet.deleteRule(i);
      }
      styles.set(css, stylesheet);
    }
    const sheet = document.createElement("section");
    sheet.className = "pdf-sheet";
    const position = document.createElement("div");
    position.className = "pdf-position";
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
    root.appendChild(card); position.appendChild(host); sheet.appendChild(position); pages.appendChild(sheet);
    sheets.push({card,host,position,sheet});
  }
  await Promise.all(images.map(image=>image.decode()));
  await document.fonts.ready;
  // Read font sizes first, then write; avoid forcing layout after each label.
  for (const {card} of sheets) {
    const small = [...card.querySelectorAll("*")].filter(node=>[...node.childNodes].some(child=>child.nodeType===3 && child.textContent.trim()) && parseFloat(getComputedStyle(node).fontSize) < minFont);
    for (const node of small) node.style.setProperty("font-size",minFont+"px","important");
  }
  // CSS transforms leave the original layout box unscaled, so Chromium can
  // fragment/clip it before painting the transformed page. CSS zoom changes
  // the layout itself; keep the report in normal flow inside its A4 sheet.
  if (!CSS.supports("zoom", "0.8")) throw new Error("Layout scaling is unavailable");
  const bounds = card => {
    const origin = card.getBoundingClientRect();
    let left=origin.left, right=origin.right, top=origin.top, bottom=origin.bottom;
    for (const node of card.querySelectorAll("*")) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      left=Math.min(left,rect.left); right=Math.max(right,rect.right);
      top=Math.min(top,rect.top); bottom=Math.max(bottom,rect.bottom);
    }
    return {left,right,top,bottom,origin};
  };
  const measure = card => {
    const box=bounds(card);
    const right=Math.max(box.right,box.origin.left+card.scrollWidth);
    const bottom=Math.max(box.bottom,box.origin.top+card.scrollHeight);
    return {width:Math.ceil(right-box.left),height:Math.ceil(bottom-box.top),
      offsetX:box.origin.left-box.left,offsetY:box.origin.top-box.top};
  };
  // Leave a small buffer for fractional CSS-mm and PDF page-size rounding.
  const safeWidth=width-2, safeHeight=height-2;
  const dims = sheets.map(({card})=>measure(card));
  sheets.forEach(({card},i)=>{ if(dims[i].height>safeHeight || dims[i].width>safeWidth) card.classList.add("report-fit-compact"); });
  const measured = sheets.map(({card})=>measure(card));
  let smallPrint = 0;
  for (let i=0;i<sheets.length;i++) {
    const {card,host,position,sheet}=sheets[i];
    const fit=measured[i];
    if (!(fit.width>0 && fit.height>0)) throw new Error("Invalid report size");
    // A4 offset belongs to an unzoomed wrapper. Zoom only the report itself.
    let scale = Math.min(1,safeWidth/fit.width,safeHeight/fit.height);
    const apply = () => {
      position.style.width=(fit.width*scale)+"px";
      position.style.marginLeft=((paperWidth-fit.width*scale)/2+fit.offsetX*scale)+"px";
      sheet.style.paddingTop=(margin+fit.offsetY*scale)+"px";
      host.style.zoom=String(scale);
    };
    // The zoomed layout can differ from the estimate, so shrink until the painted box fits.
    for (let attempt=0; attempt<8; attempt++) {
      apply();
      const box=bounds(card), paper=sheet.getBoundingClientRect();
      const overH=box.bottom-(paper.bottom-margin-1), overW=box.right-(paper.right-margin-1);
      if (overH<=0 && overW<=0) break;
      const fH=overH>0?(paper.bottom-margin-1-box.top)/(box.bottom-box.top):1;
      const fW=overW>0?(paper.right-margin-1-box.left)/(box.right-box.left):1;
      scale*=Math.min(0.999,fH,fW);
    }
    apply();
    if (scale*minPt < minPt-.15) smallPrint++;
  }
  // Verify the final painted geometry of every report, including all footer
  // descendants and stamp images. Never silently hide content beyond the sheet.
  for (const {card,sheet} of sheets) {
    const box=bounds(card), paper=sheet.getBoundingClientRect();
    if (box.left < paper.left+margin-1 || box.right > paper.right-margin+1 ||
        box.top < paper.top+margin-1 || box.bottom > paper.bottom-margin+1) {
      throw new Error("Report content exceeds the A4 printable area");
    }
    const stamp=card.querySelector(".report-stamp");
    if (stamp && (!(stamp.getBoundingClientRect().height>0) || !stamp.complete || !stamp.naturalWidth)) {
      throw new Error("Report stamp did not render");
    }
  }
  return { pages: sheets.length, smallPrint };
})();
</script></body></html>`;
}
