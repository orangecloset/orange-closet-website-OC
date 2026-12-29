import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { displayColor, productColorCss } from "../../data/products";
import type { Product, ProductColor } from "../../data/products";
import { getSaleInfo } from "../../data/types";
import ProductCardImage from "./ProductCardImage";

export type ProductCardVariant = "full" | "simple" | "compact" | "sale" | "home";

type ProductCardProps = {
  product: Product;
  variant?: ProductCardVariant;
  preferColor?: string;
};

const MAX_CARD_SWATCHES = 4;

function CardMedia({ product, variant, color }: { product: Product; variant: ProductCardVariant; color: ProductColor }) {
  const soldOut = product.inStock === false;
  const hasSecondImage = color.images.length > 1;
  const saleInfo = getSaleInfo(product.price, product.compareAtPrice);
  const image = (
    <ProductCardImage
      images={color.images}
      alt={`${product.name} - ${color.name}`}
      className="w-full h-full object-cover"
      hoverIndex={hasSecondImage ? 1 : undefined}
      disabled={soldOut}
    />
  );

  if (variant === "compact") {
    return (
      <div className="relative aspect-[3/4] bg-gray-100 overflow-hidden">
        <div className={`w-full h-full${soldOut ? " opacity-50" : ""}`}>{image}</div>
        {soldOut ? (
          <span className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <span className="bg-red-800/90 text-white text-[8px] uppercase tracking-widest font-semibold px-2 py-[3px] whitespace-nowrap border border-red-800/90 leading-none">
              Sold Out
            </span>
          </span>
        ) : saleInfo.onSale ? (
          <span className="absolute top-2 left-2 text-[8px] uppercase tracking-widest font-semibold bg-black text-white px-2 py-[3px] pointer-events-none whitespace-nowrap z-10 border border-black leading-none">
            {saleInfo.label}
          </span>
        ) : product.isNew ? (
          <span className="absolute top-2 left-2 text-[8px] uppercase tracking-widest font-semibold bg-white border border-black text-black px-2 py-[3px] pointer-events-none whitespace-nowrap z-10 leading-none">
            New
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative aspect-[3/4] bg-gray-100 overflow-hidden">
      <div className={`w-full h-full${soldOut ? " opacity-50" : ""}`}>{image}</div>
      {soldOut ? (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <span className="bg-red-800/90 text-white text-[8px] sm:text-[10px] uppercase tracking-widest font-semibold px-2 py-[3px] whitespace-nowrap border border-red-800/90 leading-none">
            Sold Out
          </span>
        </span>
      ) : saleInfo.onSale ? (
        <span className="absolute top-2 left-2 text-[8px] sm:text-[10px] uppercase tracking-widest font-semibold bg-black text-white px-2 py-[3px] pointer-events-none whitespace-nowrap z-10 border border-black leading-none">
          {saleInfo.label}
        </span>
      ) : product.isNew ? (
        <span className="absolute top-2 left-2 text-[8px] sm:text-[10px] uppercase tracking-widest font-semibold bg-white border border-black text-black px-2 py-[3px] pointer-events-none whitespace-nowrap z-10 leading-none">
          New
        </span>
      ) : null}
    </div>
  );
}

function CardBody({
  product,
  variant,
  color,
  onSelectColor,
}: {
  product: Product;
  variant: ProductCardVariant;
  color: ProductColor;
  onSelectColor: (colorName: string) => void;
}) {
  const soldOut = product.inStock === false;
  const dimClass = soldOut ? "opacity-50" : "";

  if (variant === "home") {
    return (
      <div className={`mt-2 text-center text-xs sm:text-sm leading-snug pl-3 pr-1 ${dimClass}`}>
        <p className="text-gray-800 line-clamp-2">
          {product.name} <span className="text-gray-500 capitalize">{color.name}</span>
        </p>
      </div>
    );
  }

  const isMultiColor = product.colors.length > 1;
  const visibleColors = product.colors.slice(0, MAX_CARD_SWATCHES);
  const extraCount = product.colors.length - visibleColors.length;

  const cardText = (
    <>
      <p className="text-gray-900 text-[10px] sm:text-xs">{product.brand}</p>
      <p className="text-gray-800 text-xs sm:text-sm line-clamp-2">{product.name}</p>
      {product.colors.length > 0 && (
        <div
          className="flex items-center justify-center gap-0 sm:gap-1 lg:gap-1.5 mt-1"
          onClick={
            isMultiColor
              ? (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }
              : undefined
          }
        >
          {isMultiColor ? (
            <>
              {visibleColors.map((swatch) => {
                const isSelected = swatch.name === color.name;
                return (
                  <button
                    key={swatch.name}
                    type="button"
                    aria-label={`Select colour ${swatch.name}`}
                    aria-pressed={isSelected}
                    title={swatch.name}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectColor(swatch.name);
                    }}
                    className="p-1.5 lg:p-0.5 rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-black"
                  >
                    <span
                      className={`block w-4 h-4 rounded-full border transition-all ${
                        isSelected
                          ? "border-black ring-1 ring-black ring-offset-1"
                          : "border-gray-300 hover:border-black"
                      }`}
                      style={{ background: productColorCss(swatch) }}
                    />
                  </button>
                );
              })}
              {extraCount > 0 && (
                <span className="text-[10px] sm:text-xs text-gray-500 leading-none ml-0.5">
                  +{extraCount}
                </span>
              )}
            </>
          ) : (
            <span className="p-1.5 lg:p-0.5 inline-flex items-center justify-center">
              <span
                role="img"
                aria-label={color.name}
                title={color.name}
                className="block w-4 h-4 rounded-full border border-gray-300"
                style={{ background: productColorCss(color) }}
              />
            </span>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className={`mt-2 mb-2 text-center text-xs sm:text-sm leading-snug pl-3 pr-1 ${dimClass}`}>
      {cardText}
      <div className="flex items-center justify-center gap-1.5 mt-1">
        <span className="text-gray-900 font-medium text-xs sm:text-sm">{product.price}</span>
        {product.compareAtPrice && (
          <span className="text-gray-400 line-through text-[10px] sm:text-xs">{product.compareAtPrice}</span>
        )}
      </div>
    </div>
  );
}

export default function ProductCard({ product, variant = "full", preferColor }: ProductCardProps) {
  const [selectedColor, setSelectedColor] = useState<string | null>(null);

  useEffect(() => {
    setSelectedColor(null);
  }, [preferColor, product.id]);

  const color = displayColor(product, selectedColor ?? preferColor);
  const navigationColor = selectedColor ?? preferColor;
  const productTo = navigationColor
    ? `/products/${product.id}?color=${encodeURIComponent(navigationColor)}`
    : `/products/${product.id}`;

  return (
    <Link
      to={productTo}
      state={{
        productPreviewImages: color.images.slice(0, 2),
        productPreview: {
          id: product.id,
          name: product.name,
          color: color.name,
          type: product.type,
          category: product.category,
          categoryLabel: product.categoryLabel,
        },
      }}
      className="block group"
    >
      <CardMedia product={product} variant={variant} color={color} />
      <CardBody product={product} variant={variant} color={color} onSelectColor={setSelectedColor} />
    </Link>
  );
}
