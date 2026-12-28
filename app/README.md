# Conversor de EPUB a PDF

Aplicación web y CLI en Node.js para convertir libros `.epub` a `.pdf` manteniendo estilos, imágenes y estructura de capítulos. Funciona tanto en tu PC como desplegada en la nube para usarla desde el móvil o cualquier dispositivo.

## 1. Uso en local (Windows)

1. Haz doble clic en `Iniciar_Conversor.bat` (o ejecuta `node server.js --open`).
2. Se abrirá `http://localhost:3456` en tu navegador.
3. Sube uno o varios archivos `.epub`, elige tamaño de página, márgenes y fuente, y pulsa **Convertir a PDF**.

## 2. Subir a Git y desplegar como web (para usar desde el móvil)

El proyecto incluye un `Dockerfile` con Node.js + Chromium + fuentes tipográficas ya configurado.

### Subir a GitHub
```powershell
git init
git add .
git commit -m "Conversor EPUB a PDF"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/conversor-epub-pdf.git
git push -u origin main
```

### Desplegar gratis en Render / Railway / Koyeb
1. Crea un **New Web Service** conectando tu repositorio de GitHub.
2. Elige entorno **Docker** (detectará el `Dockerfile` automáticamente).
3. En Render/Railway, la variable `PORT` se inyecta sola; no necesitas configurar nada más.
4. Abre la URL pública generada desde tu móvil o cualquier navegador y convierte tus EPUB a PDF directamente.

## 3. Uso desde terminal (CLI)

```powershell
node cli.js "C:\ruta\a\tu_libro.epub"
```

Opciones disponibles:
- `--format A4|A5|Letter`
- `--margin compact|normal|wide`
- `--font-size 15`
- `--no-page-numbers`
- `--no-chapter-break`
