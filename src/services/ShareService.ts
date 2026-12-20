import { db, type SongDetail, type Version, type Setlist } from '../db/Database';
import { supabase } from '../lib/supabaseClient';
import { generateUUID } from '../utils/uuid';
import { UserDataPackageService, type PortableSong, type PortableVersion, type UserDataPackage } from './UserDataPackage';

export class ShareError extends Error {
  title: string;
  constructor(title: string, message: string) {
    super(message);
    this.title = title;
    this.name = 'ShareError';
  }
}

export type ShareLink = {
  shareId: string;
  slug: string;
};

export class ShareService {
  /**
   * Generates a cryptographically random, URL-safe share ID.
   */
  static generateShareId(length = 12): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array, (num) => chars[num % chars.length]).join('');
  }

  /**
   * Generates a random, unguessable share slug so the app never needs to list table rows.
   */
  static generateSlug(length = 16): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array, (num) => chars[num % chars.length]).join('');
  }

  private static ensureOnline(): void {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ShareError(
        'Unable to share offline',
        'You appear to be offline. Connect to the internet and try again.',
      );
    }
  }

  private static verificationBlockedError(title = 'Share verification blocked'): ShareError {
    return new ShareError(
      title,
      'Could not verify your share request. Please check your internet connection or disable any ad-blocker or privacy extension blocking Cloudflare Turnstile for this site, then try again.',
    );
  }

  private static async extractEdgeErrorMessage(error: unknown): Promise<string> {
    if (!error || typeof error !== 'object') return '';
    const errObj = error as { message?: string; context?: unknown };
    const context = errObj.context as { clone?: () => Response; json?: () => Promise<unknown> } | undefined;
    if (context && typeof context.json === 'function') {
      try {
        const res = typeof context.clone === 'function' ? context.clone() : context;
        if (typeof res.json === 'function') {
          const body = (await res.json()) as { error?: unknown } | null;
          if (body && typeof body.error === 'string' && body.error.trim()) {
            return body.error.trim();
          }
        }
      } catch {
        // Ignore non-JSON error bodies
      }
    }
    return typeof errObj.message === 'string' ? errObj.message : '';
  }

  private static async createShare(
    type: 'song' | 'version' | 'setlist',
    _title: string,
    payload: UserDataPackage,
  ): Promise<ShareLink> {
    this.ensureOnline();

    const shareId = this.generateShareId();
    const slug = this.generateSlug();

    console.log('[ShareService] createShare start', {
      type,
      slug,
      payloadSize: JSON.stringify(payload).length,
    });

    // Obtain Turnstile verification token invisibly
    let turnstileToken = '';
    try {
      const { getTurnstileToken } = await import('../utils/turnstile');
      turnstileToken = await getTurnstileToken('share');
    } catch (e) {
      console.warn('[ShareService] Turnstile token acquisition failed:', e);
    }

    if (!turnstileToken) {
      this.ensureOnline();
      throw this.verificationBlockedError('Share verification blocked');
    }

    const { data: edgeData, error: edgeError } = await supabase.functions.invoke('share-payload', {
      body: {
        turnstile_token: turnstileToken,
        type,
        slug,
        payload,
      },
    });

    if (edgeError) {
      const serverMessage = await this.extractEdgeErrorMessage(edgeError);
      console.error('[ShareService] Edge function error:', serverMessage || edgeError);

      this.ensureOnline();
      if (/turnstile|bot/i.test(serverMessage)) {
        throw this.verificationBlockedError('Share verification failed');
      }
      if (/payload too large/i.test(serverMessage)) {
        throw new ShareError(
          'Share too large',
          'This item exceeds the 50KB share limit and cannot be shared as a link.',
        );
      }
      if (/storage limit/i.test(serverMessage)) {
        throw new ShareError(
          'Sharing temporarily unavailable',
          'The shared link storage limit has been reached. Please try again later.',
        );
      }
      if (/failed to fetch|network|send a request/i.test(serverMessage)) {
        throw new ShareError(
          'Connection failed',
          'Could not reach the sharing server. Check your internet connection or ad-blocker and try again.',
        );
      }

      throw new ShareError(
        'Failed to create share link',
        serverMessage || 'An unexpected error occurred while creating the share link.',
      );
    }

    if (!edgeData?.slug) {
      throw new ShareError(
        'Failed to create share link',
        'Unexpected response from the sharing server. Please try again.',
      );
    }

    return {
      shareId: edgeData.share_id ?? shareId,
      slug: edgeData.slug,
    };
  }

  /**
   * Shares a personal song.
   */
  static async sharePersonalSong(song: SongDetail): Promise<ShareLink> {
    const pkg: UserDataPackage = {
      format: 'worship-user-data',
      version: 1,
      exportedAt: new Date().toISOString(),
      exporter: 'worship-song-library-runtime',
      personalSongs: [
        {
          uid: song.uid ?? generateUUID(),
          localId: song.id,
          title: song.title,
          artist: song.artist,
          composer: song.composer,
          language: song.language,
          originalKey: song.originalKey,
          capo: song.capo,
          bpm: song.bpm,
          timeSignature: song.timeSignature,
          hashtags: song.hashtags,
          lyrics: song.lyrics,
          chords: song.chords,
          is_active: song.is_active,
          genres: song.genres || [],
        },
      ],
      personalVersions: [],
      sharedSongs: [],
      sharedVersions: [],
      personalSetlists: [],
      sharedSetlists: [],
    };

    return this.createShare('song', song.title, pkg);
  }

  /**
   * Shares a custom version of an official song.
   */
  static async shareVersion(version: Version): Promise<ShareLink> {
    const pkg: UserDataPackage = {
      format: 'worship-user-data',
      version: 1,
      exportedAt: new Date().toISOString(),
      exporter: 'worship-song-library-runtime',
      personalSongs: [],
      personalVersions: [
        {
          uid: version.uid,
          sourceSongId: version.sourceSongId,
          name: version.name,
          owner: 'personal',
          lyrics: version.lyrics,
          chords: version.chords,
          sections: version.sections,
          originalKey: version.originalKey,
          capo: version.capo,
          bpm: version.bpm,
          timeSignature: version.timeSignature,
          artist: version.artist,
          composer: version.composer,
          hashtags: version.hashtags,
          createdAt: version.createdAt,
          updatedAt: version.updatedAt,
        },
      ],
      sharedSongs: [],
      sharedVersions: [],
      personalSetlists: [],
      sharedSetlists: [],
    };

    return this.createShare('version', version.name, pkg);
  }

  /**
   * Shares a setlist.
   * Gathers all referenced custom personal songs and custom versions from the database
   * to pack them into a self-contained package.
   */
  static async shareSetlist(setlist: Setlist): Promise<ShareLink> {
    const personalSongs: PortableSong[] = [];
    const personalVersions: PortableVersion[] = [];

    // Collect dependencies referenced in setlist items
    for (const item of setlist.songs) {
      if (item.songId !== undefined && (!item.type || item.type === 'song')) {
        // Robust lookup: check personalSongs first, then sharedSongs, regardless of whether refType was mistakenly tagged
        let song = await db.personalSongs.get(item.songId);
        if (!song) {
          song = await db.sharedSongs.get(item.songId);
        }
        if (song && !personalSongs.some((s) => s.uid === song.uid)) {
          personalSongs.push({
            uid: song.uid ?? generateUUID(),
            localId: song.id,
            title: song.title,
            artist: song.artist,
            composer: song.composer,
            language: song.language,
            originalKey: song.originalKey,
            capo: song.capo,
            bpm: song.bpm,
            timeSignature: song.timeSignature,
            hashtags: song.hashtags,
            lyrics: song.lyrics,
            chords: song.chords,
            is_active: song.is_active,
          });
        }
      }

      if (item.versionId) {
        const version = await db.versions.get(item.versionId);
        if (version && !personalVersions.some((v) => v.uid === version.uid)) {
          personalVersions.push({
            uid: version.uid,
            sourceSongId: version.sourceSongId,
            name: version.name,
            owner: 'personal',
            lyrics: version.lyrics,
            chords: version.chords,
            sections: version.sections,
            originalKey: version.originalKey,
            capo: version.capo,
            bpm: version.bpm,
            timeSignature: version.timeSignature,
            artist: version.artist,
            composer: version.composer,
            hashtags: version.hashtags,
            createdAt: version.createdAt,
            updatedAt: version.updatedAt,
          });
        }
      }
    }

    const pkg: UserDataPackage = {
      format: 'worship-user-data',
      version: 1,
      exportedAt: new Date().toISOString(),
      exporter: 'worship-song-library-runtime',
      personalSongs: [],
      personalVersions: [],
      sharedSongs: personalSongs, // Convert personal dependency records to shared format on upload
      sharedVersions: personalVersions,
      personalSetlists: [
        {
          uid: setlist.uid ?? generateUUID(),
          title: setlist.title,
          createdAt: setlist.createdAt,
          updatedAt: setlist.updatedAt,
          items: setlist.songs
            .filter((item) => {
              // If it's a song item referencing a custom song (personal or shared),
              // make sure the song actually exists and was bundled into personalSongs.
              if (!item.type || item.type === 'song') {
                if (item.refType === 'personal' || item.refType === 'shared') {
                  const hasSong = personalSongs.some((s) => s.localId === item.songId);
                  if (!hasSong) return false;
                }
                if (item.versionId) {
                  const hasVersion = personalVersions.some((v) => v.uid === item.versionId);
                  if (!hasVersion) return false;
                }
              }
              return true;
            })
            .map((item, idx) => {
              const isCustomSong = personalSongs.some((s) => s.localId === item.songId);
              return {
                id: item.id,
                type: item.type ?? 'song',
                songId: item.songId,
                refType: isCustomSong ? 'personal' : (item.refType ?? 'official'),
                versionUid: item.versionId,
                transpose: item.transpose,
                label: item.label,
                content: item.content,
                order: idx,
              };
            }),
        },
      ],
      sharedSetlists: [],
    };

    return this.createShare('setlist', setlist.title, pkg);
  }

  /**
   * Fetches a shared snapshot from Supabase by exact ID.
   */
  static async fetchShare(identifier: string): Promise<{ type: 'song' | 'version' | 'setlist'; payload: UserDataPackage } | null> {
    const { data, error } = await supabase
      .rpc('get_shared_payload', { lookup_slug: identifier })
      .maybeSingle() as {
        data: { type: 'song' | 'version' | 'setlist'; payload: UserDataPackage } | null;
        error: { message: string } | null;
      };

    if (error) {
      console.error('Error fetching share link:', error);
      throw new Error('Connection failed. Please check your internet connection.');
    }

    return data ?? null;
  }

  /**
   * Validates and imports a shared snapshot package transactionally.
   * If any dependency fails validation, the entire transaction is rolled back.
   */
  static async importShare(type: 'song' | 'version' | 'setlist', pkg: UserDataPackage): Promise<{ remappedId: string | number }> {
    // 1. Structural package validation
    try {
      UserDataPackageService.validate(pkg);
    } catch (e) {
      throw new ShareError('Couldn\'t import shared content', 'This share appears to be corrupted or incomplete. Nothing was imported.');
    }

    if (pkg.version !== 1) {
      throw new ShareError('Couldn\'t import shared content', 'This share was created with an unsupported version of the app.');
    }

    // Combine all songs and versions in the package to simplify validation checks
    const incomingSongs = [...(pkg.personalSongs ?? []), ...(pkg.sharedSongs ?? [])];
    const incomingVersions = [...(pkg.personalVersions ?? []), ...(pkg.sharedVersions ?? [])];

    // 2. Perform deep verification on setlist items before committing
    // 2. Perform verification on setlist items before committing
    if (type === 'setlist') {
      const setlist = pkg.personalSetlists?.[0] || pkg.sharedSetlists?.[0];
      if (!setlist) {
        throw new ShareError('Couldn\'t import shared content', 'This share appears to be corrupted or incomplete. Nothing was imported.');
      }
      // Note: If any individual song or version in the setlist was previously deleted or unavailable,
      // it is safely omitted below during remapping so the user can still import and use the setlist.
    } else if (type === 'version') {
      // If importing a single version, ensure its base official song exists locally
      const version = incomingVersions[0];
      if (!version) {
        throw new ShareError('Couldn\'t import shared content', 'This share appears to be corrupted or incomplete. Nothing was imported.');
      }
      const officialSongExists = await db.songs.get(version.sourceSongId);
      if (!officialSongExists) {
        throw new ShareError(
          'Couldn\'t import version',
          `The base official song (ID: ${version.sourceSongId}) referenced by the version is missing locally. Nothing was imported.`
        );
      }
    }

    // Helper function to query the next song ID
    const nextSongId = async (store: 'personal' | 'shared'): Promise<number> => {
      const table = store === 'personal' ? db.personalSongs : db.sharedSongs;
      const last = await table.orderBy('id').last();
      return (last?.id ?? 0) + 1;
    };

    // 3. Execute database writes in a transaction to guarantee all-or-nothing atomicity
    let finalRemappedId: string | number = '';

    await db.transaction('rw', [db.sharedSongs, db.versions, db.sharedSetlists], async () => {
      const sharedLocalMap = new Map<number, number>();

      // A. Import all songs to db.sharedSongs
      for (const song of incomingSongs) {
        const existing = await db.sharedSongs.where('uid').equals(song.uid).first();
        if (existing) {
          await db.sharedSongs.update(existing.id, {
            title: song.title,
            artist: song.artist,
            composer: song.composer,
            language: song.language,
            originalKey: song.originalKey,
            capo: song.capo,
            bpm: song.bpm,
            timeSignature: song.timeSignature,
            hashtags: song.hashtags,
            lyrics: song.lyrics,
            chords: song.chords,
            sections: [],
            is_active: song.is_active ?? true,
          });
          sharedLocalMap.set(song.localId, existing.id);
          if (type === 'song' && song.uid === incomingSongs[0]?.uid) {
            finalRemappedId = existing.id;
          }
          continue;
        }

        const newId = await nextSongId('shared');
        await db.sharedSongs.put({
          id: newId,
          uid: song.uid,
          songNumber: 0,
          title: song.title,
          artist: song.artist,
          composer: song.composer,
          language: song.language,
          originalKey: song.originalKey,
          capo: song.capo,
          bpm: song.bpm,
          timeSignature: song.timeSignature,
          hashtags: song.hashtags,
          lyrics: song.lyrics,
          chords: song.chords,
          sections: [],
          is_active: song.is_active ?? true,
        });
        sharedLocalMap.set(song.localId, newId);

        if (type === 'song' && song.uid === incomingSongs[0]?.uid) {
          finalRemappedId = newId;
        }
      }

      // B. Import all custom versions to db.versions (owner stays 'shared')
      for (const version of incomingVersions) {
        const existing = await db.versions.get(version.uid);
        if (existing) {
          await db.versions.update(version.uid, {
            name: version.name,
            lyrics: version.lyrics,
            chords: version.chords,
            sections: version.sections,
            originalKey: version.originalKey,
            capo: version.capo,
            bpm: version.bpm,
            timeSignature: version.timeSignature,
            artist: version.artist,
            composer: version.composer,
            hashtags: version.hashtags,
            updatedAt: version.updatedAt ?? Date.now(),
          });
          if (type === 'version' && version.uid === incomingVersions[0]?.uid) {
            finalRemappedId = version.uid;
          }
          continue;
        }

        const now = Date.now();
        await db.versions.put({
          uid: version.uid,
          sourceSongId: version.sourceSongId,
          name: version.name,
          owner: 'shared',
          lyrics: version.lyrics,
          chords: version.chords,
          sections: version.sections,
          originalKey: version.originalKey,
          capo: version.capo,
          bpm: version.bpm,
          timeSignature: version.timeSignature,
          artist: version.artist,
          composer: version.composer,
          hashtags: version.hashtags,
          createdAt: version.createdAt ?? now,
          updatedAt: version.updatedAt ?? now,
        });

        if (type === 'version' && version.uid === incomingVersions[0]?.uid) {
          finalRemappedId = version.uid;
        }
      }

      // C. Import setlist to db.sharedSetlists (remapping dependencies correctly)
      if (type === 'setlist') {
        const setlist = pkg.personalSetlists?.[0] || pkg.sharedSetlists?.[0];
        if (setlist) {
          // Filter out any songs/versions that cannot be resolved in package or locally,
          // so only valid items with metadata and lyrics are imported into the setlist.
          const validItems = setlist.items.filter((item: any) => {
            if (!item.type || item.type === 'song') {
              if (item.versionUid) {
                const inVersions = incomingVersions.some((v) => v.uid === item.versionUid);
                // Also check if already present in db.versions
                return inVersions; // versions are imported into db.versions right before this step
              }
              if (item.refType === 'personal' || item.refType === 'shared') {
                return sharedLocalMap.has(item.songId);
              }
            }
            return true;
          });

          const remapItem = (item: any, idx: number) => {
            if (item.versionUid) {
              return {
                id: item.id,
                type: item.type,
                songId: item.songId,
                refType: item.refType,
                versionId: item.versionUid,
                transpose: item.transpose,
                label: item.label,
                content: item.content,
                order: idx,
              };
            }
            let songId = item.songId;
            if (item.songId !== undefined) {
              if (item.refType === 'personal' || item.refType === 'shared') {
                songId = sharedLocalMap.get(item.songId) ?? item.songId;
              }
            }
            return {
              id: item.id,
              type: item.type,
              songId,
              refType: (item.refType === 'personal' || item.refType === 'shared') ? 'shared' : (item.refType ?? 'official'),
              transpose: item.transpose,
              label: item.label,
              content: item.content,
              order: idx,
            };
          };

          const existing = await db.sharedSetlists.where('uid').equals(setlist.uid).first();
          if (existing) {
            await db.sharedSetlists.update(existing.id, {
              title: setlist.title,
              updatedAt: setlist.updatedAt ?? Date.now(),
              songs: validItems.map(remapItem),
            });
            finalRemappedId = existing.id;
            return;
          }

          const targetSetlistId = generateUUID();
          await db.sharedSetlists.put({
            id: targetSetlistId,
            uid: setlist.uid,
            title: setlist.title,
            createdAt: setlist.createdAt ?? Date.now(),
            updatedAt: setlist.updatedAt ?? Date.now(),
            songs: validItems.map(remapItem),
          });
          finalRemappedId = targetSetlistId;
        }
      }
    });

    return { remappedId: finalRemappedId };
  }
}
