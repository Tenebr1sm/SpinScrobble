const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const RECOGNIZER_SCRIPT = path.resolve(__dirname, '..', 'hardware', 'shazam_recognize.py');
const DEFAULT_TIMEOUT_MS = 20000;

function resolvePythonBinary() {
  if (process.env.SHAZAM_PYTHON && fs.existsSync(process.env.SHAZAM_PYTHON)) {
    return process.env.SHAZAM_PYTHON;
  }

  const candidates = [
    path.resolve(__dirname, '..', 'hardware', 'venv', 'bin', 'python'),
    path.resolve(__dirname, '..', 'hardware', 'venv', 'Scripts', 'python.exe'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return process.platform === 'win32' ? 'python' : 'python3';
}

function recognizeWithShazam(filePath) {
  return new Promise((resolve, reject) => {
    const pythonBin = resolvePythonBinary();

    execFile(
      pythonBin,
      [RECOGNIZER_SCRIPT, path.resolve(filePath)],
      {
        timeout: DEFAULT_TIMEOUT_MS,
        maxBuffer: 2 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const trimmedStdout = (stdout || '').trim();
        let parsed = null;

        if (trimmedStdout) {
          const lines = trimmedStdout.split('\n');
          const lastLine = lines[lines.length - 1].trim();
          try {
            parsed = JSON.parse(lastLine);
          } catch {
            // Fall through to error handling below
          }
        }

        if (error) {
          const detail = parsed?.error || (stderr || '').trim() || error.message;
          const wrapped = new Error(detail);
          wrapped.errorType = parsed?.error_type || 'error';
          console.error(`[SHAZAM] Recognition failed for ${filePath}:`, detail);
          return reject(wrapped);
        }

        if (!parsed || parsed.status !== 'success') {
          const detail = parsed?.error || 'Invalid JSON response from Shazam recognizer';
          const wrapped = new Error(detail);
          wrapped.errorType = parsed?.error_type || 'error';
          console.error('[SHAZAM] Unexpected response:', detail);
          return reject(wrapped);
        }

        if (!parsed.result) {
          console.log('[BACKEND] Shazam could not identify this audio sample.');
          return resolve(null);
        }

        return resolve(parsed.result);
      }
    );
  });
}

module.exports = { recognizeWithShazam };
