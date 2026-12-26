/*** Bound one decoded upload; the JSON request limit covers its base64 form. */
export const UWM_FILE_UPLOAD_POLICY = Object.freeze({
  maximumDecodedByteLength: 10 * 1024 * 1024,
  maximumRequestBodyByteLength: 4 * Math.ceil((10 * 1024 * 1024) / 3) + 1024,
  signedDownloadSeconds: 300,
});

/** Accepted upload media types and the object name extension each one receives. */
export const UWM_FILE_EXTENSIONS: Readonly<Record<string, string>> = {
  'application/json': 'json',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/xml': 'xml',
  'image/heic': 'heic',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'text/csv': 'csv',
  'text/plain': 'txt',
};

/** Scheme of the private file references this host issues. */
export const UWM_FILE_URI_PREFIX = 'uwm-file://';

/** Collection fields that name who recorded something; the host always derives them. */
export const UWM_ACTOR_FIELDS = ['recorded_by', 'reviewed_by', 'shared_by', 'published_by'];

/** Resources whose visible records may be exported. */
export const UWM_EXPORT_RESOURCES = [
  'environmental_observation',
  'field_observation',
  'model_estimate',
  'sample',
  'lab_result',
  'bioassay_result',
  'qa_review',
];

/** Largest number of data rows one laboratory import accepts. */
export const UWM_MAXIMUM_IMPORT_ROWS = 1000;
