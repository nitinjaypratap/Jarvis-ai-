import { useEffect, useState } from 'react';
import { ImageOff, Video } from 'lucide-react';
import {
  formatGalleryDuration,
  loadNativeGalleryThumbnail,
  type GalleryMediaItem,
} from '../../utils/jarvisGallery';

interface GalleryThumbnailProps {
  item: GalleryMediaItem;
  sizePx?: number;
  className?: string;
}

/**
 * Lazy-loaded thumbnail renderer for Android content:// URIs (via bounded
 * native thumbnail LRU cache) and browser-picked device files (blob:/data:).
 * Never loads full-resolution originals inside the grid.
 */
export function GalleryThumbnail({
  item,
  sizePx = 320,
  className = '',
}: GalleryThumbnailProps) {
  const [src, setSrc] = useState<string | null>(() =>
    item.uri.startsWith('content://') ? null : item.uri,
  );
  const [failed, setFailed] = useState(!item.uriAccessible);

  useEffect(() => {
    let active = true;
    setFailed(!item.uriAccessible);
    if (!item.uriAccessible) {
      setSrc(null);
      return;
    }
    if (!item.uri.startsWith('content://')) {
      setSrc(item.uri);
      return;
    }
    setSrc(null);
    void loadNativeGalleryThumbnail(item.uri, sizePx).then((dataUrl) => {
      if (!active) return;
      if (dataUrl) setSrc(dataUrl);
      else setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [item.uri, item.uriAccessible, sizePx]);

  if (failed || !src) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-500 ${className}`}
      >
        {item.kind === 'video' ? (
          <Video className="w-5 h-5 text-slate-500" aria-hidden="true" />
        ) : (
          <ImageOff className="w-5 h-5 text-slate-500" aria-hidden="true" />
        )}
        <span className="text-[9px] mt-1 px-1 text-center truncate max-w-full">
          {failed ? 'Unavailable' : 'Loading…'}
        </span>
      </div>
    );
  }

  // Video from Android MediaStore has a JPEG thumbnail dataUrl; browser video uses <video>
  const isPlayableVideoTag = item.kind === 'video' && !src.startsWith('data:image/');

  return (
    <div className={`relative w-full h-full overflow-hidden bg-slate-900 ${className}`}>
      {isPlayableVideoTag ? (
        <video
          src={src}
          muted
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <img
          src={src}
          alt={item.title}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      )}
      {item.kind === 'video' && (
        <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white tabular-nums pointer-events-none">
          <Video className="w-2.5 h-2.5" aria-hidden="true" />
          {item.durationMs > 0 ? formatGalleryDuration(item.durationMs) : 'Video'}
        </span>
      )}
      {item.isArCapture && (
        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/85 border border-cyan-400/50 text-[9px] font-mono text-cyan-300 pointer-events-none">
          AR
        </span>
      )}
    </div>
  );
}
