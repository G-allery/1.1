import React from 'react';
import { BookMarked, Download, FolderCog, Monitor, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../types';

interface HeaderProps {
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onOpenPhrases: () => void;
  onOpenCategories: () => void;
  onOpenBackup: () => void;
  onGoHome: () => void;
}

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const THEME_LABEL: Record<ThemeMode, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

export const Header: React.FC<HeaderProps> = ({
  theme,
  onChangeTheme,
  onOpenPhrases,
  onOpenCategories,
  onOpenBackup,
  onGoHome,
}) => {
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <button
          type="button"
          className="brand"
          onClick={onGoHome}
          title="Return to Dashboard"
        >
          <span className="brand-mark">1/1</span>
          <span>1/1 Messages</span>
        </button>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenPhrases}
            title="Saved Phrases Library"
          >
            <BookMarked size={15} />
            <span>Phrases</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenCategories}
            title="Manage Categories"
          >
            <FolderCog size={15} />
            <span className="hide-xs">Categories</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenBackup}
            title="Transfer Devices & Backup"
          >
            <Download size={15} />
            <span>
              Sync<span className="hide-xs"> &amp; Backup</span>
            </span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onChangeTheme(NEXT_THEME[theme])}
            title={`Theme: ${THEME_LABEL[theme]} (click to switch)`}
            aria-label={`Theme: ${THEME_LABEL[theme]}`}
          >
            <ThemeIcon size={15} />
            <span>{THEME_LABEL[theme]}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
