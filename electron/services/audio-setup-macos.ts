/**
 * macOS Audio Setup — Auto-install BlackHole + configure Multi-Output Device
 *
 * Automates the entire system audio capture setup so users don't need to
 * manually install drivers or configure Audio MIDI Setup.
 *
 * Flow:
 *   1. Check if BlackHole 2ch is installed
 *   2. If not → download + install (requires admin password prompt)
 *   3. Check if Multi-Output Device exists (speakers + BlackHole)
 *   4. If not → create it via AppleScript
 *   5. Set Multi-Output as default system output
 */

import { exec, execSync } from 'child_process';
import { dialog } from 'electron';

export interface AudioSetupStatus {
  blackholeInstalled: boolean;
  multiOutputExists: boolean;
  isConfigured: boolean;
  message: string;
}

/**
 * Check current audio setup status
 */
export async function checkAudioSetup(): Promise<AudioSetupStatus> {
  const blackholeInstalled = isBlackholeInstalled();
  const multiOutputExists = hasMultiOutputDevice();

  const isConfigured = blackholeInstalled && multiOutputExists;

  let message = '';
  if (!blackholeInstalled) {
    message = 'BlackHole audio driver not installed. Required to capture meeting audio.';
  } else if (!multiOutputExists) {
    message = 'BlackHole installed but Multi-Output Device not configured.';
  } else {
    message = 'Audio capture is fully configured.';
  }

  console.log(`[AudioSetup] Status: blackhole=${blackholeInstalled}, multiOutput=${multiOutputExists}, configured=${isConfigured}`);
  return { blackholeInstalled, multiOutputExists, isConfigured, message };
}

/**
 * Check if BlackHole 2ch is installed by looking for its audio device
 */
function isBlackholeInstalled(): boolean {
  try {
    const output = execSync(
      'system_profiler SPAudioDataType 2>/dev/null',
      { encoding: 'utf-8', timeout: 5000 }
    );
    return output.toLowerCase().includes('blackhole');
  } catch {
    return false;
  }
}

/**
 * Check if a Multi-Output Device exists
 */
function hasMultiOutputDevice(): boolean {
  try {
    const output = execSync(
      'system_profiler SPAudioDataType 2>/dev/null',
      { encoding: 'utf-8', timeout: 5000 }
    );
    return output.toLowerCase().includes('multi-output');
  } catch {
    return false;
  }
}

/**
 * Install BlackHole 2ch
 *
 * Strategy:
 *   1. Try brew (if available and working)
 *   2. Fallback: build and install from source using the install script
 *   3. Fallback: open the download page for manual install
 */
export async function installBlackhole(): Promise<boolean> {
  console.log('[AudioSetup] Installing BlackHole 2ch...');

  // Try brew first
  const brewResult = await tryBrewInstall();
  if (brewResult) return true;

  // Try building from source (uses Apple's AudioDriverKit)
  const sourceResult = await tryInstallFromSource();
  if (sourceResult) return true;

  // Last resort: open download page
  console.log('[AudioSetup] All automatic methods failed — opening download page');
  const { shell } = await import('electron');
  shell.openExternal('https://existential.audio/blackhole/');

  return false;
}

async function tryBrewInstall(): Promise<boolean> {
  return new Promise((resolve) => {
    console.log('[AudioSetup] Trying brew install...');
    const script = `osascript -e 'do shell script "brew install --cask blackhole-2ch 2>&1" with administrator privileges'`;

    exec(script, { timeout: 120000 }, (error, stdout) => {
      if (error) {
        console.warn('[AudioSetup] Brew install failed:', error.message);
        resolve(false);
        return;
      }
      console.log('[AudioSetup] Brew install succeeded:', stdout);
      resolve(true);
    });
  });
}

async function tryInstallFromSource(): Promise<boolean> {
  return new Promise((resolve) => {
    console.log('[AudioSetup] Trying to install from source...');

    // Clone and build BlackHole
    const commands = [
      'cd /tmp',
      'rm -rf BlackHole',
      'git clone https://github.com/ExistentialAudio/BlackHole.git',
      'cd BlackHole',
      // The install script builds and installs the driver
      'bash installationscript.sh',
    ].join(' && ');

    const script = `osascript -e 'do shell script "${commands}" with administrator privileges'`;

    exec(script, { timeout: 180000 }, (error, stdout) => {
      if (error) {
        console.warn('[AudioSetup] Source install failed:', error.message);
        resolve(false);
        return;
      }
      console.log('[AudioSetup] Source install succeeded');
      resolve(true);
    });
  });
}

/**
 * Create a Multi-Output Device (speakers + BlackHole) via AppleScript
 * This automates what users would do manually in Audio MIDI Setup
 */
