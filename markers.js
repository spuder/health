// Which dashboard section each metric key belongs to, plus the blood-marker
// reference ranges. Shared by server.js and the MCP server (mcp-server.js).
//
// BODY/SLEEP/EXERCISE/HEARTRATE are *include* lists for their sections; Labs
// (GET /blood) is the complement of all four, so a section metric missing from
// its list silently surfaces under Labs instead.

export const BODY_METRICS = [
  'weight', 'bmi', 'skeletal_muscle_mass', 'body_fat_mass', 'body_fat',
  'lean_mass', 'visceral_fat', 'bmr', 'total_body_water',
]

// Include list for GET /exercise. `GET /blood` is the complement of the four section
// lists, so anything a client reads but that is missing here silently shows up in Labs —
// which is exactly what happened to hr_hard_minutes (written by POST /exercise, read by
// ExerciseSection) until it was added below.
export const EXERCISE_METRICS = [
  'exercise_minutes', 'workout_minutes', 'workout_count', 'hr_hard_minutes',
  'hr_z1_min', 'hr_z2_min', 'hr_z3_min', 'hr_z4_min', 'hr_z5_min',
]

export const HEARTRATE_METRICS = ['resting_heart_rate', 'hrv', 'heart_rate']

export const SLEEP_METRICS = ['sleep_hours', 'sleep_quality', 'deep_sleep_hours', 'rem_sleep_hours', 'core_sleep_hours', 'awake_hours', 'bedtime', 'wake_time']

// Every metric owned by a non-Labs section. Labs = everything NOT in here.
export const SECTION_METRICS = [...BODY_METRICS, ...SLEEP_METRICS, ...EXERCISE_METRICS, ...HEARTRATE_METRICS]

