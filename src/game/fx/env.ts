import { sfx } from '../audio.ts';
import { lightPool } from './art.ts';

export type Weather = 'clear' | 'rain' | 'storm';
export type RGB = [number, number, number];

/**
 * Colour of the daylight through the day. t: 0 is midnight, 0.5 is noon.
 * Multiplying the picture by it makes nights blue and sunsets orange.
 */
const SKY: [number, RGB][] = [
  [0.0, [70, 82, 150]],
  [0.2, [78, 88, 156]],
  [0.25, [240, 160, 150]],
  [0.31, [255, 236, 214]],
  [0.36, [255, 255, 255]],
  [0.68, [255, 255, 255]],
  [0.74, [255, 190, 130]],
  [0.79, [210, 120, 120]],
  [0.84, [92, 90, 164]],
  [0.9, [70, 82, 150]],
  [1.0, [70, 82, 150]],
];

/** How much sun there is (1 by day, 0 at night). Shadows and gulls need it, lights and fireflies need its absence. */
const SUN: [number, number][] = [
  [0.0, 0],
  [0.22, 0],
  [0.32, 1],
  [0.72, 1],
  [0.82, 0],
  [1.0, 0],
];

function sample<T extends number | RGB>(keys: [number, T][], t: number): T {
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t > t1) continue;
    const [t0, v0] = keys[i - 1];
    const k = (t - t0) / (t1 - t0 || 1);
    if (typeof v0 === 'number') return (v0 + ((v1 as number) - v0) * k) as T;
    return (v0 as RGB).map((v, j) => v + ((v1 as RGB)[j] - v) * k) as T;
  }
  return keys[keys.length - 1][1];
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** The clock and the weather. Only outdoor maps show them, but time passes everywhere. */
export class Env {
  /** 0 is midnight, 0.5 is noon. The game starts in the morning. */
  dayT = 0.34;
  /** Seconds for a whole day. */
  dayLength = 600;
  weather: Weather = 'clear';
  /** How hard it is raining right now (0 to 1). It eases towards the weather's target. */
  rain = 0;
  private weatherT = rand(120, 200);
  /** Lightning brightness (1 at a strike, fading). */
  flash = 0;
  private boltT = rand(4, 9);
  private thunderT = -1;

  update(dt: number, outdoor: boolean, dayOn: boolean, weatherOn: boolean) {
    if (dayOn) this.dayT = (this.dayT + dt / this.dayLength) % 1;
    if (!weatherOn) {
      this.rain = 0;
      this.flash = 0;
      return;
    }
    this.weatherT -= dt;
    if (this.weatherT <= 0) {
      if (this.weather === 'clear') {
        this.weather = Math.random() < 0.3 ? 'storm' : 'rain';
        this.weatherT = rand(40, 90);
      } else {
        this.weather = 'clear';
        this.weatherT = rand(120, 240);
      }
    }
    const target = this.weather === 'storm' ? 1 : this.weather === 'rain' ? 0.6 : 0;
    this.rain += Math.sign(target - this.rain) * Math.min(Math.abs(target - this.rain), dt * 0.12);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.thunderT > 0) {
      this.thunderT -= dt;
      if (this.thunderT <= 0 && outdoor) sfx.thunder();
    }
    if (this.weather === 'storm' && this.rain > 0.8) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = rand(5, 13);
        if (outdoor) {
          this.flash = 1;
          this.thunderT = rand(0.3, 1.4);
        }
      }
    }
  }

  /** Sets the weather now (god mode, benchmark). */
  setWeather(w: Weather, instant = false) {
    this.weather = w;
    this.weatherT = w === 'clear' ? rand(120, 240) : rand(60, 120);
    if (instant) this.rain = w === 'storm' ? 1 : w === 'rain' ? 0.6 : 0;
  }

  sun(dayOn: boolean): number {
    return dayOn ? sample(SUN, this.dayT) : 1;
  }

  /** The colour the picture is multiplied by: daylight, dimmed by rain clouds. */
  ambient(dayOn: boolean, weatherOn: boolean): RGB {
    const base: RGB = dayOn ? sample(SKY, this.dayT) : [255, 255, 255];
    const dim = weatherOn ? 1 - 0.32 * this.rain : 1;
    return [base[0] * dim, base[1] * dim, base[2] * dim];
  }

  /** "Morning", "Dusk" and so on, for the god menu. */
  label(): string {
    const h = Math.floor(this.dayT * 24);
    const name = h < 5 ? 'Night' : h < 8 ? 'Dawn' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 20 ? 'Dusk' : 'Night';
    return `${String(h).padStart(2, '0')}:00 ${name}`;
  }
}

export interface Light {
  x: number;
  y: number;
  /** Radius in pixels. */
  r: number;
  /** 0 to 1. */
  a: number;
  kind: 'warm' | 'fire' | 'cool' | 'green';
}

/**
 * The light map: a screen-sized picture filled with the ambient colour, with
 * pools of light added on top, then multiplied over the scene. By day with no
 * clouds it is plain white, so it is skipped and costs nothing.
 */
export class Lighting {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pools: Record<Light['kind'], HTMLCanvasElement> = {
    warm: lightPool([255, 214, 150]),
    fire: lightPool([255, 160, 70]),
    cool: lightPool([220, 230, 255]),
    green: lightPool([200, 255, 120], 16, 3),
  };

  constructor(
    private w: number,
    private h: number,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
  }

  /** Follows the view when the window changes size. */
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
  }

  draw(ctx: CanvasRenderingContext2D, ambient: RGB, lights: Light[], camX: number, camY: number) {
    if (ambient.every((v) => v >= 254)) return;
    const l = this.ctx;
    l.globalCompositeOperation = 'source-over';
    l.globalAlpha = 1;
    l.fillStyle = `rgb(${ambient.map(Math.round).join(',')})`;
    l.fillRect(0, 0, this.w, this.h);
    l.globalCompositeOperation = 'lighter';
    for (const s of lights) {
      const x = s.x - camX;
      const y = s.y - camY;
      if (x + s.r < 0 || y + s.r < 0 || x - s.r > this.w || y - s.r > this.h || s.a <= 0) continue;
      l.globalAlpha = Math.min(1, s.a);
      l.drawImage(this.pools[s.kind], Math.round(x - s.r), Math.round(y - s.r), Math.round(s.r * 2), Math.round(s.r * 2));
    }
    l.globalAlpha = 1;
    l.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(this.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
}
