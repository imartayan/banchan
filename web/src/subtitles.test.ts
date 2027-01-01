import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  findSentenceAtTime,
  findTranslationAtRange,
  formatTime,
  parseSubtitles,
  parseYouTubeId,
  titleFromFilename,
} from './subtitles.ts';

describe('parseSubtitles', () => {
  it('joins multi-cue sentences, preserves start/end seconds, and strips auto-caption repeats', () => {
    const srt = [
      '1',
      '00:00:01,250 --> 00:00:03,000',
      '[음악] >> - 너무 걱정돼',
      '',
      '2',
      '00:00:03,000 --> 00:00:05,500',
      '[음악] >> - 너무 걱정돼',
      '진짜로.',
      '',
      '3',
      '00:00:06,000 --> 00:00:08,100',
      '<i>계약은 이미 끝났어요.</i>',
    ].join('\n');

    const res = parseSubtitles(srt, 'episode.srt');
    assert.deepEqual(res, [
      { time: '00:00:01', text: '너무 걱정돼 진짜로.', startSec: 1.25, endSec: 5.5 },
      { time: '00:00:06', text: '계약은 이미 끝났어요.', startSec: 6, endSec: 8.1 },
    ]);
    assert.equal(findSentenceAtTime(res, 0.5), -1);
    assert.equal(findSentenceAtTime(res, 2.0), 0);
    assert.equal(findSentenceAtTime(res, 6.2), 1);
  });

  it('parses WebVTT with MM:SS timestamps and decodes HTML entities and &gt;&gt; markers', () => {
    const vtt = [
      'WEBVTT',
      '',
      '01:12.500 --> 01:14.000 align:center',
      '&gt;&gt; <c>안녕하세요</c> &amp; &#39;반가워요&#39;!',
    ].join('\n');
    const res = parseSubtitles(vtt, 'ep.vtt');
    assert.deepEqual(res, [{ time: '00:01:12', text: "안녕하세요 & '반가워요'!", startSec: 72.5, endSec: 74 }]);
  });

  it('deduplicates YouTube rolling WebVTT auto-captions with inline word timestamps', () => {
    const vtt = [
      'WEBVTT',
      'Kind: captions',
      'Language: ko',
      '',
      '00:03:11.292 --> 00:03:16.002 align:start position:0%',
      '여러분이 사는 곳은 지금 몇 도예요?',
      '오늘<00:03:11.852><c> 결혼하는</c><00:03:12.892><c> 제</c><00:03:13.252><c> 친구는</c><00:03:14.292><c> 저하고</c><00:03:15.132><c> 진짜</c>',
      '',
      '00:03:16.002 --> 00:03:16.012 align:start position:0%',
      '오늘 결혼하는 제 친구는 저하고 진짜',
      ' ',
      '',
      '00:03:16.012 --> 00:03:20.002 align:start position:0%',
      '오늘 결혼하는 제 친구는 저하고 진짜',
      '친한<00:03:16.612><c> 친구예요.</c><00:03:17.652><c> 저하고</c><00:03:18.492><c> 정말</c><00:03:19.212><c> 친해요.</c>',
      '',
      '00:03:20.002 --> 00:03:20.012 align:start position:0%',
      '친한 친구예요. 저하고 정말 친해요.',
      ' ',
    ].join('\n');

    const res = parseSubtitles(vtt, 'fdeRCitdLEk.ko.vtt');
    assert.equal(res.length, 3);
    assert.equal(res[0].text, '여러분이 사는 곳은 지금 몇 도예요?');
    assert.equal(res[0].time, '00:03:11');
    assert.equal(res[0].startSec, 191.292);
    assert.equal(res[1].text, '오늘 결혼하는 제 친구는 저하고 진짜 친한 친구예요.');
    assert.equal(res[1].time, '00:03:13');
    assert.ok(res[1].startSec! > 193 && res[1].startSec! < 194.5);
    assert.ok(res[1].endSec! > 197 && res[1].endSec! < 198.5);
    assert.equal(res[2].text, '저하고 정말 친해요.');
    assert.equal(res[2].time, '00:03:17');
    assert.equal(res[2].endSec, 200.002);
  });

  it('splits unpunctuated auto-captions on pause gaps and soft length boundaries', () => {
    const vtt = [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:03.000',
      '오늘은 날씨가 정말 좋아요',
      '',
      '00:00:06.000 --> 00:00:09.000',
      '그래서 공원에 산책하러 가려고 했는데 갑자기 친구한테 연락이 와서 카페에 갔어요',
      '',
      '00:00:09.100 --> 00:00:12.000',
      '거기서 커피를 마시면서 한참 동안 옛날 이야기를 나누고 저녁에 집에 돌아왔어요',
      '',
      '00:00:12.100 --> 00:00:14.000',
      '정말 즐거운 하루였어요',
    ].join('\n');

    const res = parseSubtitles(vtt, 'unpunctuated.vtt');
    assert.equal(res.length, 3);
    assert.equal(res[0].text, '오늘은 날씨가 정말 좋아요');
    assert.equal(res[1].text, '그래서 공원에 산책하러 가려고 했는데 갑자기 친구한테 연락이 와서 카페에 갔어요 거기서 커피를 마시면서 한참 동안 옛날 이야기를 나누고 저녁에 집에 돌아왔어요');
    assert.equal(res[2].text, '정말 즐거운 하루였어요');
  });

  it('parses ASS dialogue lines and strips override tags', () => {
    const ass = [
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:02:10.00,0:02:13.50,Default,,0,0,0,,{\\i1}눈치{\\i0} 좀 챙겨.\\N알았지?',
    ].join('\n');
    const res = parseSubtitles(ass, 'drama.ass');
    assert.equal(res.length, 2);
    assert.equal(res[0].text, '눈치 좀 챙겨.');
    assert.equal(res[0].startSec, 130);
    assert.equal(res[1].text, '알았지?');
    assert.equal(res[1].endSec, 133.5);
  });

  it('parses copy-pasted YouTube transcripts with timestamps', () => {
    const transcript = [
      '0:07',
      '디디와 함께하는 한국어 듣기',
      '0:11',
      '시작되었습니다.',
      '1:02:15',
      '여러분 어서 오세요.',
    ].join('\n');
    const res = parseSubtitles(transcript);
    assert.deepEqual(res, [
      { time: '00:00:07', text: '디디와 함께하는 한국어 듣기 시작되었습니다.', startSec: 7, endSec: 3735 },
      { time: '01:02:15', text: '여러분 어서 오세요.', startSec: 3735, endSec: 3739 },
    ]);
  });

  it('falls back to plain text lines', () => {
    const res = parseSubtitles('첫 번째 문장.\n\n두 번째 문장.', 'notes.txt');
    assert.deepEqual(res, [
      { time: '#1', text: '첫 번째 문장.' },
      { time: '#2', text: '두 번째 문장.' },
    ]);
  });

  it('parses YouTube URLs and video IDs', () => {
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=Iks8Ud_J63s&t=42'), 'Iks8Ud_J63s');
    assert.equal(parseYouTubeId('https://youtu.be/Iks8Ud_J63s'), 'Iks8Ud_J63s');
    assert.equal(parseYouTubeId('https://youtube.com/shorts/Iks8Ud_J63s'), 'Iks8Ud_J63s');
    assert.equal(parseYouTubeId('Iks8Ud_J63s'), 'Iks8Ud_J63s');
    assert.equal(parseYouTubeId('not a url'), null);
  });

  it('matches overlapping English subtitle cues for a Korean sentence range', () => {
    const en = [
      { time: '00:00:01', text: 'First line.', startSec: 1.0, endSec: 3.5 },
      { time: '00:00:04', text: 'Second line.', startSec: 4.0, endSec: 6.5 },
      { time: '00:00:07', text: 'Third line.', startSec: 7.0, endSec: 9.0 },
    ];
    assert.equal(findTranslationAtRange(en, 1.2, 5.8), 'First line. Second line.');
    assert.equal(findTranslationAtRange(en, 6.8, 8.8), 'Third line.');
    assert.equal(findTranslationAtRange(en, 30, 32), '');
  });

  it('formats timestamps and titles cleanly', () => {
    assert.equal(formatTime('00:03:12'), '03:12');
    assert.equal(formatTime('01:03:12'), '01:03:12');
    assert.equal(titleFromFilename('didi-buzzwords-2026.ko.srt'), 'didi-buzzwords-2026');
  });
});
