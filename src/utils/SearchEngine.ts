import MiniSearch from 'minisearch';
import type { SongIndex, SongDetail } from '../db/Database';
import { buildSearchDocuments, type SearchDocument } from './SearchDocumentBuilder';
import { buildLyricsDocuments, type LyricsDocument } from './LyricsDocumentBuilder';
import { SearchRanker } from './SearchRanker';

import { canonicalizeForIndex, canonicalizeQuery } from '../search/HindiMarathiDictionary';
import { toPhoneticSkeleton } from '../search/PhoneticNormalizer';

/**
 * Normalize a user search query without destructive Levenshtein rewriting:
 * 1. Lowercase and strip edge punctuation
 * 2. Map exact romanization variants to canonical form
 */
function normalizeSearchQuery(query: string): string {
  return canonicalizeForIndex(query);
}



export class SearchEngine {
  // Title Search Index (existing)
  private static titleMiniSearch = new MiniSearch<SearchDocument>({
    fields: ['transliteratedTitle', 'artistSearch', 'songNumber', 'phoneticTitle'],
    storeFields: ['id', 'title', 'artist', 'songNumber', 'language', 'transliteratedTitle', 'genres'],
    searchOptions: {
      boost: { transliteratedTitle: 3, songNumber: 5, artistSearch: 1.2, phoneticTitle: 0.8 },
      fuzzy: 0.2,
      prefix: true
    }
  });

  // Lyrics Search Index (new)
  private static lyricsMiniSearch = new MiniSearch<LyricsDocument>({
    fields: ['lyricsSearch', 'phoneticSearch'],
    storeFields: ['id', 'songNumber', 'title', 'language'],
    searchOptions: {
      boost: { lyricsSearch: 2, phoneticSearch: 0.6 },
      // Use AND so ALL words must be present — prevents false positives from common words.
      // Fuzzy and prefix are kept for single-word typed queries but overridden for long phrases.
      combineWith: 'AND',
      fuzzy: 0.2,
      prefix: true
    }
  });

  private static isTitleIndexed = false;
  private static isLyricsIndexed = false;
  private static lastTitleSignature = '';
  private static lastLyricsSignature = '';
  private static searchDocCache: Map<number, SearchDocument> = new Map();
  private static lyricsDocCache: Map<number, LyricsDocument> = new Map();

  private static computeSignature(items: Array<{ id: number; title?: string; updated_at?: string }>): string {
    if (items.length === 0) return '0';
    return `${items.length}:${items[0].id}:${items[items.length - 1].id}`;
  }

  static async indexSongs(songs: SongIndex[], force: boolean = false) {
    const signature = this.computeSignature(songs);
    if (!force && this.isTitleIndexed && this.lastTitleSignature === signature) {
      return;
    }
    console.log('[SearchEngine] indexSongs: Building SearchDocuments for', songs.length, 'songs');
    this.titleMiniSearch.removeAll();
    
    // Build SearchDocuments using SearchDocumentBuilder
    const searchDocuments = await buildSearchDocuments(songs);
    
    // Deduplicate by ID to prevent MiniSearch duplicate key errors (handle string/number mismatches)
    const seen = new Set<string>();
    const unique = searchDocuments.filter(s => {
      const idStr = String(s.id);
      if (seen.has(idStr)) return false;
      seen.add(idStr);
      return true;
    });
    this.titleMiniSearch.addAll(unique);
    this.isTitleIndexed = true;
    this.lastTitleSignature = signature;
    
    // Cache SearchDocuments for reuse during search (avoid rebuilding on every keystroke)
    this.searchDocCache = new Map(unique.map(s => [s.id, s]));
    console.log('[SearchEngine] indexSongs: Cached', this.searchDocCache.size, 'SearchDocuments');
  }

  /**
   * Index lyrics from SongDetail objects
   * This is separate from title indexing and requires full song details
   */
  static async indexLyrics(songs: SongDetail[], force: boolean = false) {
    const signature = this.computeSignature(songs);
    if (!force && this.isLyricsIndexed && this.lastLyricsSignature === signature) {
      return;
    }
    console.log('[SearchEngine] indexLyrics: Building LyricsDocuments for', songs.length, 'songs');
    this.lyricsMiniSearch.removeAll();
    
    // Build LyricsDocuments using LyricsDocumentBuilder
    const lyricsDocuments = buildLyricsDocuments(songs);
    
    // Deduplicate by ID
    const seen = new Set<string>();
    const unique = lyricsDocuments.filter(s => {
      const idStr = String(s.id);
      if (seen.has(idStr)) return false;
      seen.add(idStr);
      return true;
    });
    this.lyricsMiniSearch.addAll(unique);
    this.isLyricsIndexed = true;
    this.lastLyricsSignature = signature;
    
    // Cache LyricsDocuments for snippet extraction
    this.lyricsDocCache = new Map(unique.map(s => [s.id, s]));
    console.log('[SearchEngine] indexLyrics: Cached', this.lyricsDocCache.size, 'LyricsDocuments');
  }

