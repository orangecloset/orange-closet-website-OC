import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { MapPin, Navigation } from "lucide-react";
import { useCatalog } from "../context/CatalogContext";
import { usePageTitle } from "../hooks/usePageTitle";

const StoreMap = lazy(() => import("../components/StoreMap"));

function parseCoordinate(value: string | undefined, min: number, max: number): number | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

export default function LocationPage() {
  const { settings } = useCatalog();
  usePageTitle("Location");

  const locationText = settings.locationText?.trim() ?? "";
  const locationUrl = settings.locationUrl?.trim() ?? "";
  const lat = parseCoordinate(settings.locationLat, -90, 90);
  const lng = parseCoordinate(settings.locationLng, -180, 180);
  const hasMap = lat !== null && lng !== null;

  const googleMapsUrl =
    locationUrl ||
    (hasMap ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : "");

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-wide uppercase">
          Location
        </h1>
        <p className="mt-1 text-xs uppercase tracking-widest text-gray-500">
          Visit us
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 lg:gap-10 items-start">
        <div className="min-w-0">
          <div className="relative isolate border border-gray-100 bg-gray-100 overflow-hidden h-[320px] sm:h-[420px] lg:h-[520px]">
            {hasMap ? (
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center bg-gray-100 text-[10px] uppercase tracking-widest text-gray-400">
                    Loading map...
                  </div>
                }
              >
                <StoreMap
                  lat={lat}
                  lng={lng}
                  label={settings.storeName || "Store location"}
                />
              </Suspense>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-gray-400">
                <MapPin className="h-8 w-8" strokeWidth={1.25} />
                <p className="text-[11px] uppercase tracking-widest">
                  Map position not set
                </p>
              </div>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[10px] uppercase tracking-widest text-gray-400">
            <span>© OpenStreetMap contributors · OpenFreeMap</span>
          </div>
        </div>

        <aside className="border border-gray-200 p-5 sm:p-6">
          <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-3">
            Store
          </p>
          <h2 className="text-lg font-semibold leading-snug">
            {settings.storeName || "Our Store"}
          </h2>
          {locationText && (
            <p className="mt-3 text-sm text-gray-600 leading-relaxed whitespace-pre-line">
              {locationText}
            </p>
          )}
          {googleMapsUrl && (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 border border-black bg-black px-6 py-3 text-[11px] uppercase tracking-widest text-white transition-colors hover:bg-white hover:text-black"
            >
              <Navigation className="h-4 w-4" strokeWidth={1.5} />
              Open in Google Maps
            </a>
          )}
          {hasMap && (
            <p className="mt-4 text-[10px] uppercase tracking-widest text-gray-400">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </p>
          )}
          <Link
            to="/"
            className="mt-6 inline-block text-[11px] uppercase tracking-widest text-gray-500 underline underline-offset-4 hover:text-black transition-colors"
          >
            Continue shopping
          </Link>
        </aside>
      </div>
    </section>
  );
}
