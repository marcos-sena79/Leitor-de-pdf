// Copia o app web (raiz do projeto) para www/, a pasta que o Capacitor empacota no app.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const items = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'vendor'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const item of items) cpSync(join(root, item), join(out, item), { recursive: true });

// Ponte do Capacitor (só na versão app): dá acesso aos plugins nativos sem empacotador.
mkdirSync(join(out, 'vendor/capacitor'), { recursive: true });
cpSync(join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), join(out, 'vendor/capacitor/capacitor.js'));
const indexPath = join(out, 'index.html');
const html = readFileSync(indexPath, 'utf8').replace(
  '<script type="module" src="js/app.js"></script>',
  '<script src="vendor/capacitor/capacitor.js"></script>\n  <script type="module" src="js/app.js"></script>',
);
writeFileSync(indexPath, html);
console.log('App web copiado para www/ (com a ponte do Capacitor)');
