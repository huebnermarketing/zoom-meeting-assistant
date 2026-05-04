/**
 * electron-builder afterPack hook — ad-hoc signs the macOS .app bundle
 * after packaging but before the DMG is built.
 *
 * Why this exists:
 *   - electron-builder skips signing when no Apple Developer cert is set up
 *     (we don't have one). The unsigned .app then triggers macOS's
 *     "damaged" Gatekeeper error on Apple Silicon at install time.
 *   - Ad-hoc signing (`codesign --sign -`) satisfies Gatekeeper's
 *     signature-presence check without needing a paid certificate.
 *   - Signing must happen on the .app BEFORE the DMG wraps it. Doing it
 *     post-DMG would mean tearing apart and recreating the DMG and losing
 *     electron-builder's polished window layout (icon + Applications link).
 *
 * Effect on the user:
 *   First-launch Gatekeeper warning becomes a normal "unidentified developer"
 *   prompt (right-click → Open) instead of a hard "damaged" block.
 */

const { execSync } = require('child_process');

exports.default = async function afterPack(context) {
  // Only sign macOS builds — Windows uses signtool via electron-builder.
  if (context.electronPlatformName !== 'darwin') return;

  const appPath = `${context.appOutDir}/${context.packager.appInfo.productFilename}.app`;
  console.log(`\n[afterPack] Ad-hoc signing: ${appPath}`);

  try {
    execSync(`codesign --force --deep --sign - "${appPath}"`, {
      stdio: 'inherit',
    });
    execSync(`codesign --verify --deep --strict "${appPath}"`, {
      stdio: 'inherit',
    });
    console.log('[afterPack] ✓ Ad-hoc signed and verified\n');
  } catch (err) {
    console.error('[afterPack] ✗ Signing failed:', err.message);
    throw err;
  }
};
