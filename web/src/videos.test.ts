import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeSavedVideo, sortSavedVideos, type StoredWebVideo } from './videos.ts';

describe('web videos helpers', () => {
  it('merges updated subtitles while preserving star and English track', () => {
    const existing: StoredWebVideo = {
      videoId: 'Iks8Ud_J63s',
      title: 'Didi Buzzwords',
      srt: 'old',
      enSrt: 'en old',
      auto: true,
      starred: true,
      openedMs: 1000,
    };
    const merged = mergeSavedVideo(existing, {
      videoId: 'Iks8Ud_J63s',
      title: 'Didi Buzzwords 2026',
      srt: 'new',
      auto: false,
      openedMs: 2000,
    });
    assert.equal(merged.starred, true);
    assert.equal(merged.enSrt, 'en old');
    assert.equal(merged.srt, 'new');
    assert.equal(merged.title, 'Didi Buzzwords 2026');
    assert.equal(merged.openedMs, 2000);
  });

  it('sorts saved videos most recently opened first', () => {
    const sorted = sortSavedVideos([
      { videoId: 'a', title: 'Old', auto: false, starred: false, openedMs: 100 },
      { videoId: 'b', title: 'Newest', auto: true, starred: true, openedMs: 500 },
      { videoId: 'c', title: 'Mid', auto: false, starred: false, openedMs: 300 },
    ]);
    assert.deepEqual(
      sorted.map((v) => v.videoId),
      ['b', 'c', 'a'],
    );
  });
});
