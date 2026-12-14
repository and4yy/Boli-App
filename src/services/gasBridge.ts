/**
 * Bridge utilities for running Boli inside Google Apps Script (HtmlService).
 * When hosted outside Apps Script (e.g. Vercel / AI Studio), isGasRuntime() returns false.
 */

export function isGasRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const g = (window as any).google;
  return Boolean(g && g.script && g.script.run);
}

export function gasRun<T = any>(fnName: string, ...args: any[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const runner = (window as any)?.google?.script?.run;
    if (!runner) {
      reject(new Error('Google Apps Script runtime is not available.'));
      return;
    }
    const call = runner
      .withSuccessHandler((res: T) => resolve(res))
      .withFailureHandler((err: any) => {
        const message =
          (err && typeof err === 'object' && err.message) ||
          (typeof err === 'string' ? err : 'Apps Script request failed.');
        reject(new Error(message));
      });

    if (typeof call[fnName] !== 'function') {
      reject(new Error(`Apps Script endpoint "${fnName}" is not defined.`));
      return;
    }
    call[fnName](...args);
  });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
