const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const { convertEpubToPdf } = require('./src/epubToPdf');

const app = express();
const PORT = Number(process.env.PORT) || 3456;

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'epub2pdf-uploads-'));

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== '.epub') {
      return cb(new Error('Solo se permiten archivos con extensión .epub'));
    }
    cb(null, true);
  },
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/api/convert', upload.single('epub'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No se recibió ningún archivo EPUB.' });
  }

  const inputPath = req.file.path;
  const originalBase = path.basename(req.file.originalname, path.extname(req.file.originalname));
  const outputPath = path.join(uploadDir, `${req.file.filename}.pdf`);

  const options = {
    format: ['A4', 'A5', 'Letter'].includes(req.body.format) ? req.body.format : 'A4',
    marginPreset: ['compact', 'normal', 'wide'].includes(req.body.marginPreset)
      ? req.body.marginPreset
      : 'normal',
    fontSize: Number(req.body.fontSize) || 15,
    pageNumbers: req.body.pageNumbers !== 'false',
    chapterPageBreak: req.body.chapterPageBreak !== 'false',
  };

  try {
    const result = await convertEpubToPdf(inputPath, outputPath, options);
    const pdfBuffer = fs.readFileSync(outputPath);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`${originalBase}.pdf`)}`
    );
    res.setHeader('X-Book-Title', encodeURIComponent(result.title || originalBase));
    res.setHeader('X-Chapters-Count', String(result.chaptersCount));
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Error en conversión:', err);
    res.status(500).json({ error: err.message || 'Error interno al convertir el EPUB.' });
  } finally {
    fs.rmSync(inputPath, { force: true });
    fs.rmSync(outputPath, { force: true });
  }
});

app.use((err, req, res, next) => {
  res.status(400).json({ error: err.message || 'Solicitud no válida.' });
});

function cleanupAndExit() {
  fs.rmSync(uploadDir, { recursive: true, force: true });
  process.exit(0);
}

process.on('uncaughtException', (err) => {
  console.error('Error no capturado:', err);
});
process.on('unhandledRejection', (err) => {
  console.error('Promesa rechazada:', err);
});

process.on('SIGINT', cleanupAndExit);
process.on('SIGTERM', cleanupAndExit);

const server = app.listen(PORT, '0.0.0.0', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Conversor EPUB a PDF listo en ${url}`);
  if (process.argv.includes('--open')) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : `xdg-open "${url}"`;
    exec(cmd);
  }
});

server.requestTimeout = 300000;
server.headersTimeout = 310000;
