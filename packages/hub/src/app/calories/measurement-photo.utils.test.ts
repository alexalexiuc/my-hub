import { describe, expect, it } from 'vitest';
import { fitWithin, measurementPhotoUrl } from './measurement-photo.utils';

describe('fitWithin', () => {
  it('scales the longest side down to the limit and keeps the aspect ratio', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('never upscales a small photo', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

describe('measurementPhotoUrl', () => {
  it('is null without a photo and cache-busted by the stored path with one', () => {
    expect(measurementPhotoUrl({ id: 3, photoPath: null })).toBeNull();
    expect(measurementPhotoUrl({ id: 3, photoPath: 'u/a b.jpg' })).toBe(
      '/api/calories/measurements/3/photo?v=u%2Fa%20b.jpg',
    );
  });
});
