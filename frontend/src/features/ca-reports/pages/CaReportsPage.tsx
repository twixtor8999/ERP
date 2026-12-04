import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { WholesaleGstReturnsView } from '../components/WholesaleGstReturnsView';
import { WholesaleRegisterView } from '../components/WholesaleRegisterView';
import { syncBackendCrmOrders } from '@/features/crm/data/mockCrmReports';
import { loadExpensesFromApi, saveStoredExpenses } from '@/features/expenses/data/mockExpenses';
import { fetchLiveSkuProducts } from '@/features/products/data/mockProducts';
import { loadCustomersFromApi, saveStoredCustomers } from '@/features/customers/data/mockCustomers';
import {
  loadPurchasesFromApi,
  loadVendorsFromApi,
  saveStoredPurchases,
  saveStoredVendors,
} from '@/features/purchases/data/mockPurchases';

type CaTabKey =
  | 'gstr'
  | 'gstr1'
  | 'gstr2'
  | 'gstr3b'
  | 'gstr9'
  | 'carsal'
  | 'carpur'
  | 'carcdn'
  | 'carexp'
  | 'carhsn'
  | 'cargsm'
  | 'carven'
  | 'carstk'
  | 'carday';

export function CaReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const tabParam = (searchParams.get('tab') || searchParams.get('type') || 'gstr') as CaTabKey;
  const [activeTab, setActiveTab] = useState<CaTabKey>(tabParam);
  const [caSyncTick, setCaSyncTick] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      syncBackendCrmOrders(),
      loadExpensesFromApi().then((list) => {
        if (active && list.length > 0) saveStoredExpenses(list);
      }),
      fetchLiveSkuProducts(),
      loadCustomersFromApi().then((list) => {
        if (active && list.length > 0) saveStoredCustomers(list);
      }),
      loadPurchasesFromApi().then((list) => {
        if (active && list.length > 0) saveStoredPurchases(list);
      }),
      loadVendorsFromApi().then((list) => {
        if (active && list.length > 0) saveStoredVendors(list);
      }),
    ]).then(() => {
      if (active) setCaSyncTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (tabParam) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const handleTabChange = (tab: CaTabKey) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const isGstReturnTab = ['gstr', 'gstr1', 'gstr2', 'gstr3b', 'gstr9'].includes(activeTab);

  const getGstrInitialType = (): '1' | '2' | '3b' | '9' => {
    if (activeTab === 'gstr2') return '2';
    if (activeTab === 'gstr3b') return '3b';
    if (activeTab === 'gstr9') return '9';
    return '1';
  };

  return (
    <div className="space-y-4">
      {/* Render selected view directly driven by sidebar sub-tabs */}
      {isGstReturnTab ? (
        <WholesaleGstReturnsView
          key={`gstr-${caSyncTick}`}
          initialReturnTab={getGstrInitialType()}
          onNavigateToReport={(repId) => handleTabChange(repId as CaTabKey)}
          onBack={() => navigate('/dashboard')}
        />
      ) : (
        <WholesaleRegisterView
          key={`reg-${caSyncTick}`}
          reportId={activeTab}
          onBack={() => navigate('/dashboard')}
        />
      )}
    </div>
  );
}
export default CaReportsPage;
