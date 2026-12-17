import type { BackupPayload } from '../types';
import { type BackupValidationResult, validateBackupData } from './backup';

const GZIP_PREFIX = '11M1G.';
const RAW_PREFIX = '11M1R.';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gzipCompress(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  void writer.write(copy);
  void writer.close();
  const compressedBuffer = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(compressedBuffer);
}

async function gzipDecompress(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  void writer.write(copy);
  void writer.close();
  const decompressedBuffer = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(decompressedBuffer);
}

export async function encodeSyncCode(
  payload: BackupPayload,
  options?: { includeHistory?: boolean }
): Promise<string> {
  const includeHistory = options?.includeHistory ?? true;
  const normalizedPayload: BackupPayload = includeHistory
    ? payload
    : { ...payload, history: [] };

  const json = JSON.stringify(normalizedPayload);
  const utf8Bytes = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const compressed = await gzipCompress(utf8Bytes);
      return GZIP_PREFIX + bytesToBase64Url(compressed);
    } catch {
      // Fallback to raw base64url below
    }
  }

  return RAW_PREFIX + bytesToBase64Url(utf8Bytes);
}

export function extractSyncCodeFromInput(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Check if user pasted a full URL containing #sync=
  const hashIdx = trimmed.indexOf('#sync=');
  if (hashIdx !== -1) {
    return decodeURIComponent(trimmed.slice(hashIdx + '#sync='.length)).trim();
  }

  // Or if raw code starts with #sync=
  if (trimmed.startsWith('#sync=')) {
    return decodeURIComponent(trimmed.slice('#sync='.length)).trim();
  }

  return trimmed;
}

export async function decodeSyncCode(rawInput: string): Promise<BackupValidationResult> {
  const code = extractSyncCodeFromInput(rawInput);
  if (!code) {
    return { ok: false, error: 'Please paste a Sync Code, Sync Link, or JSON backup.' };
  }

  try {
    let jsonText: string;

    if (code.startsWith(GZIP_PREFIX)) {
      if (typeof DecompressionStream === 'undefined') {
        return {
          ok: false,
          error: 'This browser cannot decompress gzip sync codes. Use a .json file instead.',
        };
      }
      const bytes = base64UrlToBytes(code.slice(GZIP_PREFIX.length));
      const decompressed = await gzipDecompress(bytes);
      jsonText = new TextDecoder().decode(decompressed);
    } else if (code.startsWith(RAW_PREFIX)) {
      const bytes = base64UrlToBytes(code.slice(RAW_PREFIX.length));
      jsonText = new TextDecoder().decode(bytes);
    } else if (code.startsWith('{')) {
      jsonText = code;
    } else {
      return {
        ok: false,
        error: 'Unrecognized sync code format. Make sure you copied the complete code or link.',
      };
    }

    const parsed: unknown = JSON.parse(jsonText);
    return validateBackupData(parsed);
  } catch {
    return {
      ok: false,
      error: 'Could not decode sync data. Check that the full sync code or link was pasted.',
    };
  }
}

export function buildSyncLink(syncCode: string): string {
  if (typeof window === 'undefined') return `#sync=${syncCode}`;
  return `${window.location.origin}${window.location.pathname}#sync=${syncCode}`;
}

export function canShareFilesInBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function' || typeof File === 'undefined') {
    return false;
  }
  try {
    const testFile = new File(['{}'], 'test.json', { type: 'application/json' });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}

export async function shareBackupFile(payload: BackupPayload): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canShareFilesInBrowser()) return 'unsupported';
  const json = JSON.stringify(payload, null, 2);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const file = new File([json], `1-1-messages-workspace-${dateStamp}.json`, {
    type: 'application/json',
  });
  try {
    await navigator.share({
      title: '1/1 Messages Workspace',
      text: 'Open this workspace file in 1/1 Messages on another device.',
      files: [file],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
