import { useMemo, useState } from "react";
import { ShoppingBag } from "lucide-react";

type ProductCardImageProps = {
  images: string[];
  alt: string;
  className?: string;
};

export default function ProductCardImage({ images, alt, className }: ProductCardImageProps) {
  const [failed, setFailed] = useState<string[]>([]);

  const validImages = useMemo(
    () => images.filter((src) => !failed.includes(src)),
    [images, failed]
  );

  const currentSrc = validImages[0];

  if (!currentSrc) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-gray-100">
        <ShoppingBag className="w-8 h-8 text-gray-300" />
      </div>
    );
  }

  return (
    <div className="product-card-img-wrap relative w-full h-full">
      <img
        key={`base-${currentSrc}`}
        loading="lazy"
        decoding="async"
        crossOrigin="anonymous"
        draggable={false}
        src={currentSrc}
        alt={alt}
        className={`absolute inset-0 w-full h-full object-cover ${className ?? ""}`}
        onError={() => setFailed((prev) => (prev.includes(currentSrc) ? prev : [...prev, currentSrc]))}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 ease-out"
        style={{ boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.25)" }}
      />
    </div>
  );
}
