import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CardDefinition } from '../engine/types';
import {
  buildScanMapFromFiles,
  parseImportedCardFile,
  resolveCardScanUrl,
} from '../engine/catalogUtils';
import { CardVisual } from './CardVisual';

interface ArchiveModalProps {
  open: boolean;
  onClose: () => void;
  catalog: Record<string, CardDefinition>;
  onImportCards: (cards: CardDefinition[]) => void;
  scanMap: Record<string, string>;
  onUpdateScanMap: (nextMap: Record<string, string>) => void;
  linkedFileCount: number;
  onUpdateLinkedFileCount: (count: number) => void;
  showScans: boolean;
  onToggleShowScans: (next: boolean) => void;
}

export const ArchiveModal: React.FC<ArchiveModalProps> = ({
  open,
  onClose,
  catalog,
  onImportCards,
  scanMap,
  onUpdateScanMap,
  linkedFileCount,
  onUpdateLinkedFileCount,
  showScans,
  onToggleShowScans,
}) => {
  const [search, setSearch] = useState('');
  const [scanFilter, setScanFilter] = useState<'all' | 'matched' | 'missing'>('all');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const allCards = useMemo(() => Object.values(catalog), [catalog]);

  const matchedCount = useMemo(
    () => allCards.filter((c) => Boolean(resolveCardScanUrl(c, scanMap))).length,
    [allCards, scanMap]
  );

  const displayScanMap = showScans ? scanMap : {};

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCards
      .filter((c) => {
        const hasScan = Boolean(resolveCardScanUrl(c, scanMap));
        if (scanFilter === 'matched' && !hasScan) return false;
        if (scanFilter === 'missing' && hasScan) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.set.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Put matched scans first when See Scans is active
        if (showScans) {
          const aHas = resolveCardScanUrl(a, scanMap) ? 1 : 0;
          const bHas = resolveCardScanUrl(b, scanMap) ? 1 : 0;
          if (aHas !== bHas) return bHas - aHas;
        }
        return a.code.localeCompare(b.code);
      })
      .slice(0, 120);
  }, [allCards, search, scanFilter, scanMap, showScans]);

  if (!open) return null;

  const handleCardFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = await parseImportedCardFile(file);
      if (parsed.length === 0) {
        setErrorMsg('No valid card rows found in the uploaded file.');
      } else {
        onImportCards(parsed);
        setStatusMsg(
          `Imported and mapped ${parsed.length} cards from "${file.name}".`
        );
      }
    } catch (err) {
      setErrorMsg(
        `Failed to parse "${file.name}": ${err instanceof Error ? err.message : 'Invalid format'}`
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const { scanMap: nextMap, imageCount } = buildScanMapFromFiles(files, scanMap);
    onUpdateScanMap(nextMap);
    onUpdateLinkedFileCount(linkedFileCount + imageCount);
    const nextMatched = allCards.filter((c) => Boolean(resolveCardScanUrl(c, nextMap))).length;
    setStatusMsg(
      showScans
        ? `Indexed ${imageCount} local image file${imageCount !== 1 ? 's' : ''} (${nextMatched} cards matched). Scans are now visible.`
        : `Indexed ${imageCount} local image file${imageCount !== 1 ? 's' : ''} (${nextMatched} cards matched). Enable "See Scans" to display card scans.`
    );
    e.target.value = '';
  };

  const handleClearScans = () => {
    Object.values(scanMap).forEach((url) => URL.revokeObjectURL(url));
    onUpdateScanMap({});
    onUpdateLinkedFileCount(0);
    setStatusMsg('Cleared all linked local scan URLs.');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[88vh] rounded-xl bg-[#111620] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-50">
              Card Archive & Local Scan Importer
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {allCards.length} cards loaded · {matchedCount} matched with local scans ·{' '}
              {allCards.filter((c) => c.scripted).length} fully scripted
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Importer Action Cards */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 border-b border-slate-800 bg-[#0D111A]">
          {/* Excel / JSON Importer */}
          <div className="p-4 rounded-lg bg-[#141A26] border border-slate-700/70 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                Import Card Database (.xlsx / .json)
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Upload an Excel workbook or JSON file. Columns are mapped automatically (name,
                code/id, type, sphere, cost, threat, willpower, attack, defense, HP, engagement,
                quest points, traits, text, shadow text, set).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.json"
                onChange={handleCardFileChange}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Upload .xlsx or .json
              </button>
            </div>
          </div>

          {/* Local Scans Folder Linker */}
          <div className="p-4 rounded-lg bg-[#141A26] border border-slate-700/70 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                Link Local Scans Folder
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Recursively scans subfolders on your computer into browser memory blob URLs.
                Automatically matches images by format like{' '}
                <span className="font-mono-num text-slate-300">001 - Aragorn</span>, code (
                <span className="font-mono-num text-slate-300">01001</span>), ID (
                <span className="font-mono-num text-slate-300">C1</span>), or normalized card name.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                ref={folderInputRef}
                type="file"
                multiple
                webkitdirectory=""
                onChange={handleFolderChange}
                className="hidden"
              />
              <button
                onClick={() => folderInputRef.current?.click()}
                className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                Link Scans Folder
              </button>
              <button
                type="button"
                onClick={() => onToggleShowScans(!showScans)}
                aria-pressed={showScans}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  showScans
                    ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200'
                }`}
              >
                {showScans ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                See Scans: {showScans ? 'ON' : 'OFF'}
              </button>
              {linkedFileCount > 0 && (
                <button
                  onClick={handleClearScans}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-red-950 text-slate-300 hover:text-red-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear ({linkedFileCount})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Feedback Banner */}
        {(statusMsg || errorMsg) && (
          <div
            className={`px-5 py-2.5 text-xs flex items-center gap-2 border-b ${
              errorMsg
                ? 'bg-red-950/50 border-red-800/60 text-red-200'
                : 'bg-emerald-950/40 border-emerald-800/50 text-emerald-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{errorMsg ?? statusMsg}</span>
          </div>
        )}

        {/* Quick Search Browser */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by card name, code (01001), ID (C1), or set..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${allCards.length})` },
                { id: 'matched', label: `Matched Scans (${matchedCount})` },
                { id: 'missing', label: `Missing Scans (${allCards.length - matchedCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setScanFilter(opt.id)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  scanFilter === opt.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Grid Preview */}
        <div className="flex-1 overflow-y-auto thin-scroll p-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
            {filteredCards.map((card) => {
              const hasScan = Boolean(resolveCardScanUrl(card, scanMap));
              return (
                <div key={card.code} className="flex flex-col items-center gap-1.5">
                  <CardVisual def={card} scanMap={displayScanMap} size="sm" />
                  <div className="w-full text-center">
                    <div className="text-[11px] font-medium text-slate-200 truncate">
                      {card.name}
                    </div>
                    <div className="text-[10px] font-mono-num text-slate-400 flex items-center justify-center gap-1">
                      <span>{card.code}</span>
                      <span>·</span>
                      <span
                        className={
                          hasScan
                            ? showScans
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                            : 'text-slate-500'
                        }
                      >
                        {hasScan ? (
                          <span className="inline-flex items-center gap-0.5">
                            <ImageIcon className="w-2.5 h-2.5" /> {showScans ? 'Scan' : 'Scan (Hidden)'}
                          </span>
                        ) : (
                          'Digital'
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {filteredCards.length === 0 && (
            <div className="py-12 text-center text-sm text-slate-400">
              No cards match your filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
