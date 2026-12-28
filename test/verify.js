const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { convertEpubToPdf } = require('../src/epubToPdf');

function createSampleEpub(epubPath) {
  const zip = new AdmZip();

  zip.addFile('mimetype', Buffer.from('application/epub+zip', 'utf8'));
  zip.addFile(
    'META-INF/container.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
      'utf8'
    )
  );

  zip.addFile(
    'OEBPS/content.opf',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Libro de Prueba</dc:title>
    <dc:creator>Autor de Prueba</dc:creator>
    <dc:language>es</dc:language>
  </metadata>
  <manifest>
    <item id="css" href="styles/main.css" media-type="text/css"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`,
      'utf8'
    )
  );

  zip.addFile(
    'OEBPS/styles/main.css',
    Buffer.from('h1 { color: #1d4ed8; } p { text-align: justify; }', 'utf8')
  );

  zip.addFile(
    'OEBPS/text/ch1.xhtml',
    Buffer.from(
      `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Capítulo 1</title><link rel="stylesheet" href="../styles/main.css"/></head>
<body><h1>Capítulo 1</h1><p>Contenido de prueba del primer capítulo con tildes y eñes: áéíóú ñ.</p></body>
</html>`,
      'utf8'
    )
  );

  zip.addFile(
    'OEBPS/text/ch2.xhtml',
    Buffer.from(
      `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Capítulo 2</title><link rel="stylesheet" href="../styles/main.css"/></head>
<body><h1>Capítulo 2</h1><p>Segundo capítulo en nueva página.</p></body>
</html>`,
      'utf8'
    )
  );

  zip.writeZip(epubPath);
}

async function run() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'epub2pdf-test-'));
  const sampleEpub = path.join(workDir, 'sample.epub');
  const samplePdf = path.join(workDir, 'sample.pdf');

  try {
    createSampleEpub(sampleEpub);

    // 1. Verificar motor directo
    const res = await convertEpubToPdf(sampleEpub, samplePdf, { format: 'A5' });
    assert.strictEqual(res.title, 'Libro de Prueba');
    assert.strictEqual(res.author, 'Autor de Prueba');
    assert.strictEqual(res.chaptersCount, 2);
    assert(fs.existsSync(samplePdf), 'El PDF no se creó');

    const header = fs.readFileSync(samplePdf).subarray(0, 5).toString('ascii');
    assert.strictEqual(header, '%PDF-', 'El archivo generado no tiene cabecera PDF válida');
    console.log(`✔ Motor CLI verificado (${res.fileSizeBytes} bytes)`);

    // 2. Verificar servidor web (/health y /api/convert)
    const testPort = 3499;
    const serverProc = spawn('node', ['server.js'], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, PORT: String(testPort) },
      stdio: 'pipe',
    });

    try {
      let ready = false;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          const health = await fetch(`http://127.0.0.1:${testPort}/health`);
          if (health.ok) {
            ready = true;
            break;
          }
        } catch {}
      }
      assert(ready, 'El servidor web no respondió en /health');

      const form = new FormData();
      const epubBytes = fs.readFileSync(sampleEpub);
      form.append('epub', new Blob([epubBytes], { type: 'application/epub+zip' }), 'sample.epub');
      form.append('format', 'A4');

      const convertResp = await fetch(`http://127.0.0.1:${testPort}/api/convert`, {
        method: 'POST',
        body: form,
      });
      assert.strictEqual(convertResp.status, 200, 'POST /api/convert debe devolver 200');
      const pdfBuf = Buffer.from(await convertResp.arrayBuffer());
      assert.strictEqual(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
      console.log(`✔ Servidor web verificado (${pdfBuf.length} bytes devueltos por /api/convert)`);
    } finally {
      serverProc.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('✖ Fallo en verificación:', err);
  process.exit(1);
});
