import { useState } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import AnnouncementBar from "./components/AnnouncementBar";
import Header from "./components/Header";
import Footer from "./components/Footer";
import ShareModal from "./components/ShareModal";
import ScrollToTopButton from "./components/ScrollToTopButton";
import ScrollHint from "./components/ScrollHint";
import HomePage from "./pages/HomePage";
import CategoryPage from "./pages/CategoryPage";
import CollectionPage from "./pages/CollectionPage";
import ProductDetailPage from "./pages/ProductDetailPage";
import AboutPage from "./pages/AboutPage";
import LocationPage from "./pages/LocationPage";
import LegalPage from "./pages/LegalPage";
import BagPage from "./pages/BagPage";
import NotFoundPage from "./pages/NotFoundPage";
import CatalogLockScreen from "./pages/CatalogLockScreen";
import LockedLocationPage from "./pages/LockedLocationPage";
import { useCatalog } from "./context/CatalogContext";
import { useScrollRestoration } from "./hooks/useScrollRestoration";
import { getCatalogToken, getCatalogMode } from "./lib/access";

export default function App() {
  const [shareOpen, setShareOpen] = useState(false);
  const { settings, homepage, locked } = useCatalog();
  const { pathname } = useLocation();
  useScrollRestoration();

  if (locked || !getCatalogToken()) {
    return (
      <Routes>
        <Route path="/location" element={<LockedLocationPage />} />
        <Route path="*" element={<CatalogLockScreen />} />
      </Routes>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-black">
      {pathname === "/" && settings.announcementEnabled && (
        <AnnouncementBar
          messages={settings.announcementMessages}
          intervalSeconds={settings.announcementIntervalSeconds}
        />
      )}
      <Header
        onShare={() => setShareOpen(true)}
        showShare={settings.showShareButton && getCatalogMode() === "grant"}
      />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/products/:productId" element={<ProductDetailPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/location" element={<LocationPage />} />
          <Route path="/legal/:slug" element={<LegalPage />} />
          <Route path="/shopping-bag" element={<BagPage />} />
          <Route
            path="/new-arrivals"
            element={
              <CollectionPage
                title="New Arrivals"
                query={{ sort: "newest", newWithinDays: settings.newArrivalDays }}
              />
            }
          />
          <Route
            path="/best-sellers"
            element={
              <CollectionPage
                title="Best Sellers"
                productIds={homepage.bestSellerIds}
              />
            }
          />
          <Route
            path="/sale"
            element={
              <CollectionPage
                title="On Sale"
                query={{ onSale: true, sort: "newest" }}
                variant="sale"
              />
            }
          />
          <Route path="/:type/:category" element={<CategoryPage />} />
          <Route path="/:type" element={<CategoryPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <Footer />
      {shareOpen && <ShareModal onClose={() => setShareOpen(false)} />}
      <ScrollToTopButton />
      {pathname === "/" && <ScrollHint />}
    </div>
  );
}
