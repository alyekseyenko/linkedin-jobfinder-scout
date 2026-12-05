import type { AtsPdfCv } from './ats-pdf-export';
import { EXAMPLE_ATS_CV_PRESETS } from './ats-cv-presets.example';

export type AtsCvPresetId =
  | 'applied_ai_fde'
  | 'data_platform_analytics'
  | 'digital_transformation_architect'
  | 'revops_gtm_systems';

export type AtsCvPreset = {
  id: AtsCvPresetId;
  shortLabel: string;
  trackTitle: string;
  targetRoles: string[];
  fileBase: string;
  keywords: string[];
  fitNotes: string;
  cv: AtsPdfCv;
};

const localModules = import.meta.glob('./ats-cv-presets.local.ts', { eager: true }) as Record<
  string,
  { ATS_CV_PRESETS?: AtsCvPreset[] }
>;

const localPresets = Object.values(localModules)[0]?.ATS_CV_PRESETS;

export const ATS_CV_PRESETS: AtsCvPreset[] = localPresets?.length
  ? localPresets
  : (EXAMPLE_ATS_CV_PRESETS as AtsCvPreset[]);
