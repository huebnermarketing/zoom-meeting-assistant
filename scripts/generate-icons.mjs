#!/usr/bin/env node
/**
 * Generate all platform icons from the master Echo IQ wordmark PNG.
 *
 * Inputs:
 *   build/echo-iq-logo.png  ← the master wordmark (icon + "Echo IQ" text)
 *
 * Outputs:
 *   build/icon.iconset/      ← intermediate, removed at end
 *   build/icon.icns          ← macOS app icon (Dock + Finder)
 *   build/icon.ico           ← Windows installer + app icon
 *   build/tray-icon.png      ← macOS menu bar (32×32, 2× retina friendly)
 *   build/tray-icon@2x.png   ← retina variant
 *
 * Strategy: the wordmark contains both the blue waveform mark AND the
 * "Echo IQ" text. For square app/tray icons we need just the mark, so
 * we auto-detect the mark by trimming transparent pixels from the LEFT
 * portion of the image (text portion is dropped). For ICO/ICNS the
 * source needs to be square — we pad the trimmed mark with transparent
 * pixels so it sits centered on a square canvas.
 */

import sharp from 'sharp';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pngToIco from 'png-to-ico';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'build/echo-iq-logo.png');

if (!fs.existsSync(SRC)) {
  console.error(`✗ Master logo not found at ${SRC}`);
  process.exit(1);
}

// Step 1 — Extract just the blue waveform mark (drop the "Echo IQ" text).
// The wordmark is left-aligned mark + right-aligned text. We crop the
// left 32% of the image, then trim transparent edges to get the tight
// bounding box of just the mark.
/**
 * Strip the white background from an opaque source PNG that uses white as
 * its canvas. Walks every pixel: near-white pixels become transparent;
 * everything else (the actual artwork) is preserved. Returns a PNG buffer.
 *
 * Without this step, the gaps between the waveform bars stay opaque white
 * and the icons render with visible white seams at small sizes.
 */
