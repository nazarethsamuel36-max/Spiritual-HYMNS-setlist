import MiniSearch from 'minisearch';
import type { SongDetail, SongIndex } from '../db/Database';
import type { SearchDocument } from './SearchDocumentBuilder';
import { buildLyricsDocuments, type LyricsDocument } from './LyricsDocumentBuilder';
import { SearchRanker } from './SearchRanker';
import { canonicalizeQuery, canonicalizeForIndex } from '../search/HindiMarathiDictionary';
import { isIndicOrNonEnglish, toPhoneticSkeleton } from '../search/PhoneticNormalizer';
import { containsDevanagari, transliterateDevanagari } from '../search/DevanagariTransliterator';

/**
 * Normalize a user search query without destructive Levenshtein rewriting:
 * 1. Lowercase and strip edge punctuation
 * 2. Map exact romanization variants to canonical form
 */
function normalizeSearchQuery(query: string): string {
  return canonicalizeForIndex(query);
}

export class PersonalSearchEngine {
  // Title Search Index for Personal Songs
  private static titleMiniSearch = new MiniSearch<SearchDocument>({
    fields: ['title', 'transliteratedTitle', 'artistSearch', 'phoneticTitle'],
    storeFields: ['id', 'title', 'artist', 'songNumber', 'language', 'transliteratedTitle', 'genres'],
    searchOptions: {
      boost: { title: 3, transliteratedTitle: 3, artistSearch: 1.2, phoneticTitle: 0.8 },
      fuzzy: 0.2,
      prefix: true
    }
  });

  // Lyrics Search Index for Personal Songs
  private static lyricsMiniSearch = new MiniSearch<LyricsDocument>({
    fields: ['lyricsSearch', 'phoneticSearch'],
    storeFields: ['id', 'songNumber', 'title', 'language'],
    searchOptions: {
      boost: { lyricsSearch: 2, phoneticSearch: 0.6 },
      combineWith: 'AND',
      fuzzy: 0.2,
      prefix: true
    }
  });

  private static isIndexed = false;
  private static searchDocCache: Map<number, SearchDocument> = new Map();
  private static lyricsDocCache: Map<number, LyricsDocument> = new Map();

  /**
   * Index personal songs from SongDetail objects.
   * Personal songs store chord markup and lyrics in the `chords` or `lyrics` fields.
   */
  static async indexPersonalSongs(songs: SongDetail[]) {
    this.titleMiniSearch.removeAll();
    this.lyricsMiniSearch.removeAll();
    this.searchDocCache.clear();
    this.lyricsDocCache.clear();

    if (!songs || songs.length === 0) {
      this.isIndexed = true;
      return;
    }

    // 1. Build SearchDocuments for title search
    const searchDocs: SearchDocument[] = songs.map((song) => {
      const baseTitle = containsDevanagari(song.title)
        ? transliterateDevanagari(song.title)
        : song.title;
      const canonicalTitle = canonicalizeForIndex(baseTitle);
      const phoneticTitle = isIndicOrNonEnglish(song.language)
        ? toPhoneticSkeleton(canonicalTitle)
        : undefined;
      return {
        id: song.id,
        title: song.title,
        artist: song.artist,
        songNumber: song.songNumber || 0,
        language: song.language,
        transliteratedTitle: canonicalTitle,
        phoneticTitle,
        genres: song.genres || [],
        artistSearch: song.artist ? song.artist.toLowerCase() : '',
      };
    });

    this.titleMiniSearch.addAll(searchDocs);
    this.searchDocCache = new Map(searchDocs.map((d) => [d.id, d]));

    // 2. Build LyricsDocuments for lyrics search
    // In personal songs, lyrics/chords are entered into song.chords.
    // If song.lyrics is empty, we supply song.chords as lyrics so cleanLyricsForSearch extracts plain words.
    const songsForLyrics: SongDetail[] = songs.map((song) => ({
      ...song,
      lyrics: song.lyrics && song.lyrics.trim().length > 0 ? song.lyrics : (song.chords || '')
    }));

    const lyricsDocs = buildLyricsDocuments(songsForLyrics);
    this.lyricsMiniSearch.addAll(lyricsDocs);
    this.lyricsDocCache = new Map(lyricsDocs.map((d) => [d.id, d]));

    this.isIndexed = true;
  }

