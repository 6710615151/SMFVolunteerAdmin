import sharp from 'sharp';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..', 'assets', 'logo.png');
const OUT = path.join(__dirname, '..', 'assets');

const sizes = [16, 32, 48, 96, 180, 192, 512];

async function main() {
  for (const size of sizes) {
    const dest = path.join(OUT, `icon-${size}.png`);
    await sharp(SRC).resize(size, size).png().toFile(dest);
    console.log(`✓ icon-${size}.png`);
  }

  // Also create favicon-32x32.png and favicon-16x16.png for <link rel="icon">
  await sharp(SRC).resize(32, 32).png().toFile(path.join(OUT, 'favicon-32x32.png'));
  await sharp(SRC).resize(16, 16).png().toFile(path.join(OUT, 'favicon-16x16.png'));
  console.log('✓ favicon-16x16.png');
  console.log('✓ favicon-32x32.png');

  // apple-touch-icon (180x180)
  await sharp(SRC).resize(180, 180).png().toFile(path.join(OUT, 'apple-touch-icon.png'));
  console.log('✓ apple-touch-icon.png');

  console.log('\nAll icons generated in /assets');
}

main().catch(err => { console.error(err); process.exit(1); });
