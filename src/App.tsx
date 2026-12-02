import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout";
import { OrdersPage } from "./pages/Orders";
import { TablesPage } from "./pages/Tables";
import { KitchenPage } from "./pages/Kitchen";
import { InventoryPage } from "./pages/Inventory";
import { AnalyticsPage } from "./pages/Analytics";

export function App() {
  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<OrdersPage />} />
        <Route path="/tables" element={<TablesPage />} />
        <Route path="/kitchen" element={<KitchenPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppLayout>
  );
}
