/*** Define the bounded decoded-media and JSON request limits for local Social Manager uploads. */
export const SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY = Object.freeze({
  maximumDecodedByteLength: 4 * 1024 * 1024,
  maximumRequestBodyByteLength: 4 * Math.ceil((4 * 1024 * 1024) / 3) + 1024,
});
