import MiniSearch from 'minisearch';
import type { SongDetail, SongIndex } from '../db/Database';
import type { SearchDocument } from './SearchDocumentBuilder';
import { buildLyricsDocuments, type LyricsDocument } from './LyricsDocumentBuilder';
import { SearchRanker } from './SearchRanker';
import { canonicalizeQuery, canonicalizeForIndex } from '../search/HindiMarathiDictionary';

/**
 * Normalize a user search query:
 * 1. Lowercase
 * 2. Map any worship variant to canonical form
 * Returns the normalized query string.
 */
function normalizeSearchQuery(query: string): string {
  return canonicalizeQuery(query);
}

export class PersonalSearchEngine {
  // Title Search Index for Personal Songs
  private static titleMiniSearch = new MiniSearch<SearchDocument>({
    fields: ['title', 'transliteratedTitle', 'artistSearch'],
    storeFields: ['id', 'title', 'artist', 'songNumber', 'language', 'transliteratedTitle', 'genres'],
    searchOptions: {
      boost: { title: 3, transliteratedTitle: 3, artistSearch: 1.2 },
      fuzzy: 0.2,
      prefix: true
    }
  });

  // Lyrics Search Index for Personal Songs
  private static lyricsMiniSearch = new MiniSearch<LyricsDocument>({
    fields: ['lyricsSearch'],
    storeFields: ['id', 'songNumber', 'title', 'language'],
    searchOptions: {
      boost: { lyricsSearch: 1 },
      combineWith: 'AND',
      fuzzy: 0.15,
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
      const canonicalTitle = canonicalizeForIndex(song.title);
      return {
        id: song.id,
        title: song.title,
        artist: song.artist,
        songNumber: song.songNumber || 0,
        language: song.language,
        transliteratedTitle: canonicalTitle,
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

  /**
   * Search personal songs with category-tier ranking and limit
   */
  static searchWithLimit(
    songs: SongIndex[],
    query: string,
    limit: number = 100
  ): (SongIndex & { score: number; matchType: 'title' | 'lyrics' | 'both'; lyricsSnippet?: string })[] {
    if (!query.trim() || !this.isIndexed) {
      return [];
    }

    const normalizedQuery = normalizeSearchQuery(query);

    // 1. Title MiniSearch candidate retrieval
    let titleResults: any[] = [];
    try {
      titleResults = this.titleMiniSearch.search(normalizedQuery);
    } catch (err) {
      console.warn('[PersonalSearchEngine] Title MiniSearch threw:', err);
    }

    // 2. Lyrics MiniSearch candidate retrieval
    let lyricsResults: any[] = [];
    const queryWordCount = normalizedQuery.trim().split(/\s+/).length;
    const lyricsSearchOptions = queryWordCount >= 3
      ? { combineWith: 'AND' as const, fuzzy: false, prefix: false }
      : { combineWith: 'AND' as const, fuzzy: 0.15, prefix: true };

    try {
      lyricsResults = this.lyricsMiniSearch.search(normalizedQuery, lyricsSearchOptions);
    } catch (err) {
      console.warn('[PersonalSearchEngine] Lyrics MiniSearch threw:', err);
    }

    // 3. Filter candidates to songs in the currently active filter set
    const validIds = new Set(songs.map((s) => s.id));
    const songMap = new Map(songs.map((s) => [s.id, s]));

    const titleCandidates = titleResults
      .filter((res) => validIds.has(res.id as any))
      .map((res) => ({ id: res.id as number, score: res.score, matchType: 'title' as const }));

    const lyricsCandidates = lyricsResults
      .filter((res) => validIds.has(res.id as any))
      .map((res) => ({ id: res.id as number, score: res.score, matchType: 'lyrics' as const }));

    // 4. Apply ranking via SearchRanker
    const rankedCandidates = SearchRanker.rankCandidates(
      titleCandidates,
      lyricsCandidates,
      this.searchDocCache,
      this.lyricsDocCache,
      query,
      normalizedQuery,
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