  private static runMiniSearch(normalizedQuery: string, isEnglishOnly: boolean = false): { titleResults: any[]; lyricsResults: any[]; queryWordCount: number } {
    let titleResults: any[] = [];
    try {
      titleResults = this.titleMiniSearch.search(normalizedQuery, {
        fields: ['transliteratedTitle', 'artistSearch', 'songNumber'],
      });
    } catch (err) {
      console.warn('[SearchEngine] Title MiniSearch threw (likely special chars in query):', err);
    }

    let lyricsResults: any[] = [];
    const queryWordCount = normalizedQuery.trim().split(/\s+/).filter(Boolean).length;
    if (this.isLyricsIndexed) {
      // For multi-word queries (>=3 words), disable fuzzy to avoid false positives
      // when the user pastes an exact lyric phrase. Single/double words keep fuzzy.
      const lyricsSearchOptions = queryWordCount >= 3
        ? { fields: ['lyricsSearch'], combineWith: 'AND' as const, fuzzy: false, prefix: false }
        : { fields: ['lyricsSearch'], combineWith: 'AND' as const, fuzzy: 0.2, prefix: true };

      try {
        lyricsResults = this.lyricsMiniSearch.search(normalizedQuery, lyricsSearchOptions);
      } catch (err) {
        console.warn('[SearchEngine] Lyrics MiniSearch threw (likely special chars in query):', err);
      }
    } else {
      console.log('Lyrics index not built, skipping lyrics search');
    }

    // Phonetic skeleton pass for Hindi/Marathi/Hinglish (fuzzy disabled to prevent false positives)
    if (!isEnglishOnly) {
      const phoneticQuery = toPhoneticSkeleton(normalizedQuery);
      if (phoneticQuery) {
        try {
          const phoneticTitles = this.titleMiniSearch.search(phoneticQuery, {
            fields: ['phoneticTitle'],
            boost: { phoneticTitle: 0.5 },
            fuzzy: false,
            prefix: true,
          });
          const seenTitleIds = new Set(titleResults.map(r => r.id));
          for (const res of phoneticTitles) {
            if (!seenTitleIds.has(res.id)) {
              titleResults.push({ ...res, score: res.score * 0.4 });
              seenTitleIds.add(res.id);
            }
          }
        } catch (err) {
          console.warn('[SearchEngine] Phonetic Title MiniSearch threw:', err);
        }

        if (this.isLyricsIndexed) {
          try {
            const phoneticLyrics = this.lyricsMiniSearch.search(phoneticQuery, {
              fields: ['phoneticSearch'],
              boost: { phoneticSearch: 0.5 },
              combineWith: 'AND',
              fuzzy: false,
              prefix: queryWordCount < 3,
            });
            const seenLyricsIds = new Set(lyricsResults.map(r => r.id));
            for (const res of phoneticLyrics) {
              if (!seenLyricsIds.has(res.id)) {
                lyricsResults.push({ ...res, score: res.score * 0.4 });
                seenLyricsIds.add(res.id);
              }
            }
          } catch (err) {
            console.warn('[SearchEngine] Phonetic Lyrics MiniSearch threw:', err);
          }
        }
      }
    }

    return { titleResults, lyricsResults, queryWordCount };
  }

  static search(songs: SongIndex[], query: string, languageFilter?: string): (SongIndex & { score: number; matchType: 'title' | 'lyrics' | 'both'; lyricsSnippet?: string })[] {
    return this.searchWithLimit(songs, query, Infinity, languageFilter);
  }

