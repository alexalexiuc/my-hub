/**
 * Body measurement keys used in profile and measurement logs.
 */
import { CalorieInputLimits } from './calories';

export const MeasurementTypes = {
  Weight: 'weight',
  Height: 'height',
  Neck: 'neck',
  Waist: 'waist',
  Hips: 'hips',
  Chest: 'chest',
  Bicep: 'bicep',
  BodyFat: 'body_fat',
  Steps: 'steps',
} as const;

export type MeasurementTypeKey = (typeof MeasurementTypes)[keyof typeof MeasurementTypes];
export const measurementTypeKeys = Object.values(MeasurementTypes) as MeasurementTypeKey[];

export type MeasurementTypeDefinition = {
  key: MeasurementTypeKey;
  label: string;
  unit: string;
  /** Smallest plausible value, inclusive. */
  min: number;
  /** Largest plausible value, inclusive. */
  max: number;
};

/*
 * The ranges are deliberately wide. They are there to stop a typo or a broken automation (a weight
 * of −90, a body fat of 150 %) from becoming the "latest" reading every calorie target is built
 * on, not to second-guess a real body.
 */
export const measurementTypeDefinitionsByKey = {
  [MeasurementTypes.Bicep]: { label: 'Bicep', unit: 'cm', min: 5, max: 100 },
  [MeasurementTypes.BodyFat]: { label: 'Body fat', unit: '%', min: 1, max: 75 },
  [MeasurementTypes.Chest]: { label: 'Chest', unit: 'cm', min: 30, max: 250 },
  [MeasurementTypes.Height]: {
    label: 'Height',
    unit: 'cm',
    min: CalorieInputLimits.heightCmMin,
    max: CalorieInputLimits.heightCmMax,
  },
  [MeasurementTypes.Hips]: { label: 'Hips', unit: 'cm', min: 30, max: 250 },
  [MeasurementTypes.Neck]: { label: 'Neck', unit: 'cm', min: 15, max: 80 },
  [MeasurementTypes.Steps]: { label: 'Steps', unit: 'steps', min: 0, max: 200_000 },
  [MeasurementTypes.Waist]: { label: 'Waist', unit: 'cm', min: 30, max: 250 },
  // Weight and height share the profile's bounds, so a value one accepts the other can't refuse.
  [MeasurementTypes.Weight]: {
    label: 'Weight',
    unit: 'kg',
    min: CalorieInputLimits.weightKgMin,
    max: CalorieInputLimits.weightKgMax,
  },
} satisfies Record<MeasurementTypeKey, Omit<MeasurementTypeDefinition, 'key'>>;

export const measurementTypeDefinitions: MeasurementTypeDefinition[] = Object.entries(
  measurementTypeDefinitionsByKey,
).map(([key, value]) => ({ key: key as MeasurementTypeKey, ...value }));

/** Tracks the origin of a measurement row — reusable across tables that need provenance tracking. */
export const MeasurementEntrySources = {
  hub: 'hub',
  automation: 'automation',
  mcp: 'mcp',
} as const;

export type MeasurementEntrySource = (typeof MeasurementEntrySources)[keyof typeof MeasurementEntrySources];
export const measurementEntrySourceValues = Object.values(MeasurementEntrySources) as MeasurementEntrySource[];

/**
 * Measurement photos (one optional photo per measurement, e.g. a progress picture with a weigh-in). Stored on the
 * Hub's disk under `MEASUREMENT_PHOTOS_ROOT/<userId>/<uuid>.<ext>`; the browser downscales before upload, so the
 * size cap only stops oversized originals that skipped that step.
 */
export const MEASUREMENT_PHOTOS_ROOT_DEFAULT = '/app/data/measurement-photos';
export const MEASUREMENT_PHOTO_MAX_MB = 10;
export const MEASUREMENT_PHOTO_MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;
export type MeasurementPhotoMime = keyof typeof MEASUREMENT_PHOTO_MIME_EXTENSIONS;
