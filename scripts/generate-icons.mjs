// Génère le jeu d'icônes de la PWA à partir d'une seule source SVG : `npm run icons`.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const outDir = path.resolve(import.meta.dirname, '../client/public');
const BG = '#0b0c0d';
const ACCENT = '#c8f031';

// Un « K » formé d'un pilier et d'un chevron montant. `inset` réduit le motif pour les icônes maskable,
// dont les 10 % extérieurs peuvent être rognés par la plateforme.
function icon({ rounded, inset }) {
  const s = 512;
  const scale = 1 - inset * 2;
  const offset = s * inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" rx="${rounded ? 112 : 0}" fill="${BG}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="${ACCENT}" stroke-width="56" stroke-linecap="round" stroke-linejoin="round">
    <path d="M168 132v248"/>
    <path d="M352 132 216 262l136 118"/>
  </g>
</svg>`;
}

await mkdir(outDir, { recursive: true });
const standard = icon({ rounded: true, inset: 0 });
const maskable = icon({ rounded: false, inset: 0.12 });

await writeFile(path.join(outDir, 'favicon.svg'), standard);
const png = (svg, size, file) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(outDir, file));
await Promise.all([
  png(standard, 192, 'pwa-192.png'),
  png(standard, 512, 'pwa-512.png'),
  png(maskable, 512, 'maskable-512.png'),
  png(maskable, 180, 'apple-touch-icon.png'),
]);
console.log(`Icônes générées dans ${outDir}`);
