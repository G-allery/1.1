import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileArchive,
  FileText,
  Link2,
  Share2,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type { BackupPayload, Person } from '../types';
import {
  exportBulkCombinedTxt,
  exportBulkZipTxt,
  validateBackupData,
} from '../utils/backup';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  buildSyncLink,
  canShareFilesInBrowser,
  decodeSyncCode,
  encodeSyncCode,
  shareBackupFile,
} from '../utils/syncCode';
import { formatDateTime } from '../utils/textStats';

interface BackupModalProps {
  open: boolean;
  people: Person[];
  buildCurrentPayload: () => BackupPayload;
  initialPendingPayload?: BackupPayload | null;
  initialError?: string;
  onClose: () => void;
  onExportJson: () => void;
  onImportMerge: (payload: BackupPayload) => Promise<void>;
  onImportReplace: (payload: BackupPayload) => Promise<void>;
  onNotify: (type: 'info' | 'success' | 'error', message: string) => void;
}

const SAFE_URL_LENGTH = 16000;

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  people,
  buildCurrentPayload,
  initialPendingPayload = null,
  initialError = '',
  onClose,
  onExportJson,
  onImportMerge,
  onImportReplace,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingPayload, setPendingPayload] = useState<BackupPayload | null>(initialPendingPayload);
  const [parseError, setParseError] = useState<string>(initialError);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const [includeHistoryInSync, setIncludeHistoryInSync] = useState(true);
  const [syncInput, setSyncInput] = useState('');
  const [manualSyncOutput, setManualSyncOutput] = useState<{ label: string; value: string } | null>(
    null
  );
  const [linkLengthWarning, setLinkLengthWarning] = useState('');

  const supportsFileShare = canShareFilesInBrowser();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError('');
    setPendingPayload(null);
    setConfirmReplace(false);

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const validation = validateBackupData(parsed);
      if (!validation.ok) {
        setParseError(validation.error);
        return;
      }
      setPendingPayload(validation.payload);
    } catch {
      setParseError('Could not read file. Make sure it is a valid UTF-8 JSON workspace file.');
    }
  };

  const handleCopySyncLink = async () => {
    setBusy(true);
    setLinkLengthWarning('');
    setManualSyncOutput(null);
    try {
      const payload = buildCurrentPayload();
      const code = await encodeSyncCode(payload, { includeHistory: includeHistoryInSync });
      const link = buildSyncLink(code);
      if (link.length > SAFE_URL_LENGTH) {
        setLinkLengthWarning(
          `This link is ${link.length.toLocaleString()} characters, which some chat apps may truncate. Uncheck "Include message history", or use "Copy Sync Code" / "Save File (.json)" instead.`
        );
      }
      const res = await copyTextToClipboard(link);
      if (res.ok) {
        onNotify('success', 'Sync Link copied! Open it on your other device to continue.');
      } else {
        setManualSyncOutput({ label: 'Sync Link (copy manually)', value: link });
      }
    } catch {
      onNotify('error', 'Failed to generate Sync Link.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopySyncCode = async () => {
    setBusy(true);
    setLinkLengthWarning('');
    setManualSyncOutput(null);
    try {
      const payload = buildCurrentPayload();
      const code = await encodeSyncCode(payload, { includeHistory: includeHistoryInSync });
      const res = await copyTextToClipboard(code);
      if (res.ok) {
        onNotify('success', 'Sync Code copied! Paste it on your other device.');
      } else {
        setManualSyncOutput({ label: 'Sync Code (copy manually)', value: code });
      }
    } catch {
      onNotify('error', 'Failed to generate Sync Code.');
    } finally {
      setBusy(false);
    }
  };

  const handleShareFile = async () => {
    setBusy(true);
    try {
      const payload = buildCurrentPayload();
      const result = await shareBackupFile(payload);
      if (result === 'shared') {
        onNotify('success', 'Workspace file shared.');
      } else if (result === 'unsupported') {
        onExportJson();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFromSyncInput = async () => {
    setParseError('');
    setPendingPayload(null);
    setConfirmReplace(false);
    setBusy(true);
    try {
      const res = await decodeSyncCode(syncInput);
      if (!res.ok) {
        setParseError(res.error);
        return;
      }
      setPendingPayload(res.payload);
      setSyncInput('');
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async () => {
    if (!pendingPayload) return;
    setBusy(true);
    try {
      await onImportMerge(pendingPayload);
      setPendingPayload(null);
    } finally {
      setBusy(false);
    }
  };

  const handleReplace = async () => {
    if (!pendingPayload) return;
    setBusy(true);
    try {
      await onImportReplace(pendingPayload);
      setPendingPayload(null);
      setConfirmReplace(false);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkZip = async () => {
    if (people.length === 0) {
      onNotify('info', 'Add at least one person before exporting.');
      return;
    }
    try {
      const count = await exportBulkZipTxt(people);
      onNotify('success', `Exported ${count} message file(s) in ZIP archive.`);
    } catch {
      onNotify('error', 'Failed to generate ZIP archive.');
    }
  };

  const handleBulkCombined = () => {
    if (people.length === 0) {
      onNotify('info', 'Add at least one person before exporting.');
      return;
    }
    try {
      const count = exportBulkCombinedTxt(people);
      onNotify('success', `Exported ${count} message(s) into combined TXT file.`);
    } catch {
      onNotify('error', 'Failed to export combined TXT file.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
      onClick={onClose}
    >
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="backup-modal-title" className="modal-title">
            Transfer Devices &amp; Backup
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Pending Import Confirmation (from File, Sync Link, or Sync Code) */}
          {parseError && (
            <div className="error-box" role="alert">
              {parseError}
            </div>
          )}

          {pendingPayload && (
            <div
              className="warning-box"
              style={{
                borderColor: 'var(--text-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
              }}
            >
              <div style={{ fontWeight: 600 }}>
                Workspace Ready to Load ({formatDateTime(pendingPayload.exportedAt)})
              </div>
              <div className="muted-text">
                Contains: {pendingPayload.people.length} people,{' '}
                {pendingPayload.categories.length} categories,{' '}
                {pendingPayload.phrases.length} saved phrases,{' '}
                {pendingPayload.history.length} history versions.
              </div>

              {confirmReplace ? (
                <div className="error-box">
                  <div style={{ fontWeight: 600, marginBottom: '0.4rem' }}>
                    Confirm Replace All Data
                  </div>
                  <p style={{ margin: '0 0 0.65rem 0' }}>
                    This will permanently replace all current people, messages, notes, and history
                    on this device with the incoming workspace.
                  </p>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setConfirmReplace(false)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={handleReplace}
                      disabled={busy}
                    >
                      Yes, Replace Everything
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleMerge}
                    disabled={busy}
                  >
                    Merge (Keep Existing &amp; Add New)
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setConfirmReplace(true)}
                    disabled={busy}
                  >
                    Replace All Existing Data
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPendingPayload(null)}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Continue on Another Device (No Database) */}
          <section
            style={{
              padding: '0.9rem',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-page)',
            }}
          >
            <h3
              style={{
                margin: '0 0 0.3rem 0',
                fontSize: '0.95rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <Smartphone size={15} />
              <span>Continue on Another Device (No Database)</span>
            </h3>
            <p className="muted-text" style={{ margin: '0 0 0.75rem 0' }}>
              Everything stays private on your devices. Send a Sync Link, Sync Code, or Workspace
              File to your phone or laptop and open it there to continue writing.
            </p>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                fontSize: '0.84rem',
                marginBottom: '0.7rem',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                className="checkbox"
                checked={includeHistoryInSync}
                onChange={(e) => setIncludeHistoryInSync(e.target.checked)}
              />
              <span>Include editing history in Sync Link / Code (uncheck for shorter links)</span>
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleCopySyncLink()}
                disabled={busy}
              >
                <Link2 size={15} />
                <span>Copy Sync Link</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleCopySyncCode()}
                disabled={busy}
              >
                <Copy size={15} />
                <span>Copy Sync Code</span>
              </button>
              {supportsFileShare && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleShareFile()}
                  disabled={busy}
                >
                  <Share2 size={15} />
                  <span>Share File</span>
                </button>
              )}
            </div>

            {linkLengthWarning && (
              <div className="warning-box" style={{ marginTop: '0.7rem' }}>
                {linkLengthWarning}
              </div>
            )}

            {manualSyncOutput && (
              <div style={{ marginTop: '0.7rem' }}>
                <div className="muted-text" style={{ marginBottom: '0.25rem' }}>
                  {manualSyncOutput.label}
                </div>
                <textarea
                  className="textarea"
                  rows={3}
                  readOnly
                  value={manualSyncOutput.value}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}

            <div className="divider" />

            <label
              htmlFor="paste-sync-code"
              style={{ display: 'block', fontSize: '0.84rem', fontWeight: 500, marginBottom: '0.35rem' }}
            >
              Open from another device (paste Sync Link or Sync Code)
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <textarea
                id="paste-sync-code"
                className="textarea"
                rows={2}
                style={{ flex: '1 1 260px', fontSize: '0.84rem' }}
                placeholder="Paste Sync Link (#sync=...) or Sync Code (11M1G...) here..."
                value={syncInput}
                onChange={(e) => setSyncInput(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={!syncInput.trim() || busy}
                onClick={() => void handleLoadFromSyncInput()}
              >
                Load
              </button>
            </div>
          </section>

          {/* Save / Open Workspace File (.json) */}
          <section
            style={{
              padding: '0.9rem',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-page)',
            }}
          >
            <h3 style={{ margin: '0 0 0.3rem 0', fontSize: '0.95rem' }}>
              Workspace File (.json)
            </h3>
            <p className="muted-text" style={{ margin: '0 0 0.75rem 0' }}>
              Save a single portable file (including all people, messages, private notes,
              categories, tags, favorites, history, phrases, and settings) and open it on any
              device.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button type="button" className="btn" onClick={onExportJson}>
                <Download size={15} />
                <span>Save Workspace File (.json)</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Open Workspace File (.json)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileSelect}
                style={{ display: 'none' }}
              />
            </div>
          </section>

          {/* TXT Exports */}
          <section
            style={{
              padding: '0.9rem',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-page)',
            }}
          >
            <h3 style={{ margin: '0 0 0.3rem 0', fontSize: '0.95rem' }}>
              Bulk Message Export (UTF-8 TXT)
            </h3>
            <p className="muted-text" style={{ margin: '0 0 0.75rem 0' }}>
              Export all {people.length} people&apos;s messages in UTF-8 encoding (Arabic and
              English supported). Private notes are never included.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button type="button" className="btn" onClick={handleBulkZip}>
                <FileArchive size={15} />
                <span>Separate TXT Files (.zip)</span>
              </button>
              <button type="button" className="btn" onClick={handleBulkCombined}>
                <FileText size={15} />
                <span>Combined File (.txt)</span>
              </button>
            </div>
          </section>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
