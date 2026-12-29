export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true" className="block">
      <div className="skeleton-shimmer aspect-[3/4] w-full" />
      <div className="mt-2 mb-2 flex flex-col items-center gap-1.5 px-3 text-center">
        <span className="skeleton-shimmer h-3 w-1/3" />
        <span className="skeleton-shimmer h-3 w-4/5" />
        <span className="skeleton-shimmer h-3 w-3/5" />
        <div className="mt-1 flex items-center justify-center gap-1.5">
          {Array.from({ length: 3 }, (_, index) => (
            <span
              key={index}
              className="skeleton-shimmer h-4 w-4 rounded-full border border-gray-300"
            />
          ))}
        </div>
        <span className="skeleton-shimmer mt-1 h-4 w-1/2" />
        <span className="skeleton-shimmer mt-1 h-4 w-1/3" />
      </div>
    </div>
  );
}
