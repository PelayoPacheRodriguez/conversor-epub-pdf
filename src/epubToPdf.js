const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const AdmZip = require('adm-zip');
const { XMLParser } = require('fast-xml-parser');
const puppeteer = require('puppeteer-core');

const BROWSER_CANDIDATES = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.CHROME_BIN,
  // Windows
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  // Linux (Docker, Render, Railway, Ubuntu/Debian)
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  // macOS
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].filter(Boolean);

const MARGIN_PRESETS = {
  compact: { top: '12mm', right: '12mm', bottom: '15mm', left: '12mm' },
  normal: { top: '20mm', right: '18mm', bottom: '22mm', left: '18mm' },
  wide: { top: '28mm', right: '25mm', bottom: '28mm', left: '25mm' },
};

function findBrowserExecutable() {
  for (const candidate of BROWSER_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'No se encontró Microsoft Edge ni Google Chrome instalado. Configura la variable PUPPETEER_EXECUTABLE_PATH.'
  );
}

function asArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function extractText(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) return extractText(val[0]);
  if (typeof val === 'object' && '#text' in val) return String(val['#text']).trim();
  return '';
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Resuelve una URL relativa dentro de un archivo del EPUB para que sea válida
 * desde `opfDir` (donde se genera el HTML combinado).
 */
function resolveRelativeAsset(rawUrl, itemDir, opfDir) {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('mailto:')
  ) {
    return trimmed;
  }

  const [urlPath, hash] = trimmed.split('#');
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch {
    decodedPath = urlPath;
  }

  const absoluteTarget = path.resolve(itemDir, decodedPath);
  // Evitar salir del directorio temporal por rutas malformadas
  const relativeFromOpf = path.relative(opfDir, absoluteTarget).split(path.sep).join('/');
  const encodedRel = relativeFromOpf
    .split('/')
    .map((seg) => (seg === '..' || seg === '.' ? seg : encodeURIComponent(seg)))
    .join('/');

  return hash ? `${encodedRel}#${hash}` : encodedRel;
}

function rewriteHtmlUrls(html, itemDir, opfDir) {
  // Reescribir src="...", href="...", xlink:href="...", poster="..."
  let out = html.replace(
    /(\b(?:src|href|xlink:href|poster)\s*=\s*)(["'])([^"']+)\2/gi,
    (match, prefix, quote, url) => {
      const resolved = resolveRelativeAsset(url, itemDir, opfDir);
      return `${prefix}${quote}${resolved}${quote}`;
    }
  );

  // Reescribir url(...) en estilos inline
  out = out.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (match, quote, url) => {
    const resolved = resolveRelativeAsset(url, itemDir, opfDir);
    return `url(${quote}${resolved}${quote})`;
  });

  return out;
}

function rewriteCssUrls(css, cssDir, opfDir) {
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (match, quote, url) => {
    const resolved = resolveRelativeAsset(url, cssDir, opfDir);
    return `url(${quote}${resolved}${quote})`;
  });
}

