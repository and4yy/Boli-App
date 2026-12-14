import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const distGasDir = path.join(rootDir, 'dist-gas');
const outHtmlPath = path.join(rootDir, 'gas', 'Index.html');

function toDataUri(relPublicPath, mimeType) {
  const fullPath = path.join(rootDir, 'public', relPublicPath.replace(/^\/+/, ''));
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing public asset required for GAS build: ${fullPath}`);
  }
  const b64 = fs.readFileSync(fullPath).toString('base64');
  return `data:${mimeType};base64,${b64}`;
}

function escapeInlineScript(jsCode) {
  return jsCode.replace(/<\/script/gi, '<\\/script');
}

function escapeInlineStyle(cssCode) {
  return cssCode.replace(/<\/style/gi, '<\\/style');
}

function replaceAllAssets(content, assetMap) {
  let out = content;
  for (const [assetUrl, dataUri] of Object.entries(assetMap)) {
    out = out.split(assetUrl).join(dataUri);
  }
  return out;
}

function main() {
  console.log('Building React + Tailwind bundle for Google Apps Script...');
  execSync('npx vite build --config vite.gas.config.ts', {
    cwd: rootDir,
    stdio: 'inherit',
  });

  const indexHtmlPath = path.join(distGasDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error('dist-gas/index.html was not generated.');
  }

  const assetMap = {
    '/assets/boli-logo.svg': toDataUri('assets/boli-logo.svg', 'image/svg+xml'),
    '/assets/boli-icon.svg': toDataUri('assets/boli-icon.svg', 'image/svg+xml'),
    '/fonts/Dhanbumaa_Regular.otf': toDataUri('fonts/Dhanbumaa_Regular.otf', 'font/opentype'),
    '/icon-192.png': toDataUri('icon-192.png', 'image/png'),
    '/apple-touch-icon.png': toDataUri('apple-touch-icon.png', 'image/png'),
  };

  let html = fs.readFileSync(indexHtmlPath, 'utf8');

  // Remove manifest & modulepreload tags (not resolvable in Apps Script HtmlService)
  html = html.replace(/<link[^>]*rel=["']manifest["'][^>]*>\s*/gi, '');
  html = html.replace(/<link[^>]*rel=["']modulepreload["'][^>]*>\s*/gi, '');

  // Inline stylesheet <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi,
    (_match, href) => {
      const cleanRel = href.replace(/^\/+/, '');
      const cssFile = path.join(distGasDir, cleanRel);
      if (!fs.existsSync(cssFile)) {
        throw new Error(`Referenced CSS file not found: ${cssFile}`);
      }
      let css = fs.readFileSync(cssFile, 'utf8');
      css = replaceAllAssets(css, assetMap);
      return `<style>${escapeInlineStyle(css)}</style>`;
    }
  );

  // Collect and inline <script type="module" src="..."></script> cleanly at end of <body>
  const inlinedScripts = [];
  html = html.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>\s*/gi,
    (_match, _preAttrs, src) => {
      const cleanRel = src.replace(/^\/+/, '');
      const jsFile = path.join(distGasDir, cleanRel);
      if (!fs.existsSync(jsFile)) {
        throw new Error(`Referenced JS file not found: ${jsFile}`);
      }
      let js = fs.readFileSync(jsFile, 'utf8');
      js = replaceAllAssets(js, assetMap);
      inlinedScripts.push(`<script type="module">${escapeInlineScript(js)}</script>`);
      return '';
    }
  );

  // Replace remaining asset URLs in index.html head tags (icons, etc.)
  html = replaceAllAssets(html, assetMap);

  // Inject inlined module scripts right before </body> using a function replacer (avoids $' / $& expansion!)
  if (inlinedScripts.length > 0) {
    const scriptsBlock = inlinedScripts.join('\n');
    html = html.replace('</body>', () => `${scriptsBlock}\n  </body>`);
  }

  fs.mkdirSync(path.dirname(outHtmlPath), { recursive: true });
  fs.writeFileSync(outHtmlPath, html, 'utf8');

  // Clean up temporary dist-gas folder
  fs.rmSync(distGasDir, { recursive: true, force: true });

  const stats = fs.statSync(outHtmlPath);
  const mb = (stats.size / (1024 * 1024)).toFixed(2);
  console.log(`Generated ${outHtmlPath} (${mb} MB, ${inlinedScripts.length} inlined script bundle).`);

  // Verify no unresolved /assets/aistudio or /fonts/ relative paths remain
  const unresolved = ['/assets/aistudio/', '/fonts/Dhanbumaa_Regular.otf'].filter((p) =>
    html.includes(p)
  );
  if (unresolved.length > 0) {
    throw new Error(`Unresolved relative paths remain in gas/Index.html: ${unresolved.join(', ')}`);
  }
}

main();
