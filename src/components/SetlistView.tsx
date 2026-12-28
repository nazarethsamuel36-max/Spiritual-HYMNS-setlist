import { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSongIndexById } from '../db/Database';
import { SetlistService } from '../services/SetlistService';
import { SearchEngine } from '../utils/SearchEngine';
import { formatSongTitle } from '../utils/SongFormatter';
import { useWorkflowStore } from '../store/workflowStore';
import { ShareService } from '../services/ShareService';
import { shareContent } from '../utils/shareUtils';

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SetlistViewProps {
  setlistId: string;
}



// ─── Song Row ────────────────────────────────────────────────────────────────
function SortableSongItem({ item, setlistId }: { item: any, setlistId: string }) {
  const openSong = useWorkflowStore((s) => s.openSong);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  const rawKey = item.versionDetail?.originalKey || item.detail?.originalKey;
  const hasKey = rawKey && rawKey.trim() !== '' && rawKey.trim() !== '-' && rawKey.trim() !== 'N/A' && rawKey.trim() !== 'NA';
  const keyDisplay = hasKey ? rawKey.trim() : null;
  const genres: string[] = item.detail?.genres && Array.isArray(item.detail.genres) ? item.detail.genres : [];
  const language = item.detail?.language;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      className="group flex items-center py-3 px-2 border-b border-slate-100 bg-slate-50 hover:bg-slate-100 transition-none last:border-b-0"
    >
      {/* Grip */}
      <div {...listeners} className="text-slate-400 group-hover:text-slate-600 transition-colors mr-3 shrink-0 cursor-grab active:cursor-grabbing touch-none">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 8h16M4 16h16" />
        </svg>
      </div>
      {/* Song Number */}
      <span className="w-6 shrink-0 text-sm font-bold text-slate-600 mr-3 text-center">
        {item.refType === 'personal' || item.refType === 'shared' || !item.detail?.songNumber || item.detail.songNumber <= 0 || item.detail.songNumber > 100000
          ? ''
          : item.detail.songNumber}
      </span>

      <button
        onClick={() => openSong(item.songId, 'setlist', item.transpose, setlistId, item.id, item.versionId, item.refType)}
        className="flex-1 text-left min-w-0 flex items-center justify-between outline-none focus:outline-none"
      >
        <div className="flex-1 min-w-0 pr-4">
          <div className="flex items-center justify-between gap-2 py-0.5">
            <span className="font-semibold text-slate-800 text-sm md:text-base leading-normal truncate group-hover:text-slate-900 transition-colors">
              {formatSongTitle(item.versionDetail?.name || item.detail?.title || 'Unknown Song')}
              {item.versionDetail && (
                <span className="ml-2 inline-block align-middle text-[9px] font-black px-1.5 py-0.5 bg-slate-200 text-slate-600 rounded-full">VERSION</span>
              )}
            </span>
            {genres.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                {genres.slice(0, 2).map((genre) => (
                  <span
                    key={genre}
                    className="px-1.5 py-0.5 text-[10px] font-medium bg-[var(--color-genre-badge-bg)] text-[var(--color-genre-badge-text)] rounded"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>
          {(language || keyDisplay) && (
            <div className="flex items-center space-x-1.5 mt-0.5">
              {language && (
                <span className="text-xs font-medium text-slate-500">{language}</span>
              )}
              {language && keyDisplay && (
                <span className="text-slate-300 text-[10px]">•</span>
              )}
              {keyDisplay && (
                <span className="text-xs font-medium text-slate-600">
                  Key: {keyDisplay}
                </span>
              )}
            </div>
          )}
        </div>

        {item.transpose !== 0 && (
          <div className="px-2 py-1 bg-slate-200 text-slate-700 text-[11px] font-bold rounded-md mr-2">
            {item.transpose > 0 ? `+${item.transpose}` : item.transpose}
          </div>
        )}
      </button>

      {/* Delete */}
      <button
        onClick={() => {
          const title = item.versionDetail?.name || item.detail?.title || 'this song';
          if (window.confirm(`Remove "${title}" from this setlist?`)) {
            void SetlistService.removeItemFromSetlist(setlistId, item.id);
          }
        }}
        className="p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-600 rounded-full transition-colors md:opacity-0 group-hover:opacity-100"
        title="Remove from setlist"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

// ─── Marker Row ───────────────────────────────────────────────────────────────
function SortableMarkerItem({ item, setlistId }: { item: any, setlistId: string }) {
  const openMarker = useWorkflowStore((s) => s.openMarker);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      className="group flex items-center py-2.5 px-2 border-b border-[var(--color-brand-soft)] bg-[var(--color-brand-soft)]/60 hover:bg-[var(--color-brand-soft)] transition-none last:border-b-0"
    >
      {/* Grip */}
      <div {...listeners} className="text-[var(--color-brand)]/40 group-hover:text-[var(--color-brand)]/70 transition-colors mr-3 shrink-0 cursor-grab active:cursor-grabbing touch-none">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 8h16M4 16h16" />
        </svg>
      </div>

      <button
        onClick={() => openMarker(item.label || 'Event Marker', setlistId, item.id)}
        className="flex-1 text-left min-w-0 flex items-center space-x-3"
      >
        <div className="w-6 h-6 rounded-full bg-[var(--color-brand)]/20 flex items-center justify-center shrink-0">
          <svg className="w-3.5 h-3.5 text-[var(--color-brand)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        </div>
        <div>
          <div className="text-[9px] font-black text-[var(--color-brand)] uppercase tracking-[0.15em]">Event Marker</div>
          <div className="font-bold text-slate-700 text-sm">{item.label || 'Untitled Marker'}</div>
        </div>
      </button>

      {/* Delete */}
      <button
        onClick={() => {
          const label = item.label || 'this marker';
          if (window.confirm(`Remove marker "${label}" from this setlist?`)) {
            void SetlistService.removeItemFromSetlist(setlistId, item.id);
          }
        }}
        className="p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-600 rounded-full transition-colors md:opacity-0 group-hover:opacity-100"
        title="Remove from setlist"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

// ─── Note Row ─────────────────────────────────────────────────────────────────
function SortableNoteItem({ item, setlistId }: { item: any, setlistId: string }) {
  const openNote = useWorkflowStore((s) => s.openNote);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      className="group flex items-center py-2.5 px-2 border-b border-slate-200 bg-slate-50 hover:bg-slate-100 transition-none last:border-b-0"
    >
      {/* Grip */}
      <div {...listeners} className="text-slate-300 group-hover:text-slate-500 transition-colors mr-3 shrink-0 cursor-grab active:cursor-grabbing touch-none">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 8h16M4 16h16" />
        </svg>
      </div>

      <button
        onClick={() => openNote(item.label || 'Note', item.content || '', setlistId, item.id)}
        className="flex-1 text-left min-w-0 flex items-center space-x-3"
      >
        <div className="w-6 h-6 rounded-full bg-slate-200 flex items-center justify-center shrink-0">
          <svg className="w-3.5 h-3.5 text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        </div>
        <div className="min-w-0">
          <div className="text-[9px] font-black text-slate-500 uppercase tracking-[0.15em]">Note</div>
          <div className="font-bold text-slate-700 text-sm truncate">{item.label || 'Untitled Note'}</div>
        </div>
      </button>

      {/* Delete */}
      <button
        onClick={() => {
          const label = item.label || 'this note';
          if (window.confirm(`Remove note "${label}" from this setlist?`)) {
            void SetlistService.removeItemFromSetlist(setlistId, item.id);
          }
        }}
        className="p-2 text-slate-300 hover:bg-white/60 hover:text-red-500 rounded-full transition-colors md:opacity-0 group-hover:opacity-100"
        title="Remove from setlist"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

// ─── Main SetlistView ─────────────────────────────────────────────────────────
export function SetlistView({ setlistId }: SetlistViewProps) {
  const [search, setSearch] = useState('');
  const [addingMarker, setAddingMarker] = useState(false);
  const [markerLabel, setMarkerLabel] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [noteLabel, setNoteLabel] = useState('');
  const [isSharing, setIsSharing] = useState(false);
  const [shareModalUrl, setShareModalUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const closeSetlist = useWorkflowStore((s) => s.closeSetlist);
  const showSharingUi = false;

  useEffect(() => {
    if (!showSharingUi) return;
    import('../utils/turnstile').then(({ prewarmTurnstileToken }) => {
      void prewarmTurnstileToken('share');
    }).catch(() => {});
  }, [showSharingUi]);

  const setlist = useLiveQuery(async () => {
    const local = await db.setlists.get(setlistId);
    if (local) return local;
    return await db.sharedSetlists.get(setlistId);
  }, [setlistId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Enrich all items with song details where applicable, omitting any deleted/unresolvable songs
  const enrichedItems = useLiveQuery(async () => {
    if (!setlist) return [];
    const items = [];
    for (const item of setlist.songs) {
      if (!item.type || item.type === 'song') {
        if (item.versionId) {
          const version = await db.versions.get(item.versionId);
          const detail = await getSongIndexById(item.songId!);
          // Only show if the song actually exists
          if (detail || version) {
            items.push({ ...item, detail: detail ?? null, versionDetail: version ?? null });
          }
        } else {
          const detail = await getSongIndexById(item.songId!);
          // Only show if the song actually exists
          if (detail) {
            items.push({ ...item, detail });
          }
        }
      } else {
        items.push({ ...item });
      }
    }
    return items.sort((a, b) => a.order - b.order);
  }, [setlist]);

  const searchResults = useLiveQuery(async () => {
    if (!search.trim()) return [];
    const librarySongs = await db.songIndex.toArray();
    const personalSongs = await db.personalSongs.toArray();
    
    // Convert personal songs to SongIndex format for search
    const personalSongsIndex = personalSongs.map(song => ({
      id: song.id,
      songNumber: song.songNumber,
      title: song.title,
      artist: song.artist,
      language: song.language,
      originalKey: song.originalKey,
      hashtags: song.hashtags,
      searchTokens: song.title.toLowerCase(),
      isPersonal: true // Flag to distinguish
    }));

    const allSongs = [...librarySongs, ...personalSongsIndex];
    return SearchEngine.search(allSongs, search);
  }, [search]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = enrichedItems?.findIndex(s => s.id === active.id) ?? -1;
      const newIndex = enrichedItems?.findIndex(s => s.id === over.id) ?? -1;
      if (oldIndex !== -1 && newIndex !== -1) {
        SetlistService.reorderItems(setlistId, oldIndex, newIndex);
      }
    }
  }

  async function handleAddMarker() {
    const label = markerLabel.trim() || 'Service Event';
    await SetlistService.addMarkerToSetlist(setlistId, label);
    setMarkerLabel('');
    setAddingMarker(false);
  }

  async function handleAddNote() {
    const label = noteLabel.trim() || 'Note';
    await SetlistService.addNoteToSetlist(setlistId, label, '');
    setNoteLabel('');
    setAddingNote(false);
  }

  if (!setlist) return null;

  const itemCount = enrichedItems?.length ?? 0;

  return (
    <div className="w-full animate-in fade-in slide-in-from-right-4 duration-300">

      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={closeSetlist}
            className="flex items-center justify-center w-9 h-9 shrink-0 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-all active:scale-95"
            aria-label="Back to Setlists"
            title="Back to Setlists"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tighter uppercase truncate">{setlist.title}</h2>
        </div>

        {showSharingUi && (
          <button
            onClick={async () => {
              if (isSharing) return;
              setIsSharing(true);
              try {
                const link = await ShareService.shareSetlist(setlist);
                const url = `${window.location.origin}/s/${encodeURIComponent(link.slug)}`;
                const result = await shareContent({
                  title: setlist.title,
                  text: `Worship Setlist: ${setlist.title}`,
                  url,
                });
                if (result === 'need-user-gesture' || result === 'copied') {
                  setShareModalUrl(url);
                  setCopied(result === 'copied');
                }
              } catch (e: unknown) {
                console.error(e);
                if (e instanceof Error && e.name === 'ShareError' && 'title' in e) {
                  alert(`${(e as { title: string }).title}\n\n${e.message}`);
                } else {
                  alert('Failed to share setlist: ' + (e instanceof Error ? e.message : String(e)));
                }
              } finally {
                setIsSharing(false);
              }
            }}
            disabled={isSharing}
            className="flex items-center justify-center w-9 h-9 shrink-0 rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-75 transition-all shadow-md active:scale-95"
            title="Share Setlist"
            aria-label="Share Setlist"
          >
            {isSharing ? (
              <svg className="w-4 h-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
              </svg>
            )}
          </button>
        )}
      </div>

      {/* Add Song Search */}
      <div className="relative mb-4">
        <input
          type="text"
          placeholder="Search songs to add..."
          className="w-full pl-11 pr-4 py-3.5 rounded-xl border-2 border-slate-100 bg-slate-50/50 focus:outline-none focus:border-[var(--color-brand)] focus:bg-[var(--color-surface)] transition-all text-sm font-bold text-[var(--color-text)]"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <svg className="w-5 h-5 absolute left-3.5 top-3.5 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" /></svg>

        {search.trim() && (
          <div className="absolute top-full left-0 right-0 mt-2 bg-[var(--color-surface)] rounded-xl shadow-2xl border border-slate-200 z-[100] max-h-72 overflow-y-auto">
            {searchResults?.map((song) => (
              <button
                key={song.id}
                onClick={async () => {
                  await SetlistService.addSongToSetlist(setlistId, song.id, 0, song.isPersonal ? 'personal' : 'official');
                  setSearch('');
                }}
                className={`w-full flex items-center justify-between p-4 hover:bg-[var(--color-brand-soft)] transition-colors border-b border-slate-50 last:border-0 ${song.isPersonal ? 'border-l-4 border-l-[#3B2F2E]' : ''}`}
              >
                <div className="flex items-center space-x-3 text-left">
                  <span className="text-[10px] font-black text-slate-400 bg-slate-50 px-2 py-1 rounded">
                    {song.isPersonal || !song.songNumber || song.songNumber <= 0 || song.songNumber > 100000 ? '—' : song.songNumber}
                  </span>
                  <div className="font-bold text-slate-800 text-sm">{song.title}</div>
                  {song.isPersonal && (
                    <span className="text-[9px] font-bold px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">PERSONAL</span>
                  )}
                </div>
                <div className="text-[var(--color-brand)] font-black text-[10px] uppercase">Add</div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Add Marker / Note Buttons */}
      <div className="flex space-x-2 mb-8">
        {!addingMarker ? (
          <button
            onClick={() => { setAddingMarker(true); setAddingNote(false); }}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-lg border border-[var(--color-brand)]/30 bg-[var(--color-brand-soft)] hover:bg-[var(--color-brand-soft)]/80 text-[var(--color-brand)] text-[10px] font-black uppercase tracking-widest transition-all"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
            <span>Event Marker</span>
          </button>
        ) : (
          <div className="flex items-center space-x-2 flex-1">
            <input
              autoFocus
              type="text"
              placeholder="Marker name (e.g. Sermon, Prayer)..."
              className="flex-1 pl-3 pr-2 py-2 rounded-lg border-2 border-[var(--color-brand)]/40 bg-[var(--color-surface)] focus:outline-none focus:border-[var(--color-brand)] text-sm font-medium"
              value={markerLabel}
              onChange={(e) => setMarkerLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddMarker(); if (e.key === 'Escape') setAddingMarker(false); }}
            />
            <button onClick={handleAddMarker} className="bg-[var(--color-brand)] text-[var(--color-on-inverse)] px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider">Add</button>
            <button onClick={() => setAddingMarker(false)} className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors" aria-label="Cancel" title="Cancel">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        )}

        {!addingNote && !addingMarker && (
          <button
            onClick={() => { setAddingNote(true); setAddingMarker(false); }}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[10px] font-black uppercase tracking-widest transition-all"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
            <span>Add Note</span>
          </button>
        )}

        {addingNote && (
          <div className="flex items-center space-x-2 flex-1">
            <input
              autoFocus
              type="text"
              placeholder="Note title (e.g. Announcements)..."
              className="flex-1 pl-3 pr-2 py-2 rounded-lg border-2 border-slate-200 bg-[var(--color-surface)] focus:outline-none focus:border-slate-400 text-sm font-medium"
              value={noteLabel}
              onChange={(e) => setNoteLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddNote(); if (e.key === 'Escape') setAddingNote(false); }}
            />
            <button onClick={handleAddNote} className="bg-slate-800 text-white px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider">Add</button>
            <button onClick={() => setAddingNote(false)} className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors" aria-label="Cancel" title="Cancel">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        )}
      </div>

      {/* Sortable Sequence */}
      <div className="space-y-1">

        {itemCount === 0 ? (
          <div className="p-16 text-center text-slate-300 bg-slate-50 rounded-2xl border border-slate-100 italic text-sm">
            Empty setlist. Search songs or add markers above.
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={enrichedItems?.map(s => s.id) ?? []} strategy={verticalListSortingStrategy}>
              {enrichedItems?.map((item) => {
                if (!item.type || item.type === 'song') {
                  return <SortableSongItem key={item.id} item={item} setlistId={setlistId} />;
                }
                if (item.type === 'marker') {
                  return <SortableMarkerItem key={item.id} item={item} setlistId={setlistId} />;
                }
                if (item.type === 'note') {
                  return <SortableNoteItem key={item.id} item={item} setlistId={setlistId} />;
                }
                return null;
              })}
            </SortableContext>
          </DndContext>
        )}
      </div>
      <div className="h-20"></div>

      {/* Share Popup Modal */}
      {shareModalUrl && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-base">Share Setlist</h3>
              <button
                onClick={() => setShareModalUrl(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-3">
              Anyone with this link can view and import this setlist:
            </p>

            <div className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl my-3">
              <input
                type="text"
                readOnly
                value={shareModalUrl}
                className="bg-transparent text-xs text-slate-700 flex-1 outline-none font-mono truncate"
              />
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareModalUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  } catch (e) {
                    console.error(e);
                  }
                }}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 transition-colors shrink-0"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>

            <div className="flex gap-2">
              {typeof navigator !== 'undefined' && !!navigator.share && (
                <button
                  onClick={async () => {
                    try {
                      await navigator.share({
                        title: setlist.title,
                        text: `Worship Setlist: ${setlist.title}`,
                        url: shareModalUrl,
                      });
                      setShareModalUrl(null);
                    } catch (e: any) {
                      if (e.name !== 'AbortError') {
                        await navigator.clipboard.writeText(shareModalUrl);
                        setCopied(true);
                      }
                    }
                  }}
                  className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                  </svg>
                  Share to Apps
                </button>
              )}
              <button
                onClick={() => setShareModalUrl(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold transition-all active:scale-95"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
