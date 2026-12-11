import { prefs } from './prefs.ts';

/** Tiny WebAudio synth for retro sound effects. */
let ctx: AudioContext | null = null;
/** Every sound effect goes through this, so one setting turns them all up or down. */
let out: GainNode | null = null;

export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.connect(ctx.destination);
    setSoundVolume();
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

/** Applies the sound effects volume from the options (8 of 10 is how they were made). */
export function setSoundVolume() {
  if (out && ctx) out.gain.setValueAtTime(prefs.sound / 8, ctx.currentTime);
}

function tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.06, slideTo?: number, delay = 0) {
  if (!ctx || !out || prefs.sound === 0) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise(dur: number, vol = 0.1, freq = 1800) {
  if (!ctx || !out || prefs.sound === 0) return;
  const t = ctx.currentTime;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, t);
  filter.frequency.exponentialRampToValueAtTime(freq / 4, t + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(gain).connect(out);
  src.start(t);
}

export const sfx = {
  swing: () => noise(0.14, 0.18, 3200),
  hit: () => tone(260, 0.1, 'square', 0.07, 90),
  kill: () => {
    noise(0.3, 0.15, 900);
    tone(520, 0.15, 'square', 0.05, 1040, 0.05);
  },
  hurt: () => tone(330, 0.25, 'sawtooth', 0.07, 70),
  text: () => tone(1200, 0.025, 'square', 0.015),
  coin: () => {
    tone(988, 0.06, 'square', 0.04);
    tone(1319, 0.12, 'square', 0.04, undefined, 0.06);
  },
  boom: () => {
    noise(0.7, 0.4, 500);
    tone(110, 0.5, 'triangle', 0.2, 40);
  },
  rustle: () => noise(0.35, 0.12, 2400),
  thud: () => {
    noise(0.18, 0.2, 300);
    tone(80, 0.18, 'triangle', 0.12, 50);
  },
  munch: () => {
    noise(0.06, 0.12, 1500);
    noise(0.06, 0.12, 1500);
    tone(660, 0.1, 'square', 0.03, 990, 0.12);
  },
  sling: () => tone(700, 0.08, 'triangle', 0.08, 1400),
  cut: () => noise(0.12, 0.12, 2400),
  fuse: () => noise(0.05, 0.03, 4000),
  door: () => tone(160, 0.3, 'triangle', 0.12, 80),
  thunder: () => {
    noise(1.6, 0.35, 260);
    tone(55, 1.2, 'triangle', 0.15, 30, 0.05);
  },
  splash: () => noise(0.12, 0.04, 2600),
  growl: () => {
    tone(110, 0.35, 'sawtooth', 0.05, 70);
    noise(0.3, 0.05, 400);
  },
  pounce: () => noise(0.16, 0.12, 1800),
  pop: () => tone(300, 0.12, 'square', 0.05, 700),
  puff: () => noise(0.25, 0.07, 1100),
  waves: () => noise(1.4, 0.05, 700),
  sail: () => [392, 494, 587, 784].forEach((f, i) => tone(f, i === 3 ? 0.4 : 0.12, 'triangle', 0.07, undefined, i * 0.1)),
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.5 : 0.14, 'square', 0.05, undefined, i * 0.12)),
};

/**
 * Background music: plays the songs in random order, picking a different one
 * each time a song ends. Browsers only allow it to start after a key press.
 */
const SONGS = ['song1.mp3', 'song2.mp3', 'song3.mp3'];
const MUTE_KEY = 'saltbound.musicMuted';
let song: HTMLAudioElement | null = null;
let current = -1;

function pickNext(): number {
  if (SONGS.length < 2) return 0;
  let next = current;
  while (next === current) next = Math.floor(Math.random() * SONGS.length);
  return next;
}

function playNext() {
  current = pickNext();
  if (!song) {
    song = new Audio();
    song.volume = musicLevel();
    song.addEventListener('ended', () => playNext());
    // a song that fails to load is skipped, not retried forever
    song.addEventListener('error', () => setTimeout(() => !music.muted && prefs.music > 0 && playNext(), 1000));
  }
  song.src = import.meta.env.BASE_URL + 'music/' + SONGS[current];
  if (!music.muted && prefs.music > 0) void song.play().catch(() => {});
}

/** The music volume from the options: 7 of 10 is how loud it was before there were options. */
const musicLevel = () => (prefs.music / 10) * 0.5;

export const music = {
  muted: localStorage.getItem(MUTE_KEY) === '1',
  start() {
    if (this.muted || prefs.music === 0) return;
    if (!song) playNext();
    else if (song.paused) void song.play().catch(() => {});
  },
  /** Applies the music volume from the options. At 0 the song pauses, so it costs nothing. */
  setVolume() {
    if (!song) return this.start();
    song.volume = musicLevel();
    if (prefs.music === 0) song.pause();
    else this.start();
  },
  toggle() {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.muted) song?.pause();
    else this.start();
  },
};
