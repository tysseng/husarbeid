import { useEffect, useState } from "react";
import { loadCompletionImage } from "./cloud";

export function CompletionImage({ src, alt }: { src: string; alt: string }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    setImageUrl(null);
    setFailed(false);
    void loadCompletionImage(src)
      .then((loadedUrl) => {
        if (!active) {
          if (loadedUrl.startsWith("blob:")) URL.revokeObjectURL(loadedUrl);
          return;
        }
        if (loadedUrl.startsWith("blob:")) objectUrl = loadedUrl;
        setImageUrl(loadedUrl);
      })
      .catch((error: unknown) => {
        console.error("Kunne ikke hente oppgavebildet.", error);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) return <span role="img" aria-label="Bildet kunne ikke lastes">⚠️</span>;
  if (!imageUrl) return null;
  return <img src={imageUrl} alt={alt} />;
}