export async function createMultiOutputDevice(): Promise<boolean> {
  console.log('[AudioSetup] Creating Multi-Output Device...');

  return new Promise((resolve) => {
    // AppleScript to create Multi-Output Device via Audio MIDI Setup
    const script = `
      osascript <<'APPLESCRIPT'
        tell application "Audio MIDI Setup"
          activate
          delay 1
        end tell

        tell application "System Events"
          tell process "Audio MIDI Setup"
            -- Click the "+" button to add a new device
            click button 1 of window 1 whose description is "add"
            delay 0.5

            -- Select "Create Multi-Output Device" from the popup menu
            click menu item "Create Multi-Output Device" of menu 1 of button 1 of window 1 whose description is "add"
            delay 1
          end tell
        end tell
      APPLESCRIPT
    `;

    exec(script, { timeout: 30000 }, (error) => {
      if (error) {
        console.error('[AudioSetup] Failed to create Multi-Output Device:', error.message);
        console.log('[AudioSetup] User will need to create it manually in Audio MIDI Setup');
        resolve(false);
        return;
      }

      console.log('[AudioSetup] Multi-Output Device created — user should check Audio MIDI Setup');
      resolve(true);
    });
  });
}

/**
 * Show a dialog explaining the setup process
 */
export async function showSetupDialog(): Promise<'install' | 'skip' | 'manual'> {
  const result = await dialog.showMessageBox({
    type: 'info',
    title: 'Audio Setup Required',
    message: 'Echo IQ needs to capture system audio to hear what your client says on Zoom/Teams/Meet.',
    detail:
      'This requires installing BlackHole (a free, open-source virtual audio driver).\n\n' +
      'The app will:\n' +
      '1. Install BlackHole 2ch (requires admin password)\n' +
      '2. Create a Multi-Output Device automatically\n' +
      '3. You may need to reboot once after setup\n\n' +
      'Your regular audio will continue to work normally.',
    buttons: ['Install Now', 'Set Up Manually', 'Skip for Now'],
    defaultId: 0,
    cancelId: 2,
  });

  return ['install', 'manual', 'skip'][result.response] as 'install' | 'manual' | 'skip';
}

/**
 * Show instructions for manual setup
 */
export async function showManualSetupDialog(): Promise<void> {
  await dialog.showMessageBox({
    type: 'info',
    title: 'Manual Audio Setup',
    message: 'How to set up system audio capture:',
    detail:
      '1. Install BlackHole 2ch:\n' +
      '   brew install --cask blackhole-2ch\n\n' +
      '2. Open Audio MIDI Setup (Spotlight → "Audio MIDI Setup")\n\n' +
      '3. Click "+" → Create Multi-Output Device\n\n' +
      '4. Check both: "Built-in Output" + "BlackHole 2ch"\n\n' +
      '5. In System Settings → Sound → Output:\n' +
      '   Select the Multi-Output Device\n\n' +
      '6. In Echo IQ, select "BlackHole 2ch" as the audio device\n\n' +
      '7. Reboot if BlackHole doesn\'t appear as a device',
    buttons: ['OK'],
  });
}

/**
 * Run the full auto-setup flow
 */
export async function runAutoSetup(): Promise<boolean> {
  const status = await checkAudioSetup();

  if (status.isConfigured) {
    console.log('[AudioSetup] Already configured — nothing to do');
    return true;
  }

  const choice = await showSetupDialog();

  if (choice === 'skip') {
    return false;
  }

  if (choice === 'manual') {
    await showManualSetupDialog();
    return false;
  }

  // Auto-install
  if (!status.blackholeInstalled) {
    const installed = await installBlackhole();
    if (!installed) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'Manual Setup Needed',
        message: 'Please install BlackHole from their website.',
        detail:
          'A browser window has been opened to existential.audio/blackhole\n\n' +
          '1. Download "BlackHole 2ch" from the website\n' +
          '2. Run the installer (.pkg file)\n' +
          '3. Reboot your Mac\n' +
          '4. Launch Echo IQ again\n\n' +
          'The app will auto-detect BlackHole after reboot.',
        buttons: ['OK'],
      });
      return false;
    }

    // Prompt reboot
    const rebootResult = await dialog.showMessageBox({
      type: 'info',
      title: 'Reboot Required',
      message: 'BlackHole was installed successfully.',
      detail: 'A reboot is required for BlackHole to become available as an audio device.\n\nAfter rebooting, launch Echo IQ again and it will complete the setup.',
      buttons: ['Reboot Now', 'Reboot Later'],
      defaultId: 0,
    });

    if (rebootResult.response === 0) {
      exec('osascript -e \'tell application "System Events" to restart\'');
    }

    return false;
  }

  // BlackHole is installed but Multi-Output not configured
  if (!status.multiOutputExists) {
    const created = await createMultiOutputDevice();
    if (!created) {
      await showManualSetupDialog();
      return false;
    }
  }

  return true;
}