function parseHeadAndBody(html) {
  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  const headContent = headMatch ? headMatch[1] : '';
  const bodyContent = bodyMatch ? bodyMatch[1] : html;

  // Extraer bloques <style> y enlaces a CSS del head
  const styles = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = styleRegex.exec(headContent)) !== null) {
    styles.push(m[1]);
  }

  const stylesheetHrefs = [];
  const linkRegex = /<link\b[^>]*>/gi;
  while ((m = linkRegex.exec(headContent)) !== null) {
    const tag = m[0];
    if (/rel\s*=\s*["']?stylesheet["']?/i.test(tag) || /\.css(["'\s>]|$)/i.test(tag)) {
      const hrefMatch = tag.match(/href\s*=\s*(["'])([^"']+)\1/i);
      if (hrefMatch) {
        stylesheetHrefs.push(hrefMatch[2]);
      }
    }
  }

  return { styles, stylesheetHrefs, bodyContent };
}

function parseEpubStructure(extractDir) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: false,
  });

  const containerPath = path.join(extractDir, 'META-INF', 'container.xml');
  if (!fs.existsSync(containerPath)) {
    throw new Error('El archivo EPUB no es válido: falta META-INF/container.xml.');
  }

  const containerXml = fs.readFileSync(containerPath, 'utf8');
  const containerData = parser.parse(containerXml);
  const rootfiles = asArray(containerData?.container?.rootfiles?.rootfile);
  const opfRelPath = rootfiles[0]?.['@_full-path'];

  if (!opfRelPath) {
    throw new Error('No se encontró la ruta al archivo OPF en container.xml.');
  }

  const opfPath = path.join(extractDir, opfRelPath);
  if (!fs.existsSync(opfPath)) {
    throw new Error(`No se encontró el archivo OPF: ${opfRelPath}`);
  }

  const opfDir = path.dirname(opfPath);
  const opfXml = fs.readFileSync(opfPath, 'utf8');
  const opfData = parser.parse(opfXml);
  const pkg = opfData.package || opfData['opf:package'];

  if (!pkg) {
    throw new Error('Formato OPF no reconocido.');
  }

  const metadata = pkg.metadata || pkg['opf:metadata'] || {};
  const title = extractText(metadata['dc:title'] || metadata.title) || 'Libro sin título';
  const author = extractText(metadata['dc:creator'] || metadata.creator) || '';

  const manifestItems = asArray(pkg.manifest?.item);
  const manifestMap = new Map();
  for (const item of manifestItems) {
    const id = item['@_id'];
    const rawHref = item['@_href'];
    if (!id || !rawHref) continue;

    let decodedHref;
    try {
      decodedHref = decodeURIComponent(rawHref);
    } catch {
      decodedHref = rawHref;
    }

    manifestMap.set(id, {
      id,
      href: decodedHref,
      mediaType: item['@_media-type'] || '',
      properties: item['@_properties'] || '',
    });
  }

  const spineRefs = asArray(pkg.spine?.itemref);
  let chapterItems = spineRefs
    .map((ref) => manifestMap.get(ref['@_idref']))
    .filter(Boolean);

  if (chapterItems.length === 0) {
    chapterItems = Array.from(manifestMap.values()).filter((item) =>
      /html|xhtml/i.test(item.mediaType)
    );
  }

  if (chapterItems.length === 0) {
    throw new Error('El EPUB no contiene capítulos legibles.');
  }

  return { opfDir, title, author, chapterItems };
}

