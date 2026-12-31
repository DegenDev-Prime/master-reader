import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings, type AppSettings } from '@/services/settings';
import { useAudioStore } from '@/stores/audio';

import { changeAudioChapter } from './audio-session';

const m = vi.hoisted(() => ({
  listMetadata: vi.fn(),
  getContent: vi.fn(),
  getChapterHtml: vi.fn(),
  settings: null as AppSettings | null,
}));

vi.mock('@/db/repositories/chapters', () => ({
  chapterRepository: {
    listMetadata: (...args: unknown[]) => m.listMetadata(...args),
    getContent: (...args: unknown[]) => m.getContent(...args),
  },
}));

vi.mock('@/services/novel-catalog', () => ({
  getChapterHtml: (...args: unknown[]) => m.getChapterHtml(...args),
}));

vi.mock('@/stores/settings', () => ({
  useSettingsStore: {
    getState: () => ({ settings: m.settings }),
    subscribe: () => () => undefined,
  },
}));

vi.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

vi.mock('@/narration/backends', () => ({
  narrationBackendKey: () => 'test',
  resolveNarration: async () => null,
}));

vi.mock('@/narration/audio-player', () => ({
  createAudioPlayerAdapter: () => ({}),
}));

vi.mock('@/narration/audio-controller', () => ({
  AudioController: class {},
}));

vi.mock('@/narration/native/system-tts', () => ({
  getSystemTtsModule: () => null,
  systemTtsAvailable: () => false,
}));

vi.mock('@/narration/synth-store', () => ({
  setSynthProtectedUris: () => undefined,
  setSynthSessionActive: () => undefined,
}));

vi.mock('@/narration/synthesizer', () => ({
  createNarrationSynthesizer: () => ({}),
}));

vi.mock('@/narration/voice-packs', () => ({ VOICE_PACKS: [] }));

vi.mock('@/narration/voice-pack-store', () => ({
  voicePackStatus: async () => ({ state: 'missing' }),
}));

const CHAPTERS = [
  {
    sourceId: 'novelfire',
    novelId: 'book',
    id: 'x',
    position: 0,
    title: 'Chapter 1: Zebra',
  },
  {
    sourceId: 'novelfire',
    novelId: 'book',
    id: 'y',
    position: 1,
    title: 'Chapter 2: Alpha',
  },
  {
    sourceId: 'novelfire',
    novelId: 'book',
    id: 'z',
    position: 2,
    title: 'Chapter 3: Middle',
  },
];

function settingsWithPreference(preferences: AppSettings['chapterSortPreferences']): AppSettings {
  return { ...defaultSettings, chapterSortPreferences: preferences };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.settings = settingsWithPreference({});
  m.listMetadata.mockResolvedValue(CHAPTERS);
  m.getContent.mockResolvedValue('<p>Chapter text</p>');
  m.getChapterHtml.mockResolvedValue('<p>Chapter text</p>');
  useAudioStore.setState({
    sourceId: 'novelfire',
    storyId: 'book',
    chapterId: 'x',
    title: 'Test Book',
    chapterLabel: 'Chapter 1: Zebra',
    canPrevChapter: false,
    canNextChapter: true,
    phase: 'paused',
    clipIndex: 0,
    clipId: null,
    positionMs: 0,
    durationMs: 0,
    bufferedAhead: 0,
    error: null,
  });
});

describe('changeAudioChapter ordering', () => {
  it('uses provider order by default', async () => {
    await changeAudioChapter(1);

    expect(useAudioStore.getState().chapterId).toBe('y');
  });

  it('follows the stored alphabetical ordering for the book', async () => {
    m.settings = settingsWithPreference({
      'novelfire:book': { mode: 'alphabetical', direction: 'desc' },
    });

    // Descending alphabetical display titles: Zebra, Middle, Alpha -> x, z, y.
    // Next after x is z, not the provider-next y.
    await changeAudioChapter(1);

    expect(useAudioStore.getState().chapterId).toBe('z');
  });

  it('goes back using the stored ordering', async () => {
    m.settings = settingsWithPreference({
      'novelfire:book': { mode: 'alphabetical', direction: 'desc' },
    });
    useAudioStore.setState({ chapterId: 'z' });

    await changeAudioChapter(-1);

    expect(useAudioStore.getState().chapterId).toBe('x');
  });

  it('does not move past the end of the stored ordering', async () => {
    m.settings = settingsWithPreference({
      'novelfire:book': { mode: 'alphabetical', direction: 'desc' },
    });
    useAudioStore.setState({ chapterId: 'y' });

    await changeAudioChapter(1);

    expect(useAudioStore.getState().chapterId).toBe('y');
  });
});
