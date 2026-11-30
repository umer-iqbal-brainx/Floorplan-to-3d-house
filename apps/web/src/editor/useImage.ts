import { useEffect, useState } from 'react';

export type ImageState =
  | { status: 'none' | 'loading' | 'error'; image: null }
  | { status: 'loaded'; image: HTMLImageElement };

/** Load an image element for Konva. */
export function useImage(url: string | undefined): ImageState {
  const [state, setState] = useState<{ url: string | undefined; value: ImageState }>({
    url: undefined,
    value: { status: 'none', image: null },
  });

  useEffect(() => {
    if (!url) return;
    let alive = true;
    const img = new window.Image();
    img.onload = () => alive && setState({ url, value: { status: 'loaded', image: img } });
    img.onerror = () => alive && setState({ url, value: { status: 'error', image: null } });
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);

  if (!url) return { status: 'none', image: null };
  return state.url === url ? state.value : { status: 'loading', image: null };
}
