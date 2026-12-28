#!/usr/bin/env node
const path = require('path');
const { convertEpubToPdf } = require('./src/epubToPdf');

function parseArgs(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(`
Conversor de EPUB a PDF (CLI)

Uso:
  node cli.js <archivo.epub> [salida.pdf] [opciones]

Opciones:
  --format <A4|A5|Letter>        Tamaño de página (por defecto: A4)
  --margin <compact|normal|wide> Márgenes (por defecto: normal)
  --font-size <número>           Tamaño base de fuente en px (por defecto: 15)
  --no-page-numbers              Ocultar cabecera y numeración de páginas
  --no-chapter-break             No hacer salto de página entre capítulos
`);
    process.exit(0);
  }

  const positional = [];
  const options = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--format' && args[i + 1]) {
      options.format = args[++i];
    } else if (arg === '--margin' && args[i + 1]) {
      options.marginPreset = args[++i];
    } else if (arg === '--font-size' && args[i + 1]) {
      options.fontSize = Number(args[++i]);
    } else if (arg === '--no-page-numbers') {
      options.pageNumbers = false;
    } else if (arg === '--no-chapter-break') {
      options.chapterPageBreak = false;
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  const inputPath = positional[0];
  if (!inputPath) {
    console.error('Error: Debes indicar un archivo .epub de entrada.');
    process.exit(1);
  }

  const defaultOutput = path.join(
    path.dirname(path.resolve(inputPath)),
    `${path.basename(inputPath, path.extname(inputPath))}.pdf`
  );
  const outputPath = positional[1] || defaultOutput;

  return { inputPath, outputPath, options };
}

(async () => {
  try {
    const { inputPath, outputPath, options } = parseArgs(process.argv);
    console.log(`Convirtiendo "${path.basename(inputPath)}" a PDF...`);
    const result = await convertEpubToPdf(inputPath, outputPath, options);
    const sizeMb = (result.fileSizeBytes / (1024 * 1024)).toFixed(2);
    console.log(`✔ Convertido: ${result.outputPath}`);
    console.log(`  Título: ${result.title}${result.author ? ` (${result.author})` : ''}`);
    console.log(`  Capítulos procesados: ${result.chaptersCount} | Tamaño: ${sizeMb} MB`);
  } catch (err) {
    console.error(`✖ Error al convertir: ${err.message}`);
    process.exit(1);
  }
})();
