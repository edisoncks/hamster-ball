/**
 * Fullscreen API helpers. Every function is safe on browsers without support
 * (returns false / resolves quietly). Requests must run inside a user-gesture
 * handler (button click / tap).
 */
interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as WebkitElement;
  const hasApi = typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
  return hasApi && document.fullscreenEnabled !== false;
}

export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as WebkitDocument;
  return Boolean(document.fullscreenElement ?? d.webkitFullscreenElement);
}

export async function requestFullscreen(): Promise<boolean> {
  const el = document.documentElement as WebkitElement;
  try {
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen({ navigationUI: 'hide' });
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
    } else {
      return false;
    }
  } catch {
    return false;
  }
  // Best effort: lock to landscape while fullscreen on phones; ignored elsewhere.
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (orientation && typeof orientation.lock === 'function') await orientation.lock('landscape');
  } catch {
    /* optional */
  }
  return true;
}

export async function exitFullscreen(): Promise<void> {
  const d = document as WebkitDocument;
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    } else if (d.webkitFullscreenElement && typeof d.webkitExitFullscreen === 'function') {
      await d.webkitExitFullscreen();
    }
  } catch {
    /* ignore */
  }
}

/** Toggle fullscreen; resolves to the resulting fullscreen state. */
export async function toggleFullscreen(): Promise<boolean> {
  if (isFullscreen()) {
    await exitFullscreen();
    return false;
  }
  await requestFullscreen();
  return isFullscreen();
}

/** Subscribe to fullscreen enter/exit (including the webkit-prefixed event). */
export function onFullscreenChange(cb: () => void): () => void {
  document.addEventListener('fullscreenchange', cb);
  document.addEventListener('webkitfullscreenchange', cb);
  return () => {
    document.removeEventListener('fullscreenchange', cb);
    document.removeEventListener('webkitfullscreenchange', cb);
  };
}