// Ranges calibrated against Rythm Health's Optimal/Average/Out-of-Range classifications.
// range_low/high = outer boundary (Average zone). optimal_low/high = inner target (Optimal zone).
export const BLOOD_MARKERS = {
  // Hormones — Rythm Health uses optimization targets, not standard lab population ranges
  testosterone: { unit: 'ng/dL', range_low: 300, range_high: 1000, optimal_low: 500, optimal_high: 900 },
  total_testosterone: { unit: 'ng/dL', range_low: 300, range_high: 1000, optimal_low: 500, optimal_high: 900 },
  free_testosterone: { unit: 'pg/mL', range_low: 46, range_high: 224, optimal_low: 120, optimal_high: 180 },
  estrogen: { unit: 'pg/mL', range_low: 10, range_high: 50, optimal_low: 20, optimal_high: 40 },
  estradiol: { unit: 'pg/mL', range_low: 10, range_high: 50, optimal_low: 20, optimal_high: 40 },
  shbg: { unit: 'nmol/L', range_low: 10, range_high: 57, optimal_low: 20, optimal_high: 40 },
  dhea_s: { unit: 'µg/dL', range_low: 80, range_high: 560, optimal_low: 200, optimal_high: 450 },
  cortisol: { unit: 'µg/dL', range_low: 6, range_high: 23, optimal_low: 10, optimal_high: 18 },
  igf1: { unit: 'ng/mL', range_low: 100, range_high: 303, optimal_low: 150, optimal_high: 250 },
  psa: { unit: 'ng/mL', range_low: 0, range_high: 4, optimal_low: 0, optimal_high: 2.5 },
  // Thyroid
  tsh: { unit: 'uIU/mL', range_low: 0.4, range_high: 4.0, optimal_low: 1.0, optimal_high: 2.5 },
  free_t3: { unit: 'pg/mL', range_low: 2.0, range_high: 4.4, optimal_low: 3.0, optimal_high: 4.0 },
  free_t4: { unit: 'ng/dL', range_low: 0.8, range_high: 1.8, optimal_low: 1.1, optimal_high: 1.5 },
  // Lipids — Rythm Health uses stricter optimal targets than standard labs
  total_cholesterol: { unit: 'mg/dL', range_low: 0, range_high: 200, optimal_low: 0, optimal_high: 150 },
  ldl: { unit: 'mg/dL', range_low: 0, range_high: 120, optimal_low: 0, optimal_high: 80 },
  hdl: { unit: 'mg/dL', range_low: 40, range_high: 100, optimal_low: 60, optimal_high: 100 },
  triglycerides: { unit: 'mg/dL', range_low: 0, range_high: 150, optimal_low: 0, optimal_high: 100 },
  apob: { unit: 'mg/dL', range_low: 0, range_high: 90, optimal_low: 0, optimal_high: 70 },
  remnant_cholesterol: { unit: 'mg/dL', range_low: 0, range_high: 30, optimal_low: 0, optimal_high: 18 },
  triglycerides_hdl_ratio: { unit: '', range_low: 0, range_high: 2.0, optimal_low: 0, optimal_high: 1.5 },
  total_cholesterol_hdl_ratio: { unit: '', range_low: 0, range_high: 3.5, optimal_low: 0, optimal_high: 3.0 },
  ldl_apob_ratio: { unit: '', range_low: 1.0, range_high: null, optimal_low: 1.2, optimal_high: null },
  // Blood sugar
  glucose: { unit: 'mg/dL', range_low: 70, range_high: 99, optimal_low: 75, optimal_high: 90 },
  hba1c: { unit: '%', range_low: 0, range_high: 5.7, optimal_low: 0, optimal_high: 5.2 },
  fructosamine: { unit: 'umol/L', range_low: 200, range_high: 285, optimal_low: 200, optimal_high: 270 },
  // Vitamins & minerals
  vitamin_d: { unit: 'ng/mL', range_low: 30, range_high: 100, optimal_low: 50, optimal_high: 80 },
  vitamin_b12: { unit: 'pg/mL', range_low: 200, range_high: 900, optimal_low: 400, optimal_high: 900 },
  ferritin: { unit: 'ng/mL', range_low: 30, range_high: 300, optimal_low: 100, optimal_high: 200 },
  iron: { unit: 'µg/dL', range_low: 60, range_high: 170, optimal_low: 80, optimal_high: 130 },
  magnesium: { unit: 'mg/dL', range_low: 1.7, range_high: 2.2, optimal_low: 1.9, optimal_high: 2.1 },
  calcium: { unit: 'mg/dL', range_low: 8.5, range_high: 10.5, optimal_low: 9.0, optimal_high: 10.0 },
  // Inflammation
  crp: { unit: 'mg/L', range_low: 0, range_high: 3.0, optimal_low: 0, optimal_high: 1.0 },
  hscrp: { unit: 'mg/L', range_low: 0, range_high: 1.0, optimal_low: 0, optimal_high: 0.5 },
  homocysteine: { unit: 'µmol/L', range_low: 0, range_high: 15, optimal_low: 0, optimal_high: 9 },
  // CBC
  white_blood_cells: { unit: '×10³/µL', range_low: 4.5, range_high: 11.0, optimal_low: 5.0, optimal_high: 7.0 },
  red_blood_cells: { unit: '×10⁶/µL', range_low: 4.5, range_high: 5.9, optimal_low: 4.7, optimal_high: 5.5 },
  hemoglobin: { unit: 'g/dL', range_low: 13.5, range_high: 17.5, optimal_low: 14.5, optimal_high: 17.0 },
  hematocrit: { unit: '%', range_low: 41, range_high: 53, optimal_low: 43, optimal_high: 50 },
  platelets: { unit: '×10³/µL', range_low: 150, range_high: 400, optimal_low: 150, optimal_high: 350 },
  neutrophils: { unit: '%', range_low: 40, range_high: 70, optimal_low: 50, optimal_high: 65 },
  lymphocytes: { unit: '%', range_low: 20, range_high: 40, optimal_low: 25, optimal_high: 38 },
  monocytes: { unit: '%', range_low: 2, range_high: 10, optimal_low: 3, optimal_high: 8 },
  eosinophils: { unit: '%', range_low: 0, range_high: 6, optimal_low: 0, optimal_high: 4 },
  basophils: { unit: '%', range_low: 0, range_high: 2, optimal_low: 0, optimal_high: 1 },
  // Metabolic panel
  sodium: { unit: 'mEq/L', range_low: 136, range_high: 145, optimal_low: 138, optimal_high: 142 },
  potassium: { unit: 'mEq/L', range_low: 3.5, range_high: 5.1, optimal_low: 4.0, optimal_high: 4.5 },
  creatinine: { unit: 'mg/dL', range_low: 0.6, range_high: 1.1, optimal_low: 0.7, optimal_high: 1.0 },
  egfr: { unit: 'mL/min', range_low: 60, range_high: 120, optimal_low: 90, optimal_high: 120 },
  bun: { unit: 'mg/dL', range_low: 7, range_high: 20, optimal_low: 10, optimal_high: 18 },
  uric_acid: { unit: 'mg/dL', range_low: 3.5, range_high: 7.0, optimal_low: 3.5, optimal_high: 6.0 },
  albumin: { unit: 'g/dL', range_low: 3.5, range_high: 5.0, optimal_low: 4.0, optimal_high: 5.0 },
  total_protein: { unit: 'g/dL', range_low: 6.0, range_high: 8.3, optimal_low: 6.5, optimal_high: 8.0 },
  globulin: { unit: 'g/dL', range_low: 1.5, range_high: 3.5, optimal_low: 2.0, optimal_high: 3.0 },
  // Liver
  alt: { unit: 'U/L', range_low: 7, range_high: 56, optimal_low: 7, optimal_high: 30 },
  ast: { unit: 'U/L', range_low: 10, range_high: 40, optimal_low: 10, optimal_high: 25 },
  ggt: { unit: 'U/L', range_low: 8, range_high: 40, optimal_low: 8, optimal_high: 25 },
  alkaline_phosphatase: { unit: 'U/L', range_low: 30, range_high: 120, optimal_low: 40, optimal_high: 80 },
  total_bilirubin: { unit: 'mg/dL', range_low: 0.2, range_high: 1.2, optimal_low: 0.2, optimal_high: 0.8 },
  // Semen analysis
  semen_volume: { unit: 'mL', range_low: 1.4, range_high: null },
  semen_ph: { unit: '', range_low: 7.2, range_high: null },
  sperm_progressive_motility: { unit: '%', range_low: 32, range_high: null, optimal_low: 50, optimal_high: null },
  sperm_non_progressive_motility: { unit: '%', range_low: null, range_high: null },
  sperm_non_motile: { unit: '%', range_low: null, range_high: 58 },
  total_sperm_motility: { unit: '%', range_low: 40, range_high: null, optimal_low: 65, optimal_high: null },
  sperm_morphology: { unit: '%', range_low: 4, range_high: null, optimal_low: 14, optimal_high: null },
  sperm_count_per_ml: { unit: 'M/mL', range_low: 15, range_high: null, optimal_low: 100, optimal_high: null },
  total_sperm_count: { unit: 'M', range_low: 39, range_high: null, optimal_low: 200, optimal_high: null },
  total_progressive_sperm_count: { unit: 'M', range_low: 12.5, range_high: null, optimal_low: 40, optimal_high: null },
  // Microplastics
  microplastics_total: { unit: '', range_low: 6, range_high: 21, optimal_low: 0, optimal_high: 6 },
  microplastics_30_70_um: { unit: '', range_low: 1, range_high: 4, optimal_low: 0, optimal_high: 1 },
  microplastics_10_30_um: { unit: '', range_low: 4, range_high: 10, optimal_low: 0, optimal_high: 3 },
  microplastics_under_10_um: { unit: '', range_low: 4, range_high: 12, optimal_low: 0, optimal_high: 3 },
}

// Hardcoded baseline, overlaid with range_low/range_high/unit from marker_configs
// (written by lab PDF import). optimal_low/high only ever come from BLOOD_MARKERS:
// a lab's printed (wider) range never overwrites the tighter optimal zone.
export function markerRanges(db) {
  const markers = structuredClone(BLOOD_MARKERS)
  for (const cfg of db.prepare('SELECT * FROM marker_configs').all()) {
    if (!markers[cfg.metric]) markers[cfg.metric] = {}
    if (cfg.range_low != null) markers[cfg.metric].range_low = cfg.range_low
    if (cfg.range_high != null) markers[cfg.metric].range_high = cfg.range_high
    if (cfg.unit) markers[cfg.metric].unit = cfg.unit
  }
  return markers
}