async function whiteToTransparent(srcBuffer) {
  const img = sharp(srcBuffer).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;
    const brightness = (r + g + b) / 3;

    if (brightness > 235 && sat < 15) {
      // White background → fully transparent
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else if (brightness > 200 && sat < 30) {
      // Light grey AA edge between artwork and white background — taper
      // alpha so edges stay smooth instead of jagged.
      const fade = Math.max(0, Math.min(1, (235 - brightness) / 35 + 0.4));
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = Math.round(a * fade);
    } else {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }

  return await sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function extractMark() {
  const meta = await sharp(SRC).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  console.log(`Master: ${w}×${h}`);

  // Crop the left portion of the wordmark to drop the "Echo IQ" text.
  // From visual inspection of the master file, the blue waveform sits in
  // roughly the leftmost 32% of the image width.
  const cropWidth = Math.min(w, Math.round(w * 0.32));
  const cropped = await sharp(SRC)
    .extract({ left: 0, top: 0, width: cropWidth, height: h })
    .png()
    .toBuffer();

  // Strip the white canvas to true transparency BEFORE trim, so trim's
  // alpha-aware edge detection has clean transparent pixels to work with.
  const noBg = await whiteToTransparent(cropped);

  let trimmed;
  try {
    trimmed = await sharp(noBg).trim({ threshold: 5 }).png().toBuffer();
  } catch (err) {
    console.warn('Trim step skipped:', err.message);
    trimmed = noBg;
  }
  const tMeta = await sharp(trimmed).metadata();
  console.log(`Mark trimmed: ${tMeta.width}×${tMeta.height}`);

  // Pad to square with breathing room. App icons must be square — the
  // waveform is typically taller than wide so we add transparent side
  // padding so the icon doesn't look squished.
  const longSide = Math.max(tMeta.width ?? 0, tMeta.height ?? 0);
  const canvas = Math.round(longSide * 1.2);
  const square = await sharp(trimmed)
    .resize(canvas, canvas, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  await sharp(square).toFile(path.join(ROOT, 'build/echo-iq-mark.png'));
  console.log(`Mark squared: ${canvas}×${canvas}`);
  return square;
}

// Step 2 — macOS .icns generation via iconutil.
// Apple requires an .iconset directory with specific filenames + sizes.
async function buildIcns(markBuffer) {
  const iconset = path.join(ROOT, 'build/icon.iconset');
  fs.mkdirSync(iconset, { recursive: true });

  // Required sizes per Apple docs.
  const sizes = [
    { size: 16, name: 'icon_16x16.png' },
    { size: 32, name: 'icon_16x16@2x.png' },
    { size: 32, name: 'icon_32x32.png' },
    { size: 64, name: 'icon_32x32@2x.png' },
    { size: 128, name: 'icon_128x128.png' },
    { size: 256, name: 'icon_128x128@2x.png' },
    { size: 256, name: 'icon_256x256.png' },
    { size: 512, name: 'icon_256x256@2x.png' },
    { size: 512, name: 'icon_512x512.png' },
    { size: 1024, name: 'icon_512x512@2x.png' },
  ];

  await Promise.all(
    sizes.map(({ size, name }) =>
      sharp(markBuffer)
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toFile(path.join(iconset, name))
    )
  );

  execSync(`iconutil -c icns "${iconset}" -o "${path.join(ROOT, 'build/icon.icns')}"`, {
    stdio: 'inherit',
  });
  fs.rmSync(iconset, { recursive: true, force: true });
  console.log('✓ build/icon.icns');
}

// Step 3 — Windows .ico (multi-size: 16, 32, 48, 64, 128, 256).
async function buildIco(markBuffer) {
  const sizes = [16, 32, 48, 64, 128, 256];
  const pngs = await Promise.all(
    sizes.map((s) =>
      sharp(markBuffer)
        .resize(s, s, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
    )
  );

  const ico = await pngToIco(pngs);
  fs.writeFileSync(path.join(ROOT, 'build/icon.ico'), ico);
  console.log('✓ build/icon.ico');
}

// Step 4 — macOS tray icon (menu bar). Must read at 16×16; we ship 32×32
// (1×) and 64×64 (2× retina). Tray uses the mark as-is — the blue color
// works on both light and dark menu bars.
async function buildTrayIcon(markBuffer) {
  await sharp(markBuffer)
    .resize(32, 32, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(ROOT, 'build/tray-icon.png'));
  await sharp(markBuffer)
    .resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(ROOT, 'build/tray-icon@2x.png'));
  console.log('✓ build/tray-icon.png + @2x');
}

// Step 5 — Dark-mode wordmark for the in-app title bar.
//
// The master logo as delivered has BLACK text on a WHITE canvas, with
// alpha = 255 everywhere (the alpha channel exists but is fully opaque).
// On our dark titlebar that produces (a) invisible black text and
// (b) a white rectangle around the logo. We rebuild the wordmark by
// classifying every pixel into one of three buckets:
//
//   1. Near-white background  → make fully transparent (alpha=0)
//   2. Dark + desaturated text → recolour to off-white, preserve alpha
//                                for anti-aliased edges
//   3. Anything else (the blue mark + AA edges around it) → leave alone
async function buildDarkModeWordmark() {
  const img = sharp(SRC).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;
    const brightness = (r + g + b) / 3;

    if (brightness > 235 && sat < 15) {
      // Near-white background — drop to transparent.
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else if (brightness < 100 && sat < 30) {
      // Dark text — repaint to off-white, keep AA alpha.
      out[i] = 245;
      out[i + 1] = 245;
      out[i + 2] = 245;
      out[i + 3] = a;
    } else if (brightness > 200 && sat < 30) {
      // Light grey AA edges around the white background — taper alpha
      // proportionally so the text edges stay smooth instead of harsh.
      const fade = Math.max(0, Math.min(1, (235 - brightness) / 35 + 0.4));
      out[i] = 245;
      out[i + 1] = 245;
      out[i + 2] = 245;
      out[i + 3] = Math.round(a * fade);
    } else {
      // Mid-tones, AA edges of the blue mark, etc. — leave intact.
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }

  await sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toFile(path.join(ROOT, 'src/assets/echo-iq-wordmark.png'));
  console.log('✓ src/assets/echo-iq-wordmark.png (dark-mode, transparent bg)');
}

(async () => {
  console.log('\nGenerating Echo IQ icons…\n');
  const mark = await extractMark();
  await buildIcns(mark);
  await buildIco(mark);
  await buildTrayIcon(mark);
  await buildDarkModeWordmark();
  console.log('\nDone.\n');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