  private static runMiniSearch(normalizedQuery: string, isEnglishOnly: boolean = false): { titleResults: any[]; lyricsResults: any[]; queryWordCount: number } {
    let titleResults: any[] = [];
    try {
      titleResults = this.titleMiniSearch.search(normalizedQuery, {
        fields: ['title', 'transliteratedTitle', 'artistSearch'],
      });
    } catch (err) {
      console.warn('[PersonalSearchEngine] Title MiniSearch threw:', err);
    }

    let lyricsResults: any[] = [];
    const queryWordCount = normalizedQuery.trim().split(/\s+/).filter(Boolean).length;
    const lyricsSearchOptions = queryWordCount >= 3
      ? { fields: ['lyricsSearch'], combineWith: 'AND' as const, fuzzy: false, prefix: false }
      : { fields: ['lyricsSearch'], combineWith: 'AND' as const, fuzzy: 0.2, prefix: true };

    try {
      lyricsResults = this.lyricsMiniSearch.search(normalizedQuery, lyricsSearchOptions);
    } catch (err) {
      console.warn('[PersonalSearchEngine] Lyrics MiniSearch threw:', err);
    }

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
          console.warn('[PersonalSearchEngine] Phonetic Title MiniSearch threw:', err);
        }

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
          console.warn('[PersonalSearchEngine] Phonetic Lyrics MiniSearch threw:', err);
        }
      }
    }

    return { titleResults, lyricsResults, queryWordCount };
  }

  /**
   * Search personal songs with category-tier ranking and limit
   */
  static searchWithLimit(
    songs: SongIndex[],
    query: string,
    limit: number = 100,
    languageFilter?: string
  ): (SongIndex & { score: number; matchType: 'title' | 'lyrics' | 'both'; lyricsSnippet?: string })[] {
    if (!query.trim() || !this.isIndexed) {
      return [];
    }

    const isEnglishOnly = languageFilter?.trim().toLowerCase() === 'english';

    // 1. Primary pass: exact dictionary variant mapping + MiniSearch built-in fuzzy + phonetic skeleton
    let effectiveQuery = normalizeSearchQuery(query);
    let { titleResults, lyricsResults, queryWordCount } = this.runMiniSearch(effectiveQuery, isEnglishOnly);

    // 2. Filter candidates to songs in the currently active filter set
    const validIds = new Set(songs.map((s) => s.id));
    const songMap = new Map(songs.map((s) => [s.id, s]));

    let titleCandidates = titleResults
      .filter((res) => validIds.has(res.id as any))
      .map((res) => ({ id: res.id as number, score: res.score, matchType: 'title' as const }));

    let lyricsCandidates = lyricsResults
      .filter((res) => validIds.has(res.id as any))
      .map((res) => ({ id: res.id as number, score: res.score, matchType: 'lyrics' as const }));

    // 3. Fallback pass: if 0 results and not strictly English pill, try Levenshtein typo correction
    if (titleCandidates.length === 0 && lyricsCandidates.length === 0 && !isEnglishOnly) {
      const fallbackQuery = canonicalizeQuery(query);
      if (fallbackQuery && fallbackQuery !== effectiveQuery) {
        effectiveQuery = fallbackQuery;
        const fallbackRes = this.runMiniSearch(effectiveQuery, isEnglishOnly);
        queryWordCount = fallbackRes.queryWordCount;
        titleCandidates = fallbackRes.titleResults
          .filter((res) => validIds.has(res.id as any))
          .map((res) => ({ id: res.id as number, score: res.score, matchType: 'title' as const }));
        lyricsCandidates = fallbackRes.lyricsResults
          .filter((res) => validIds.has(res.id as any))
          .map((res) => ({ id: res.id as number, score: res.score, matchType: 'lyrics' as const }));
      }
    }

    // 4. Apply ranking via SearchRanker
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

    // 5. Map ranked results back to SongIndex objects
    const finalResults = rankedCandidates
      .map((ranked) => {
        const original = songMap.get(ranked.id);
        if (!original) return null;
        return {
          ...original,
          score: ranked.score,
          matchType: ranked.matchType,
          lyricsSnippet: ranked.lyricsSnippet
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    return finalResults;
  }
}