function buildCombinedHtml({ opfDir, title, chapterItems, options }) {
  const collectedCss = new Set();
  const cssTexts = [];
  const sections = [];

  for (let i = 0; i < chapterItems.length; i++) {
    const item = chapterItems[i];
    const chapterPath = path.resolve(opfDir, item.href);
    if (!fs.existsSync(chapterPath)) continue;

    const itemDir = path.dirname(chapterPath);
    const rawHtml = fs.readFileSync(chapterPath, 'utf8');
    const { styles, stylesheetHrefs, bodyContent } = parseHeadAndBody(rawHtml);

    for (const href of stylesheetHrefs) {
      let decodedHref;
      try {
        decodedHref = decodeURIComponent(href);
      } catch {
        decodedHref = href;
      }
      const cssPath = path.resolve(itemDir, decodedHref);
      if (fs.existsSync(cssPath) && !collectedCss.has(cssPath)) {
        collectedCss.add(cssPath);
        const rawCss = fs.readFileSync(cssPath, 'utf8');
        cssTexts.push(rewriteCssUrls(rawCss, path.dirname(cssPath), opfDir));
      }
    }

    for (const inlineStyle of styles) {
      cssTexts.push(rewriteCssUrls(inlineStyle, itemDir, opfDir));
    }

    const rewrittenBody = rewriteHtmlUrls(bodyContent, itemDir, opfDir);
    const breakClass = i > 0 && options.chapterPageBreak ? ' chapter-break' : '';
    sections.push(`<section class="epub-chapter${breakClass}">${rewrittenBody}</section>`);
  }

  const fontSize = Number(options.fontSize) || 15;
  const lineHeight = Number(options.lineHeight) || 1.6;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(title)}</title>
  <style>
    /* Estilos originales del EPUB */
    ${cssTexts.join('\n\n')}

    /* Normalización para impresión PDF */
    html, body {
      margin: 0;
      padding: 0;
      font-size: ${fontSize}px;
      line-height: ${lineHeight};
      color: #1a1a1a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .epub-chapter {
      display: block;
      width: 100%;
    }

    .chapter-break {
      page-break-before: always;
      break-before: page;
    }

    img, svg, video {
      max-width: 100% !important;
      height: auto !important;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    h1, h2, h3, h4, h5, h6 {
      page-break-after: avoid;
      break-after: avoid;
    }

    p {
      orphans: 2;
      widows: 2;
    }

    pre, blockquote, table {
      page-break-inside: avoid;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  ${sections.join('\n')}
</body>
</html>`;
}

/**
 * Convierte un archivo EPUB en un archivo PDF.
 * @param {string} inputPath Ruta al archivo .epub de entrada.
 * @param {string} outputPath Ruta al archivo .pdf de salida.
 * @param {object} [userOptions] Opciones de conversión.
 */
async function convertEpubToPdf(inputPath, outputPath, userOptions = {}) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`No existe el archivo de entrada: ${inputPath}`);
  }

  const options = {
    format: userOptions.format || 'A4',
    marginPreset: userOptions.marginPreset || 'normal',
    fontSize: userOptions.fontSize || 15,
    lineHeight: userOptions.lineHeight || 1.6,
    pageNumbers: userOptions.pageNumbers !== false,
    chapterPageBreak: userOptions.chapterPageBreak !== false,
  };

  const margin = MARGIN_PRESETS[options.marginPreset] || MARGIN_PRESETS.normal;
  const executablePath = findBrowserExecutable();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'epub2pdf-'));

  let browser;
  try {
    const zip = new AdmZip(inputPath);
    zip.extractAllTo(tempDir, true);

    const { opfDir, title, author, chapterItems } = parseEpubStructure(tempDir);
    const combinedHtml = buildCombinedHtml({ opfDir, title, chapterItems, options });

    const htmlFilePath = path.join(opfDir, '_combined_print.html');
    fs.writeFileSync(htmlFilePath, combinedHtml, 'utf8');

    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--allow-file-access-from-files',
        '--disable-dev-shm-usage',
      ],
    });

    const page = await browser.newPage();
    await page.goto(pathToFileURL(htmlFilePath).href, {
      waitUntil: 'networkidle0',
      timeout: 300000,
    });

    // Esperar a que todas las fuentes e imágenes estén listas
    await page.evaluate(() => document.fonts.ready);

    const outputDir = path.dirname(path.resolve(outputPath));
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const headerTemplate = `
      <div style="font-size:9px;color:#777;width:100%;text-align:center;font-family:sans-serif;padding:0 15mm;">
        <span>${escapeHtml(title)}</span>
      </div>`;

    const footerTemplate = `
      <div style="font-size:9px;color:#777;width:100%;text-align:center;font-family:sans-serif;padding:0 15mm;">
        <span class="pageNumber"></span> / <span class="totalPages"></span>
      </div>`;

    await page.pdf({
      path: outputPath,
      format: options.format,
      margin,
      printBackground: true,
      displayHeaderFooter: options.pageNumbers,
      headerTemplate: options.pageNumbers ? headerTemplate : '',
      footerTemplate: options.pageNumbers ? footerTemplate : '',
      timeout: 300000,
    });

    const stats = fs.statSync(outputPath);

    return {
      outputPath: path.resolve(outputPath),
      title,
      author,
      chaptersCount: chapterItems.length,
      fileSizeBytes: stats.size,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  convertEpubToPdf,
  MARGIN_PRESETS,
};
