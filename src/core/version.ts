/** App version from package.json, injected at build time. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/** Short commit SHA in CI, or a timestamp for local builds. */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/** Human-readable version + build label shown in the UI. */
export function formatVersion(version: string = APP_VERSION, build: string = BUILD_ID): string {
  return `v${version} · ${build}`;
}
