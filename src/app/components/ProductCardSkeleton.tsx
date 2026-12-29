export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true" className="block">
      <div className="aspect-[3/4] w-full animate-pulse bg-gray-200" />
      <div className="mt-2 mb-2 flex flex-col items-center gap-1.5 px-3 text-center">
        <span className="h-3 w-1/3 animate-pulse bg-gray-200" />
        <span className="h-3 w-4/5 animate-pulse bg-gray-200" />
        <span className="h-3 w-3/5 animate-pulse bg-gray-200" />
        <span className="mt-1 h-4 w-1/2 animate-pulse bg-gray-200" />
        <span className="mt-1 h-4 w-1/3 animate-pulse bg-gray-200" />
      </div>
    </div>
  );
}
