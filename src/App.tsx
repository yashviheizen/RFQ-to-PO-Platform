import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layout/AppShell';
import { RequirePermission, RequireInbox, RequireAdministration } from '@/components/RequirePermission';
import { RequireAuth } from '@/components/RequireAuth';

import Login from '@/pages/auth/Login';
import ForgotPassword from '@/pages/auth/ForgotPassword';
import Profile from '@/pages/Profile';
import Settings from '@/pages/Settings';
import Dashboard from '@/pages/Dashboard';
import GlobalInbox from '@/pages/inbox/GlobalInbox';
import ItemMaster from '@/pages/master/ItemMaster';
import ItemGroupMaster from '@/pages/master/ItemGroupMaster';
import DecodificationMasterPage from '@/pages/master/DecodificationMaster';
import ProductLimitations from '@/pages/master/ProductLimitations';
import PartyMaster from '@/pages/master/PartyMaster';
import OfficeMaster from '@/pages/master/OfficeMaster';
import HsnMaster from '@/pages/master/HsnMaster';
import TermsMaster from '@/pages/master/TermsMaster';
import QuotesPending from '@/pages/quotations/QuotesPending';
import QuotesRevisions from '@/pages/quotations/QuotesRevisions';
import QuotationsList from '@/pages/quotations/QuotationsList';
import CreateQuotation from '@/pages/quotations/CreateQuotation';
import Verification from '@/pages/sales-orders/Verification';
import SalesOrdersList from '@/pages/sales-orders/SalesOrdersList';
import SalesOrderRevisions from '@/pages/sales-orders/SalesOrderRevisions';
import CreateSalesOrder from '@/pages/sales-orders/CreateSalesOrder';
import ErpHandoff from '@/pages/erp-handoff/ErpHandoff';
import MisReports from '@/pages/management/MisReports';
import EmployeeMaster from '@/pages/administration/EmployeeMaster';
import RoleManagement from '@/pages/administration/RoleManagement';
import EmailManagement from '@/pages/administration/EmailManagement';
import NotFound from '@/pages/NotFound';

export default function App() {
  return (
    <Routes>
      {/* Public auth routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />

      {/* Everything below requires a mock session */}
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/settings" element={<Settings />} />
        <Route
          path="/dashboard"
          element={
            <RequirePermission module="dashboard">
              <Dashboard />
            </RequirePermission>
          }
        />
        <Route
          path="/inbox"
          element={
            <RequireInbox>
              <GlobalInbox />
            </RequireInbox>
          }
        />

        {/* Masters */}
        <Route
          path="/master/item-groups"
          element={
            <RequirePermission module="item_group_master">
              <ItemGroupMaster />
            </RequirePermission>
          }
        />
        <Route
          path="/master/decodification"
          element={
            <RequirePermission module="decodification_master">
              <DecodificationMasterPage />
            </RequirePermission>
          }
        />
        <Route
          path="/master/limitations"
          element={
            <RequirePermission module="product_limitations">
              <ProductLimitations />
            </RequirePermission>
          }
        />
        <Route
          path="/master/items"
          element={
            <RequirePermission module="item_master">
              <ItemMaster />
            </RequirePermission>
          }
        />
        <Route
          path="/master/parties"
          element={
            <RequirePermission module="party_master">
              <PartyMaster />
            </RequirePermission>
          }
        />
        {/* Employee Master moved under Administration — keep the old deep link
            working rather than 404-ing a bookmark. */}
        <Route path="/master/employees" element={<Navigate to="/administration/employees" replace />} />
        <Route
          path="/master/offices"
          element={
            <RequirePermission module="office_master">
              <OfficeMaster />
            </RequirePermission>
          }
        />
        <Route
          path="/master/hsn"
          element={
            <RequirePermission module="hsn_master">
              <HsnMaster />
            </RequirePermission>
          }
        />
        <Route
          path="/master/terms"
          element={
            <RequirePermission module="tc_master">
              <TermsMaster />
            </RequirePermission>
          }
        />

        {/* Quotations */}
        <Route
          path="/quotations/pending"
          element={
            <RequirePermission module="quotations">
              <QuotesPending />
            </RequirePermission>
          }
        />
        <Route
          path="/quotations/revisions"
          element={
            <RequirePermission module="quotations">
              <QuotesRevisions />
            </RequirePermission>
          }
        />
        <Route
          path="/quotations"
          element={
            <RequirePermission module="quotations">
              <QuotationsList />
            </RequirePermission>
          }
        />
        <Route
          path="/quotations/create"
          element={
            <RequirePermission module="quotations" action="create">
              <CreateQuotation />
            </RequirePermission>
          }
        />

        {/* Sales Orders */}
        <Route
          path="/sales-orders/verification"
          element={
            <RequirePermission module="sales_orders">
              <Verification />
            </RequirePermission>
          }
        />
        <Route
          path="/sales-orders"
          element={
            <RequirePermission module="sales_orders">
              <SalesOrdersList />
            </RequirePermission>
          }
        />
        <Route
          path="/sales-orders/revisions"
          element={
            <RequirePermission module="sales_orders">
              <SalesOrderRevisions />
            </RequirePermission>
          }
        />
        <Route
          path="/sales-orders/create"
          element={
            <RequirePermission module="sales_orders">
              <CreateSalesOrder />
            </RequirePermission>
          }
        />

        {/* ERP Handoff */}
        <Route
          path="/erp-handoff"
          element={
            <RequirePermission module="erp_handoff">
              <ErpHandoff />
            </RequirePermission>
          }
        />

        {/* Management */}
        <Route
          path="/management/mis"
          element={
            <RequirePermission module="mis_reports">
              <MisReports />
            </RequirePermission>
          }
        />

        {/* Administration */}
        <Route
          path="/administration/employees"
          element={
            <RequireAdministration module="employee_master">
              <EmployeeMaster />
            </RequireAdministration>
          }
        />
        <Route
          path="/administration/roles"
          element={
            <RequireAdministration module="role_management">
              <RoleManagement />
            </RequireAdministration>
          }
        />
        <Route
          path="/administration/email"
          element={
            <RequireAdministration module="email_management">
              <EmailManagement />
            </RequireAdministration>
          }
        />

          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
