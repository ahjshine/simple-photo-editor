export const XMP_NUMERIC_FIELDS: Record<string, string> = {
  Exposure2012: 'light.exposure',
  Contrast2012: 'light.contrast',
  Shadows2012: 'light.shadows',
  Highlights2012: 'light.highlights',
  Whites2012: 'light.whites',
  Blacks2012: 'light.blacks',
  Temperature: 'wb.temp',
  Tint: 'wb.tint',
  Saturation: 'color.saturation',
  Vibrance: 'color.vibrance',
  Dehaze: 'effects.dehaze',
  Clarity2012: 'effects.clarity',
  Texture: 'effects.texture',
  GrainAmount: 'grain.amount',
  GrainSize: 'grain.size',
  GrainFrequency: 'grain.roughness',
  Sharpness: 'detail.sharpen_amount',
  LuminanceSmoothing: 'detail.nr_luminance',
  ColorNoiseReduction: 'detail.nr_color',
  PostCropVignetteAmount: 'vignette.amount',
  PostCropVignetteMidpoint: 'vignette.midpoint',
  PostCropVignetteRoundness: 'vignette.roundness',
  PostCropVignetteFeather: 'vignette.feather',
  PostCropVignetteHighlightContrast: 'vignette.highlights',
  PerspectiveVertical: 'geometry.vertical',
  PerspectiveHorizontal: 'geometry.horizontal',
  PerspectiveRotate: 'geometry.rotate',
  PerspectiveScale: 'geometry.scale',
  PerspectiveAspect: 'geometry.aspect',
  PerspectiveX: 'geometry.offset_x',
  PerspectiveY: 'geometry.offset_y',
  SharpenRadius: 'detail.sharpen_radius',
  SharpenDetail: 'detail.sharpen_detail',
  SharpenEdgeMasking: 'detail.sharpen_masking',
  LuminanceNoiseReductionDetail: 'detail.nr_detail',
  LuminanceNoiseReductionContrast: 'detail.nr_contrast',
  ColorNoiseReductionDetail: 'detail.nr_color_detail',
  ColorNoiseReductionSmoothness: 'detail.nr_color_smoothness',
  ShadowTint: 'calibration.shadows_tint',
  RedHue: 'calibration.red_hue',
  RedSaturation: 'calibration.red_sat',
  GreenHue: 'calibration.green_hue',
  GreenSaturation: 'calibration.green_sat',
  BlueHue: 'calibration.blue_hue',
  BlueSaturation: 'calibration.blue_sat',
  SplitToningShadowHue: 'grading.shadows.hue',
  SplitToningShadowSaturation: 'grading.shadows.sat',
  SplitToningHighlightHue: 'grading.highlights.hue',
  SplitToningHighlightSaturation: 'grading.highlights.sat',
  SplitToningBalance: 'grading.balance',
  ColorGradeMidtoneHue: 'grading.midtones.hue',
  ColorGradeMidtoneSat: 'grading.midtones.sat',
  ColorGradeGlobalHue: 'grading.global.hue',
  ColorGradeGlobalSat: 'grading.global.sat',
  ColorGradeBlending: 'grading.blending',
  ColorGradeShadowLum: 'grading.shadows.lum',
  ColorGradeMidtoneLum: 'grading.midtones.lum',
  ColorGradeHighlightLum: 'grading.highlights.lum',
  ColorGradeGlobalLum: 'grading.global.lum',
  ParametricShadows: 'curve.shadows',
  ParametricDarks: 'curve.darks',
  ParametricLights: 'curve.lights',
  ParametricHighlights: 'curve.highlights',
  DefringePurpleAmount: 'optics.defringe_purple_amount',
  DefringeGreenAmount: 'optics.defringe_green_amount',
};

for (const b of ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta']) {
  XMP_NUMERIC_FIELDS['GrayMixer' + b] = 'bw_mix.' + b.toLowerCase();
  for (const k of ['Hue', 'Saturation', 'Luminance']) {
    XMP_NUMERIC_FIELDS[k + 'Adjustment' + b] =
      'mixer.' + b.toLowerCase() + '.' + k.toLowerCase().slice(0, 3);
  }
}

export const XMP_REVERSE_FIELDS: Record<string, string> = Object.fromEntries(
  Object.entries(XMP_NUMERIC_FIELDS).map(([xmpKey, devPath]) => [devPath, xmpKey]),
);

export const XMP_BOOL_FIELDS: Record<string, string> = {
  AutoLateralCA: 'optics.remove_ca',
  LensProfileEnable: 'optics.lens_profile',
  ConvertToGrayscale: 'treatment',
  ConstrainCrop: 'geometry.constrain_crop',
};

export const XMP_CURVE_FIELDS: Record<string, string> = {
  ToneCurvePV2012: 'curve.master',
  ToneCurvePV2012Red: 'curve.red',
  ToneCurvePV2012Green: 'curve.green',
  ToneCurvePV2012Blue: 'curve.blue',
};

export const XMP_META_IGNORE = new Set([
  'RDF',
  'Description',
  'xmpmeta',
  'Seq',
  'li',
  'Bag',
  'Alt',
  'Look',
  'Name',
  'Group',
  'CRS',
  'About',
  'Version',
  'ProcessVersion',
  'PresetType',
  'Cluster',
  'UUID',
  'SupportsAmount',
  'SupportsAmount2',
  'SupportsColor',
  'SupportsMonochrome',
  'SupportsHighDynamicRange',
  'SupportsNormalDynamicRange',
  'SupportsSceneReferred',
  'SupportsOutputReferred',
  'RequiresRGBTables',
  'CameraModelRestriction',
  'Copyright',
  'ContactInfo',
  'Parameters',
  'ShortName',
  'SortName',
  'HasSettings',
  'CreatorTool',
  'about',
  'crs',
  'rdf',
  'x',
  'xmptk',
  'xmlns',
]);

export function xmlEscape(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