  static searchWithLimit(songs: SongIndex[], query: string, limit: number = 10, languageFilter?: string): (SongIndex & { score: number; matchType: 'title' | 'lyrics' | 'both'; lyricsSnippet?: string })[] {
    const startTime = performance.now();
    
    if (!query.trim()) {
      return [];
    }

    // 1. Numeric Search Bypass (Rule agx004)
    const numericQuery = query.trim();
    if (/^\d+$/.test(numericQuery)) {
      const results = songs
        .filter(s => s.songNumber.toString() === numericQuery || s.songNumber.toString().startsWith(numericQuery))
        .map(s => ({ 
          ...s, 
          score: s.songNumber.toString() === numericQuery ? 1000 : 900,
          matchType: 'title' as const,
          lyricsSnippet: undefined
        }))
        .sort((a, b) => b.score - a.score || a.songNumber - b.songNumber);
      
      return results.slice(0, limit);
    }

    // 2. Ensure title index is built
    if (!this.isTitleIndexed) {
      console.warn('ERROR: Search called before indexSongs was initialized');
      return [];
    }

    const isEnglishOnly = languageFilter?.trim().toLowerCase() === 'english';

    // 3. Primary pass: exact dictionary variant mapping + MiniSearch built-in fuzzy + phonetic skeleton
    let effectiveQuery = normalizeSearchQuery(query);
    let { titleResults, lyricsResults, queryWordCount } = this.runMiniSearch(effectiveQuery, isEnglishOnly);
    
    // 4. Filter candidates to valid songs
    const validIds = new Set(songs.map(s => s.id));
    const songMap = new Map(songs.map(s => [s.id, s]));
    
    let titleCandidates = titleResults
      .filter(res => validIds.has(res.id as any))
      .map(res => ({ id: res.id as number, score: res.score, matchType: 'title' as const }));
    
    let lyricsCandidates = lyricsResults
      .filter(res => validIds.has(res.id as any))
      .map(res => ({ id: res.id as number, score: res.score, matchType: 'lyrics' as const }));

    // 5. Fallback pass: if 0 results and not strictly English pill, try Levenshtein typo correction
    if (titleCandidates.length === 0 && lyricsCandidates.length === 0 && !isEnglishOnly) {
      const fallbackQuery = canonicalizeQuery(query);
      if (fallbackQuery && fallbackQuery !== effectiveQuery) {
        effectiveQuery = fallbackQuery;
        const fallbackRes = this.runMiniSearch(effectiveQuery, isEnglishOnly);
        queryWordCount = fallbackRes.queryWordCount;
        titleCandidates = fallbackRes.titleResults
          .filter(res => validIds.has(res.id as any))
          .map(res => ({ id: res.id as number, score: res.score, matchType: 'title' as const }));
        lyricsCandidates = fallbackRes.lyricsResults
          .filter(res => validIds.has(res.id as any))
          .map(res => ({ id: res.id as number, score: res.score, matchType: 'lyrics' as const }));
      }
    }
    
    console.log(`Valid Title Candidates: ${titleCandidates.length}`);
    console.log(`Valid Lyrics Candidates: ${lyricsCandidates.length}`);
    
    // 7. Apply ranking via SearchRanker (now handles both title and lyrics matches)
    const rankedCandidates = SearchRanker.rankCandidates(
      titleCandidates,
      lyricsCandidates,
      this.searchDocCache,
      this.lyricsDocCache,
      query,
      effectiveQuery,
      limit,
      queryWordCount
    );
    
    // 8. Map ranked results back to SongIndex objects with metadata
    const finalResults = rankedCandidates
      .map(ranked => {
        const original = songMap.get(ranked.id);
        if (!original) return null;
        return {
          ...original,
          score: ranked.score,
          matchType: ranked.matchType,
          lyricsSnippet: ranked.lyricsSnippet
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null) as (SongIndex & { score: number; matchType: 'title' | 'lyrics' | 'both'; lyricsSnippet?: string })[];

    const endTime = performance.now();
    console.log(`[SearchEngine] query "${query}" took ${(endTime - startTime).toFixed(1)}ms (${finalResults.length} results)`);
    
    return finalResults;
  }

  /**
   * Filter search documents by genre
   * Returns documents matching ANY of the selected genres (OR logic)
   * If genres array is empty, returns all documents
   */
  static filterByGenres(genres: string[]): SearchDocument[] {
    if (!genres.length) return Array.from(this.searchDocCache.values());
    return Array.from(this.searchDocCache.values()).filter(doc => 
      doc.genres?.some(g => genres.includes(g))
    );
  }

  /**
   * Get all search documents from the cache
   */
  static getSearchDocuments(): SearchDocument[] {
    return Array.from(this.searchDocCache.values());
  }
}

