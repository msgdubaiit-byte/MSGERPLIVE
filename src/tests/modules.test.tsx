import '@testing-library/jest-dom/vitest'
import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { PDFDocument, PDFName } from 'pdf-lib'
import App from '../App'
import { AuthProvider } from '../context/AuthContext'
import { setAuthToken, clearAuthToken } from '../services/api'
import { db } from '../services/db'
import { isItemAvailableInStock, type SourcingWorksheetData } from '../services/sourcingEngine'
import { parseCustomerSOPDF } from '../services/pdfEngine'
import { HeatNumberCombobox } from '../components/sourcing/HeatNumberCombobox'
import {
  registerUploadedCertificate,
  uploadedCertificatesCache,
  extractNormalizedSize,
} from '../services/certificateVault'

import { CentralizedSoloHub } from '../components/solo/CentralizedSoloHub'
import { ITSystemConfigConsole } from '../components/it/ITSystemConfigConsole'
import { Dashboard } from '../components/dashboard/Dashboard'
import { MasterStock } from '../components/inventory/MasterStock'
import { ItemMaster } from '../components/inventory/ItemMaster'
import { SalesOrderManagement } from '../components/orders/SalesOrderManagement'
import { StockAllocationStudio } from '../components/allocation/StockAllocationStudio'
import { TechnicalSourcingPortal } from '../components/sourcing/TechnicalSourcingPortal'
import { LOCManagementPortal } from '../components/loc/LOCManagementPortal'
import { StickerGeneratorPortal } from '../components/stickers/StickerGeneratorPortal'
import { StorekeeperApprovals } from '../components/approvals/StorekeeperApprovals'
import { MTCManagement } from '../components/mtc/MTCManagement'
import { LocalPurchaseManager } from '../components/localPurchase/LocalPurchaseManager'
import { DispatchManager } from '../components/dispatch/DispatchManager'
import { StockMovementsLedger } from '../components/movements/StockMovementsLedger'
import { ReturnsAndAdjustments } from '../components/returns/ReturnsAndAdjustments'
import { CustomerReportsAnalytics } from '../components/reports/CustomerReportsAnalytics'
import { ReportsCenter } from '../components/reports/ReportsCenter'
import { ExcelStudio } from '../components/excel/ExcelStudio'
import { UserManagement } from '../components/users/UserManagement'
import { AuditLogsView } from '../components/audit/AuditLogsView'
import { SettingsView } from '../components/settings/SettingsView'
import { SummarySheetModal } from '../components/orders/SummarySheetModal'
import { ClearDataModal } from '../components/common/ClearDataModal'
import { HeatTraceabilityModal } from '../components/inventory/HeatTraceabilityModal'
import { OnboardingGuideModal } from '../components/common/OnboardingGuideModal'
import { PDFPreviewModal } from '../components/common/PDFPreviewModal'
import { BulkCertificateUploadModal } from '../components/mtc/BulkCertificateUploadModal'
import { VipAdminCustomizerModal } from '../components/admin/VipAdminCustomizerModal'
import { InPageCertificateTab } from '../components/sourcing/InPageCertificateTab'
import { InPagePurchaseOrderTab } from '../components/sourcing/InPagePurchaseOrderTab'
import { InPageCIPLTab } from '../components/sourcing/InPageCIPLTab'
import { LocalPurchaseAllocationModal } from '../components/sourcing/LocalPurchaseAllocationModal'
import { generateCIPLPdfBytes, generatePackingLabelsPdfBytes } from '../services/ciplDocuments'
import { ERPChatbot } from '../components/chat/ERPChatbot'

const ADMIN_USER = {
  id: 'USR-002',
  employee_name: 'Admin Controller',
  email: 'admin@msgoilfield.ae',
  department: 'Management',
  role: 'super_admin',
  account_status: 'Active',
  allowed_modules: [],
  created_at: '2026-01-01',
}

function mockBackendFetch() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('manifest.json')) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url.includes('/api/auth/me')) {
      return new Response(JSON.stringify({ success: true, user: ADMIN_USER }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url.includes('/api/permissions')) {
      return new Response(
        JSON.stringify({ success: true, customPermissions: {}, granularPermissions: {} }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (url.includes('/api/bootstrap')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            config: db.getSystemConfig(),
            suppliers: db.getSuppliers(),
            customers: db.getCustomers(),
            items: db.getItems(),
            lots: db.getLots(),
            balances: db.getBalances(),
            orders: db.getOrders(),
            mtcs: db.getMTCs(),
            localPurchases: db.getLocalPurchases(),
            movements: db.getMovements(),
            approvals: db.getApprovals(),
            dispatches: db.getDispatches(),
            returns: db.getReturns(),
            adjustments: db.getAdjustments(),
            importJobs: db.getImportJobs(),
            users: db.getUsers(),
            audits: db.getAudits(),
            sourcingDrafts: [],
            locDrafts: [],
            storedFiles: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    return new Response(JSON.stringify({ success: true, drafts: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

describe('All 22 UI Modules, Auth Shell & Interactive Modals', () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    clearAuthToken()
    localStorage.clear()
    sessionStorage.clear()
    await db.resetToDefault()
  })

  it('renders LoginPage when unauthenticated', async () => {
    const { container } = render(<App />)
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/admin@msgoilfield\.ae/i)).toBeInTheDocument()
    })
    expect(container.textContent).toContain('MSG Oilfield')
  })

  it('renders authenticated shell and navigates across sidebar views', async () => {
    mockBackendFetch()
    setAuthToken('test-admin-jwt')

    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('navigation')).toBeInTheDocument()
    })

    const nav = screen.getByRole('navigation')
    // By default only the active/first group (Workspace) is expanded; expand any collapsed groups
    const collapsedHeaders = nav.querySelectorAll('button[aria-expanded="false"]')
    expect(collapsedHeaders.length).toBeGreaterThanOrEqual(4)
    for (const hdr of Array.from(collapsedHeaders)) {
      fireEvent.click(hdr)
    }

    const navButtons = nav.querySelectorAll('button:not([aria-expanded])')
    expect(navButtons.length).toBeGreaterThanOrEqual(15)

    // Navigate through every visible sidebar module button
    for (const btn of Array.from(navButtons)) {
      fireEvent.click(btn)
    }
  })

  it('renders every ERP workspace module cleanly inside AuthProvider', async () => {
    mockBackendFetch()
    setAuthToken('test-admin-jwt')

    const item = db.addItem(
      {
        item_code: 'MOD-ELB-1',
        item_description: '2" Elbow Sch80 WPB',
        material_grade: 'ASTM A234 WPB',
        specification: 'ASME B16.9',
        size: '2" Sch 80',
        uom: 'PCS',
        unit_price_aed: 35,
        is_active: true,
      },
      'admin@msgoilfield.ae'
    ).item!

    db.addStockLot({
      item_id: item.id,
      heat_number: 'HT-MOD-1',
      yom: 2025,
      quantity: 10,
      purchase_type: 'regular',
      supplier_name: 'BENKAN CORPORATION',
      warehouse_location: 'BAY-1',
      userEmail: 'admin@msgoilfield.ae',
    })

    const order = db.createSalesOrder({
      customer_id: 'CUST-STS',
      customer_name: 'STS Bahrain',
      po_number: 'PO-MOD-1',
      required_delivery_date: '2026-12-20',
      items: [
        {
          item_id: item.id,
          item_code: item.item_code,
          item_description: item.item_description,
          uom: 'PCS',
          required_qty: 4,
        },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    const noop = () => {}
    const modules: React.ReactElement[] = [
      <CentralizedSoloHub key="solo_hub" onNavigateTab={noop} onOpenHeatModal={noop} />,
      <ITSystemConfigConsole key="it_console" onNavigateTab={noop} />,
      <Dashboard key="dashboard" onNavigate={noop} onSelectHeat={noop} />,
      <MasterStock key="stock" onSelectHeat={noop} onOpenImport={noop} onPreviewMTC={noop} />,
      <ItemMaster key="items" />,
      <SalesOrderManagement key="orders" onSelectOrder={noop} onNavigateToAllocation={noop} onPreviewMTC={noop} />,
      <StockAllocationStudio key="allocation" preselectedOrderId={order.id} onComplete={noop} />,
      <TechnicalSourcingPortal key="sourcing" />,
      <LOCManagementPortal key="loc" />,
      <StickerGeneratorPortal key="stickers" />,
      <StorekeeperApprovals key="approvals" />,
      <MTCManagement key="mtc" onPreviewMTC={noop} />,
      <LocalPurchaseManager key="local_purchase" onPreviewMTC={noop} />,
      <DispatchManager key="dispatch" />,
      <StockMovementsLedger key="movements" />,
      <ReturnsAndAdjustments key="returns" />,
      <CustomerReportsAnalytics key="reports" onNavigateToSourcing={noop} onPreviewMTC={noop} />,
      <ReportsCenter key="reports_center" />,
      <ExcelStudio key="excel" onPreviewMTC={noop} />,
      <UserManagement key="users" />,
      <AuditLogsView key="audit" />,
      <SettingsView key="settings" />,
      // Modals & Assistant (including closed -> open transitions for hook stability)
      <SummarySheetModal key="sum_closed" isOpen={false} onClose={noop} order={null as any} onOrderUpdated={noop} />,
      <SummarySheetModal key="sum_open" isOpen={true} onClose={noop} order={order} onOrderUpdated={noop} />,
      <ClearDataModal key="clear_modal" isOpen={true} onClose={noop} />,
      <HeatTraceabilityModal key="heat_modal" heatNumber="HT-MOD-1" onClose={noop} onPreviewMTC={noop} />,
      <OnboardingGuideModal key="guide_modal" isOpen={true} forceOpen={true} onClose={noop} />,
      <PDFPreviewModal key="pdf_modal" docName="MTC-1.pdf" itemCode={item.item_code} heatNumber="HT-MOD-1" onClose={noop} />,
      <BulkCertificateUploadModal key="bulk_mtc_modal" isOpen={true} onClose={noop} />,
      <VipAdminCustomizerModal key="vip_modal" isOpen={true} onClose={noop} />,
      <InPageCertificateTab
        key="cert_tab"
        worksheetData={{
          id: 'WS-1',
          client: 'STS Bahrain',
          po_number: 'PO-1',
          msg_ref: 'MSG-1',
          order_date: '2026-11-26',
          currency: 'USD',
          items: [
            {
              id: 'I-1',
              sl_no: 1,
              client_po_item_no: '10',
              description: '2" Elbow Sch80',
              qty: 5,
              uom: 'PCS',
              heat_number: 'HT-MOD-1',
              certificate_number: 'MTC-1',
              make: 'BENKAN',
              remarks: '',
              supplier_name: 'BENKAN CORPORATION',
              supplier_po_number: '',
              hs_code: '73079300',
              country_of_origin: 'Thailand',
              unit_price: 20,
              total_price: 100,
              unit_weight_kg: 1,
              total_net_weight_kg: 5,
              total_gross_weight_kg: 5.5,
              package_type: 'Pallet',
              package_no: '1',
            },
          ],
          saved_at: '2026-11-26',
        }}
        onApply={noop}
        onBack={noop}
        showToast={noop}
      />,
      <InPagePurchaseOrderTab
        key="po_tab"
        worksheetData={{
          id: 'WS-1',
          client: 'STS Bahrain',
          po_number: 'PO-1',
          msg_ref: 'MSG-1',
          order_date: '2026-11-26',
          currency: 'USD',
          items: [
            {
              id: 'I-1',
              sl_no: 1,
              client_po_item_no: '10',
              description: '2" Elbow Sch80',
              qty: 5,
              uom: 'PCS',
              heat_number: 'HT-MOD-1',
              certificate_number: 'MTC-1',
              make: 'BENKAN',
              remarks: '',
              supplier_name: 'BENKAN CORPORATION',
              supplier_po_number: '',
              hs_code: '73079300',
              country_of_origin: 'Thailand',
              unit_price: 20,
              total_price: 100,
              unit_weight_kg: 1,
              total_net_weight_kg: 5,
              total_gross_weight_kg: 5.5,
              package_type: 'Pallet',
              package_no: '1',
            },
          ],
          saved_at: '2026-11-26',
        }}
        selectedItemIds={new Set(['I-1'])}
        onApply={noop}
        onBack={noop}
        showToast={noop}
      />,
      <ERPChatbot key="chatbot" onNavigateTab={noop} onOpenTraceability={noop} onPreviewMTC={noop} />,
    ]

    for (const el of modules) {
      const { unmount, container } = render(<AuthProvider>{el}</AuthProvider>)
      await waitFor(() => {
        expect(container).toBeTruthy()
      })
      unmount()
    }
  })

  it('keeps the selected Operations Hub order synced when opening Sourcing Portal and exposes Uploaded MTC Vault', async () => {
    mockBackendFetch()
    setAuthToken('test-admin-jwt')

    const orderA = db.createSalesOrder({
      customer_id: 'CUST-STS',
      customer_name: 'Client Alpha',
      po_number: 'PO-ALPHA',
      required_delivery_date: '2026-12-20',
      items: [{ item_code: 'ITEM-ALPHA', item_description: 'Alpha Valve', uom: 'PCS', required_qty: 2 }],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    const orderB = db.createSalesOrder({
      customer_id: 'CUST-001',
      customer_name: 'Client Beta',
      po_number: 'PO-BETA',
      required_delivery_date: '2026-12-21',
      items: [{ item_code: 'ITEM-BETA', item_description: 'Beta Flange', uom: 'PCS', required_qty: 5 }],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    // Stale msg_sourcing_active_so_id points to orderA, while activeOrderId is switched to orderB
    localStorage.setItem('msg_sourcing_active_so_id', orderA.id)
    db.setActiveOrderId(orderB.id)

    const { unmount } = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )
    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-BETA')).toBeInTheDocument()
    })
    unmount()

    // Unique SO IDs even across multiple rapid creates + so_number fallback resolution
    const orderC = db.createSalesOrder({
      customer_name: 'OIS MIDDLE EAST',
      so_number: 'MSG-1126-2227',
      po_number: 'PO261393B',
      required_delivery_date: '2026-12-22',
      items: [{ item_code: 'ITEM-OIS', item_description: 'OIS Weld Neck Flange', uom: 'PCS', required_qty: 2 }],
      userEmail: 'admin@msgoilfield.ae',
    }).order!
    expect(orderC.id).not.toBe(orderA.id)
    expect(orderC.id).not.toBe(orderB.id)

    db.setActiveOrderId(orderC.id)
    localStorage.setItem('msg_sourcing_active_so_id', orderC.id)
    localStorage.setItem('msg_sourcing_active_so_number', orderC.so_number)
    const portalOrderCRender = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )
    await waitFor(() => {
      expect(screen.getByDisplayValue('PO261393B')).toBeInTheDocument()
      expect(screen.getByDisplayValue('MSG-1126-2227')).toBeInTheDocument()
    })
    portalOrderCRender.unmount()

    const hubRender = render(
      <AuthProvider>
        <CentralizedSoloHub onNavigateTab={() => {}} onOpenHeatModal={() => {}} />
      </AuthProvider>
    )
    await waitFor(() => {
      expect(screen.getByText(/No Sales Order uploaded yet/i)).toBeInTheDocument()
    })
    expect(screen.queryByText('PO-ALPHA')).not.toBeInTheDocument()
    expect(screen.queryByText('PO-BETA')).not.toBeInTheDocument()
    hubRender.unmount()

    render(
      <AuthProvider>
        <MTCManagement onPreviewMTC={() => {}} />
      </AuthProvider>
    )
    await waitFor(() => {
      expect(screen.getByText(/Uploaded MTC Vault/i)).toBeInTheDocument()
    })
    expect(screen.queryByText(/Registered Stock MTCs/i)).not.toBeInTheDocument()
    expect(screen.getAllByText(/Uploaded PDF File/i).length).toBeGreaterThan(0)
  })

  it('disables preview/download actions when selected item has no heat number or no available MTC', async () => {
    mockBackendFetch()
    uploadedCertificatesCache.clear()
    const validPdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
    registerUploadedCertificate('valid-cert.pdf', validPdfBytes, 'valid-cert.pdf', 'HT-VALID-1')

    const makeItem = (id: string, sl: number, desc: string, heat: string, cert: string) => ({
      id,
      sl_no: sl,
      client_po_item_no: String(sl * 10),
      description: desc,
      qty: 5,
      uom: 'PCS',
      heat_number: heat,
      certificate_number: cert,
      make: 'BENKAN',
      remarks: '',
      supplier_name: 'BENKAN',
      supplier_po_number: '',
      hs_code: '73079300',
      country_of_origin: 'Thailand',
      unit_price: 20,
      total_price: 100,
      unit_weight_kg: 1,
      total_net_weight_kg: 5,
      total_gross_weight_kg: 5.5,
      package_type: 'Pallet',
      package_no: '1',
    })

    const { rerender, unmount } = render(
      <InPageCertificateTab
        worksheetData={{
          id: 'WS-MTC-TEST',
          client: 'Test Client',
          po_number: 'PO-MTC-TEST',
          msg_ref: 'MSG-MTC-TEST',
          order_date: '2026-11-27',
          currency: 'USD',
          items: [
            makeItem('I-VALID', 1, 'Item With MTC', 'HT-VALID-1', 'valid-cert.pdf'),
            makeItem('I-NO-HEAT', 2, 'Item Without Heat', '', ''),
            makeItem('I-NO-MTC', 3, 'Item Missing MTC', 'HT-MISSING-999', ''),
          ],
          saved_at: '2026-11-27',
        }}
        onApply={() => {}}
        onBack={() => {}}
        showToast={() => {}}
      />
    )

    // Row-level Preview and Download buttons: enabled only for Item 1 (has heat + MTC)
    const enabledPreviewBtns = screen.getAllByTitle('Preview certificate with MSG True-Copy stamp')
    const enabledDownloadBtns = screen.getAllByTitle('Download stamped certificate (.pdf)')
    expect(enabledPreviewBtns).toHaveLength(1)
    expect(enabledDownloadBtns).toHaveLength(1)
    expect(enabledPreviewBtns[0]).toBeEnabled()
    expect(enabledDownloadBtns[0]).toBeEnabled()

    const noHeatDisabledBtns = screen.getAllByTitle('Select a Heat Number first')
    expect(noHeatDisabledBtns.length).toBeGreaterThanOrEqual(2)
    noHeatDisabledBtns.forEach(btn => expect(btn).toBeDisabled())

    const noMtcDisabledBtns = screen.getAllByTitle('No MTC certificate available for this item')
    expect(noMtcDisabledBtns).toHaveLength(2)
    noMtcDisabledBtns.forEach(btn => expect(btn).toBeDisabled())

    // Preview modal is closed by default so it does not block the left-hand table
    expect(screen.queryByRole('dialog', { name: /Live Stamped Certificate Preview/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Download All \(\.zip\)/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Download Complete MTC \(\.pdf\)/i })).toBeEnabled()

    // Clicking Preview on Item 1 opens the popup modal with Refresh, Download Stamped MTC, and Close
    fireEvent.click(enabledPreviewBtns[0])
    const dialog = await screen.findByRole('dialog', { name: /Live Stamped Certificate Preview/i })
    expect(dialog).toBeInTheDocument()

    const footerDownload = screen.getByRole('button', { name: /Download Stamped MTC/i })
    const refreshBtn = screen.getByRole('button', { name: /Refresh/i })
    await waitFor(() => {
      expect(footerDownload).toBeEnabled()
      expect(refreshBtn).toBeEnabled()
    })

    // Close button dismisses the preview popup
    fireEvent.click(screen.getByRole('button', { name: /Close preview/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Live Stamped Certificate Preview/i })).not.toBeInTheDocument()
    })

    // When no items in worksheet have an MTC, bulk download buttons are also disabled
    rerender(
      <InPageCertificateTab
        worksheetData={{
          id: 'WS-MTC-NONE',
          client: 'Test Client',
          po_number: 'PO-MTC-NONE',
          msg_ref: 'MSG-MTC-NONE',
          order_date: '2026-11-27',
          currency: 'USD',
          items: [
            makeItem('I-NO-HEAT', 1, 'Item Without Heat', '', ''),
            makeItem('I-NO-MTC', 2, 'Item Missing MTC', 'HT-MISSING-999', ''),
          ],
          saved_at: '2026-11-27',
        }}
        onApply={() => {}}
        onBack={() => {}}
        showToast={() => {}}
      />
    )
    expect(screen.getByRole('button', { name: /Download All \(\.zip\)/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Download Complete MTC \(\.pdf\)/i })).toBeDisabled()

    unmount()
    uploadedCertificatesCache.clear()
  })

  it('disables Sourcing & CIPL worksheet MTC actions for items without heat number or available MTC', async () => {
    mockBackendFetch()
    uploadedCertificatesCache.clear()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const validPdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
    registerUploadedCertificate('valid-cert.pdf', validPdfBytes, 'valid-cert.pdf', 'HT-VALID-1')

    const mixedOrder = db.createSalesOrder({
      customer_name: 'Mixed MTC Client',
      so_number: 'SO-MIXED-MTC',
      po_number: 'PO-MIXED-MTC',
      required_delivery_date: '2026-12-25',
      items: [
        { item_code: 'ITM-1', item_description: 'Valid Fitting', uom: 'PCS', required_qty: 2, heat_number: 'HT-VALID-1' },
        { item_code: 'ITM-2', item_description: 'No Heat Fitting', uom: 'PCS', required_qty: 3, heat_number: '' },
        { item_code: 'ITM-3', item_description: 'Missing MTC Fitting', uom: 'PCS', required_qty: 4, heat_number: 'HT-NO-FILE' },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    db.setActiveOrderId(mixedOrder.id)
    localStorage.setItem('msg_sourcing_active_so_id', mixedOrder.id)

    const mixedRender = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-MIXED-MTC')).toBeInTheDocument()
    })

    // Row 1 (HT-VALID-1 with registered PDF) has enabled MTC view & cert buttons
    expect(screen.getAllByTitle('View, Preview & Download MTC Certificate')).toHaveLength(1)
    expect(screen.getByTitle('View, Preview & Download MTC Certificate')).toBeEnabled()
    expect(screen.getAllByTitle('Create & customize EN 10204 3.1 Certificate for this item')).toHaveLength(1)
    expect(screen.getByTitle('Create & customize EN 10204 3.1 Certificate for this item')).toBeEnabled()

    // Row 2 (no heat) and Row 3 (no MTC file) have disabled MTC actions
    const noHeatButtons = screen.getAllByTitle('Select a Heat Number first')
    expect(noHeatButtons).toHaveLength(2)
    noHeatButtons.forEach(btn => expect(btn).toBeDisabled())

    const noMtcButtons = screen.getAllByTitle('No MTC certificate available for this item')
    expect(noMtcButtons).toHaveLength(2)
    noMtcButtons.forEach(btn => expect(btn).toBeDisabled())

    // 1-Click Direct Download package button is enabled because Row 1 has an MTC
    expect(screen.getByTitle('1-Click Direct Download Complete Stamped MTC Package (.pdf)')).toBeEnabled()
    mixedRender.unmount()

    // Order with no items having an available MTC disables the 1-click package download button
    const emptyMtcOrder = db.createSalesOrder({
      customer_name: 'No MTC Client',
      so_number: 'SO-NO-MTC',
      po_number: 'PO-NO-MTC',
      required_delivery_date: '2026-12-26',
      items: [
        { item_code: 'ITM-4', item_description: 'Unassigned Fitting', uom: 'PCS', required_qty: 1, heat_number: '' },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    db.setActiveOrderId(emptyMtcOrder.id)
    localStorage.setItem('msg_sourcing_active_so_id', emptyMtcOrder.id)

    const emptyRender = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-NO-MTC')).toBeInTheDocument()
    })
    expect(screen.getByTitle('Select a Heat Number with an available MTC first')).toBeDisabled()
    emptyRender.unmount()
    uploadedCertificatesCache.clear()
  })

  it('filters Heat dropdown by item size, displays Stock Qty & YOM, and auto-fills Make & MTC Cert Ref', async () => {
    expect(extractNormalizedSize('FULL COUPLING 1/2" 3000# NPT A105N')).toBe('0.5')
    expect(extractNormalizedSize('CONC RED 4" X 2" SCH.80 A234 WPB')).toBe('4x2')
    expect(extractNormalizedSize('WNRF FLANGE DN150 150# SCH.40 A105N')).toBe('6')
    expect(extractNormalizedSize('BLIND FLANGE RF 1.5, 150# ASA 105N-HN 24-71510')).toBe('1.5')

    const mockManifest = [
      {
        fileName: 'FULL COUPLING 0.5 INCH, 3000#, NPT, A105N, ASME B16.11, HDG- HN-VASB (QTY-25)-2013.pdf',
        url: '/certificates/FULL%20COUPLING%200.5%20INCH.pdf',
        heatNumber: '2013',
        fileSize: 12000,
      },
      {
        fileName: 'WNRF 6 INCH, 150#, SCH.80, A105N MFF-HN-70590.pdf',
        url: '/certificates/WNRF%206%20INCH.pdf',
        heatNumber: '70590',
        fileSize: 15000,
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('manifest.json')) {
        return new Response(JSON.stringify(mockManifest), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    uploadedCertificatesCache.clear()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const item1 = db.addItem({
      item_code: 'CPL-0.5-3000',
      item_description: 'FULL COUPLING 1/2 INCH 3000# NPT A105N',
      material_grade: 'A105N',
      specification: 'ASME B16.11',
      size: '0.5"',
      uom: 'PCS',
      unit_price_aed: 15,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: item1.id,
      heat_number: '2013',
      yom: 2013,
      quantity: 42,
      purchase_type: 'regular',
      supplier_name: 'MELESI',
      warehouse_location: 'YARD-1',
      mtc_ref: mockManifest[0].fileName,
      userEmail: 'admin@msgoilfield.ae',
    })

    const order = db.createSalesOrder({
      customer_name: 'Size Filter Client',
      so_number: 'SO-SIZE-FILTER',
      po_number: 'PO-SIZE-FILTER',
      required_delivery_date: '2026-12-28',
      items: [
        { item_code: 'CPL-0.5-3000', item_description: 'FULL COUPLING 1/2" 3000# NPT A105N', uom: 'PCS', required_qty: 10 },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    db.setActiveOrderId(order.id)
    localStorage.setItem('msg_sourcing_active_so_id', order.id)

    const { unmount } = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-SIZE-FILTER')).toBeInTheDocument()
    })

    // Open Heat dropdown on the Sourcing & CIPL worksheet row
    const dropdownBtn = screen.getByTitle(/Select from authentic Heat Numbers/i)
    fireEvent.click(dropdownBtn)

    // Size filter is active for 0.5": shows heat 2013 with Stock: 42 & YOM: 2013, hides 6" heat 70590
    await waitFor(() => {
      expect(screen.getByText(/Item Size: 0\.5"/i)).toBeInTheDocument()
      expect(screen.getByText('Stock: 42')).toBeInTheDocument()
      expect(screen.getByText('YOM: 2013')).toBeInTheDocument()
    })
    expect(screen.queryByText('70590')).not.toBeInTheDocument()

    // Select heat 2013 option -> auto-fills Heat #, Make/MFR, and MTC Cert Ref
    fireEvent.click(screen.getByText('Stock: 42'))

    await waitFor(() => {
      expect(screen.getByDisplayValue('2013')).toBeInTheDocument()
      expect(screen.getByDisplayValue(mockManifest[0].fileName)).toBeInTheDocument()
      expect(screen.getByDisplayValue('MELESI ITALY')).toBeInTheDocument()
    })

    unmount()
  })

  it('disables Local Purchase for in-stock items and requires L-Code for non-stock items', async () => {
    mockBackendFetch()
    uploadedCertificatesCache.clear()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const stockItem = db.addItem({
      item_code: 'RED-6X3-S40',
      item_description: 'CONC. RED. 6" X 3", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6x3',
      uom: 'PCS',
      unit_price_aed: 92.65,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: stockItem.id,
      heat_number: '65P20M035',
      yom: 2025,
      quantity: 12,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })

    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const onApplyMock = vi.fn()
    const onBackMock = vi.fn()

    const wsData = {
      id: 'WS-LP-TEST',
      client: 'Test Client',
      po_number: 'PO-LP-TEST',
      msg_ref: 'MSG-LP-TEST',
      order_date: '2026-11-27',
      currency: 'USD',
      items: [
        {
          id: 'ROW-IN-STOCK',
          sl_no: 1,
          client_po_item_no: '10',
          description: 'CONC. RED. 6" X 3", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB',
          qty: 4,
          uom: 'PCS',
          heat_number: '65P20M035',
          certificate_number: '',
          make: 'BENKAN THAILAND',
          remarks: '',
          supplier_name: 'STOCK',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: 'Thailand',
          unit_price: 92.65,
          total_price: 370.6,
          unit_weight_kg: 2,
          total_net_weight_kg: 8,
          total_gross_weight_kg: 9,
          package_type: 'Pallet',
          package_no: '1',
        },
        {
          id: 'ROW-NON-STOCK',
          sl_no: 2,
          client_po_item_no: '20',
          description: 'CONC. RED. 8" X 6", SCH.40, NON-STOCK ITEM',
          qty: 2,
          uom: 'PCS',
          heat_number: '',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: '',
          unit_price: 136.5,
          total_price: 273,
          unit_weight_kg: 3,
          total_net_weight_kg: 6,
          total_gross_weight_kg: 7,
          package_type: 'Pallet',
          package_no: '1',
        },
      ],
      saved_at: '2026-11-27',
    }

    const { unmount } = render(
      <InPagePurchaseOrderTab
        worksheetData={wsData}
        selectedItemIds={new Set()}
        onApply={onApplyMock}
        onBack={onBackMock}
        showToast={() => {}}
      />
    )

    // Row 1 (available in stock) MUST NOT appear in Purchase Order selection list
    expect(screen.queryByText(/CONC\. RED\. 6" X 3"/i)).not.toBeInTheDocument()
    expect(screen.getByText(/1 Stock item\(s\) hidden/i)).toBeInTheDocument()

    // Row 2 (non-stock) appears and is checked, with L-Code dropdown
    const eligibleCheckbox = screen.getByTitle('Select non-stock item for Local Purchase')
    expect(eligibleCheckbox).toBeEnabled()
    expect(eligibleCheckbox).toBeChecked()

    const lCodeInput = screen.getByLabelText('L-Code for item 20') as HTMLInputElement
    expect(lCodeInput).toBeEnabled()
    expect(lCodeInput.value).toBe('')

    // Trying to apply without entering an L-Code blocks submission and alerts
    fireEvent.click(screen.getByRole('button', { name: /Apply to Worksheet/i }))
    expect(alertSpy).toHaveBeenCalledWith(expect.stringMatching(/Please select an L-Code/i))
    expect(onApplyMock).not.toHaveBeenCalled()

    // Entering an L-Code allows Apply to Worksheet and persists L-Code on the non-stock item
    fireEvent.change(lCodeInput, { target: { value: 'L-20' } })
    fireEvent.click(screen.getByRole('button', { name: /Apply to Worksheet/i }))
    expect(onApplyMock).toHaveBeenCalledTimes(1)
    const appliedItems = onApplyMock.mock.calls[0][0]
    expect(appliedItems[0].l_code).toBeFalsy()
    expect(appliedItems[1].l_code).toBe('L-20')
    expect(appliedItems[1].is_local).toBe(true)
    expect(appliedItems[1].purchase_type).toBe('local_purchase')

    alertSpy.mockRestore()
    unmount()
  })

  it('supports collapsing the sidebar and toggling full-screen workspace and worksheet modes', async () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const { unmount } = render(<App />)

    await waitFor(() => {
      expect(screen.getByText('MSG Oilfield ERP')).toBeInTheDocument()
    })

    // Sidebar minimize/expand button directly on the sidebar
    fireEvent.click(screen.getByRole('button', { name: /Minimize sidebar/i }))
    expect(screen.queryByText('MSG Oilfield ERP')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Expand sidebar/i }))
    expect(screen.getByText('MSG Oilfield ERP')).toBeInTheDocument()

    // App-level full-screen mode hides sidebar & navbar and shows Exit Full Screen
    fireEvent.click(screen.getByRole('button', { name: /Enable full screen/i }))
    expect(screen.queryByText('MSG Oilfield ERP')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Exit Full Screen/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Exit Full Screen/i }))
    expect(screen.getByText('MSG Oilfield ERP')).toBeInTheDocument()

    // Expand Sales & Fulfillment dropdown, navigate to Sourcing & CIPL, and toggle worksheet full-screen mode
    const salesGroupBtn = screen.getByRole('button', { name: /Sales & Fulfillment/i })
    expect(salesGroupBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(salesGroupBtn)
    expect(salesGroupBtn).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByRole('button', { name: /Sourcing & CIPL/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Full screen worksheet/i })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /Full screen worksheet/i }))
    expect(screen.getByRole('button', { name: /Exit sheet full screen/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Exit sheet full screen/i }))
    expect(screen.getByRole('button', { name: /Full screen worksheet/i })).toBeInTheDocument()

    // Collapsible dropdown groups on the left sidebar: non-active groups start collapsed
    const workspaceGroupBtn = screen.getByRole('button', { name: /^Workspace$/i })
    expect(workspaceGroupBtn).toHaveAttribute('aria-expanded', 'true')

    const inventoryGroupBtn = screen.getByRole('button', { name: /^Inventory$/i })
    expect(inventoryGroupBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /Item Master/i })).not.toBeInTheDocument()

    fireEvent.click(inventoryGroupBtn)
    expect(inventoryGroupBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /Item Master/i })).toBeInTheDocument()

    fireEvent.click(inventoryGroupBtn)
    expect(inventoryGroupBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /Item Master/i })).not.toBeInTheDocument()

    unmount()
  })

  it('allows hiding/showing individual columns, collapsing custom panels, and flipping toolbars left/right', async () => {
    mockBackendFetch()
    localStorage.removeItem('msg_sourcing_show_metadata')
    localStorage.removeItem('msg_sourcing_show_exports')
    localStorage.removeItem('msg_sourcing_toolbar_flip')
    localStorage.removeItem('msg_sourcing_hidden_cols')
    localStorage.removeItem('msg_sourcing_col_order')
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const order = db.createSalesOrder({
      customer_name: 'Layout Test Client',
      so_number: 'SO-LAYOUT-1',
      po_number: 'PO-LAYOUT-1',
      required_delivery_date: '2026-12-28',
      items: [
        { item_code: 'ITM-L1', item_description: '1" Elbow Sch80', uom: 'PCS', required_qty: 2 },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    db.setActiveOrderId(order.id)
    localStorage.setItem('msg_sourcing_active_so_id', order.id)

    const { unmount } = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-LAYOUT-1')).toBeInTheDocument()
    })

    // 1. Hide an individual column header directly via its header button
    expect(screen.getByRole('columnheader', { name: /Packaging \(CIPL\)/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide Packaging (CIPL) column' }))
    expect(screen.queryByRole('columnheader', { name: /Packaging \(CIPL\)/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Customize columns and panels' })).toHaveTextContent('Columns (1 hidden)')

    // 2. Open Customize menu -> reorder a column and reset layout
    fireEvent.click(screen.getByRole('button', { name: 'Customize columns and panels' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Heat Number left' }))
    fireEvent.click(screen.getByRole('button', { name: /Reset/i }))
    expect(screen.getByRole('columnheader', { name: /Packaging \(CIPL\)/i })).toBeInTheDocument()

    // 3. Hide Order Details Panel and Deliverables Panel, then restore them
    fireEvent.click(screen.getByRole('button', { name: /Hide Panel/i }))
    expect(screen.queryByText(/Order Details & Shipping Metadata/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide Deliverables Toolbar panel' }))
    expect(screen.queryByText(/Auto-Detect All \(COO, HS, Wt\)/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /\+ Show Order Details/i }))
    expect(screen.getByText(/Order Details & Shipping Metadata/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /\+ Show Deliverables Toolbar/i }))
    expect(screen.getByText(/Auto-Detect All \(COO, HS, Wt\)/i)).toBeInTheDocument()

    // 4. Flip toolbar left <-> right
    const flipBtn = screen.getByRole('button', { name: 'Flip toolbar side' })
    expect(flipBtn).toHaveTextContent('Flip L/R')
    fireEvent.click(flipBtn)
    expect(flipBtn).toHaveTextContent('Toolbar: Left')
    fireEvent.click(flipBtn)
    expect(flipBtn).toHaveTextContent('Flip L/R')

    unmount()
  })

  it('allows hiding and repositioning the floating ERP Assistant widget without obstructing table controls', async () => {
    const noop = () => {}
    const { container, unmount } = render(
      <AuthProvider>
        <ERPChatbot onNavigateTab={noop} onOpenTraceability={noop} onPreviewMTC={noop} />
      </AuthProvider>
    )

    // Starts visible at bottom-right
    expect(screen.getByText('ERP Assistant')).toBeInTheDocument()
    const wrapper = container.querySelector('[data-assistant-position="bottom-right"]')
    expect(wrapper).not.toBeNull()

    // 1. Reposition via corner picker menu
    fireEvent.click(screen.getByRole('button', { name: 'Reposition ERP Assistant' }))
    fireEvent.click(screen.getByRole('button', { name: /Top Left/i }))
    expect(container.querySelector('[data-assistant-position="top-left"]')).not.toBeNull()
    expect(localStorage.getItem('msg_erp_assistant_position')).toBe('top-left')

    // 2. Hide ERP Assistant via 1-click Hide button
    fireEvent.click(screen.getByRole('button', { name: 'Hide ERP Assistant' }))
    expect(screen.queryByText('Find, Vet & Download')).not.toBeInTheDocument()
    expect(localStorage.getItem('msg_erp_assistant_hidden')).toBe('true')
    const restoreBtn = screen.getByRole('button', { name: 'Show ERP Assistant' })
    expect(restoreBtn).toBeInTheDocument()

    // 3. Restore ERP Assistant and verify drawer header also keeps reposition controls
    fireEvent.click(restoreBtn)
    expect(screen.getByText('Find, Vet & Download')).toBeInTheDocument()
    expect(localStorage.getItem('msg_erp_assistant_hidden')).toBe('false')

    fireEvent.click(screen.getByText('ERP Assistant'))
    expect(screen.getByText('MSG ERP Co-Pilot')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reposition ERP Assistant' }))
    fireEvent.click(screen.getByRole('button', { name: /Bottom Left/i }))
    expect(container.querySelector('[data-assistant-position="bottom-left"]')).not.toBeNull()

    unmount()
  })

  it('keeps stock unchanged on heat selection, deducts only on Apply/Apply Stock Items or Approval, and prevents duplicate allocation', async () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const item = db.addItem({
      item_code: 'CAP-APPLY-6',
      item_description: 'CAP 6", SCH.40, BW, SMLS, A234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6"',
      uom: 'PCS',
      unit_price_aed: 60,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    const lotRes = db.addStockLot({
      item_id: item.id,
      heat_number: '65N10028',
      yom: 2023,
      quantity: 10,
      purchase_type: 'regular',
      supplier_name: 'BENKAN',
      warehouse_location: 'Yard-1',
      mtc_ref: 'MTC-65N10028.pdf',
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(lotRes.success).toBe(true)

    const created = db.createSalesOrder({
      customer_id: 'CUST-STS',
      customer_name: 'Apply Test Client',
      so_number: 'SO-APPLY-1',
      po_number: 'PO-APPLY-1',
      required_delivery_date: '2026-12-30',
      items: [
        {
          item_id: item.id,
          item_code: item.item_code,
          item_description: item.item_description,
          required_qty: 6,
          client_po_item_no: '1',
          position: 1,
          supplier_name: 'STOCK',
        },
        {
          item_id: item.id,
          item_code: item.item_code,
          item_description: item.item_description,
          required_qty: 6,
          client_po_item_no: '2',
          position: 2,
          supplier_name: 'STOCK',
        },
      ],
      userEmail: 'sales@msg.ae',
    })
    expect(created.success).toBe(true)
    db.setActiveOrderId(created.order!.id)
    localStorage.setItem('msg_sourcing_active_so_id', created.order!.id)

    const { unmount } = render(
      <AuthProvider>
        <TechnicalSourcingPortal />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByDisplayValue('PO-APPLY-1')).toBeInTheDocument()
    })

    // 1. Selecting heat number before clicking Apply keeps stock unchanged at 10
    const heatInputs = screen.getAllByPlaceholderText('Select / type Heat #')
    fireEvent.change(heatInputs[0], { target: { value: '65N10028' } })
    expect(db.getAvailableStockQtyForHeat('65N10028')).toBe(10)

    // 2. Clicking per-item Apply deducts 6 -> remaining available becomes 4
    const applyRow1 = screen.getByRole('button', { name: 'Apply stock item 1' })
    fireEvent.click(applyRow1)
    expect(db.getAvailableStockQtyForHeat('65N10028')).toBe(4)
    expect(screen.getByRole('button', { name: 'Apply stock item 1' })).toHaveTextContent('Applied')
    expect(screen.getByRole('button', { name: 'Apply stock item 1' })).toBeDisabled()

    // 3. Selecting same heat on row 2 (qty 6 > remaining 4) and clicking Apply Stock Items rejects over-allocation
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const refreshedInputs = screen.getAllByPlaceholderText('Select / type Heat #')
    fireEvent.change(refreshedInputs[1], { target: { value: '65N10028' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Stock Items' }))

    expect(alertSpy).toHaveBeenCalled()
    expect(db.getAvailableStockQtyForHeat('65N10028')).toBe(4)
    alertSpy.mockRestore()

    // 4. Subsequent order with selected heat deducts remaining stock upon Storekeeper Approval
    const order2 = db.createSalesOrder({
      customer_id: 'CUST-STS',
      customer_name: 'Approve Deduct Client',
      so_number: 'SO-APPLY-2',
      po_number: 'PO-APPLY-2',
      required_delivery_date: '2026-12-31',
      items: [
        {
          item_id: item.id,
          item_code: item.item_code,
          item_description: item.item_description,
          heat_number: '65N10028',
          required_qty: 3,
          client_po_item_no: '1',
          position: 1,
          supplier_name: 'STOCK',
        },
      ],
      userEmail: 'sales@msg.ae',
    }).order!
    expect(db.getAvailableStockQtyForHeat('65N10028')).toBe(4)
    const appRes = db.storekeeperApprove(order2.id, 'Tariq Yard-1', 'Approved', 'Verified physical count')
    expect(appRes.success).toBe(true)
    expect(db.getAvailableStockQtyForHeat('65N10028')).toBe(1)

    unmount()
  })

  it('supports Create Purchase Order popup workflow: hides stock items, retains checkboxes on Add More Items, calculates costing, and excludes created PO items from subsequent lists', async () => {
    mockBackendFetch()
    uploadedCertificatesCache.clear()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const stockItem = db.addItem({
      item_code: 'CAP-STK-4',
      item_description: 'CAP 4" SCH.40 IN-STOCK FITTING',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '4"',
      uom: 'PCS',
      unit_price_aed: 45,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: stockItem.id,
      heat_number: 'STK-HT-400',
      yom: 2025,
      quantity: 20,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })

    let worksheetState: SourcingWorksheetData = {
      id: 'WS-PO-FLOW',
      client: 'Qatar Energy Contractor',
      po_number: 'CLIENT-PO-88',
      msg_ref: 'MSG-26-88',
      order_date: '2026-11-27',
      currency: 'AED' as const,
      items: [
        {
          id: 'ROW-STOCK',
          sl_no: 1,
          client_po_item_no: '10',
          description: 'CAP 4" SCH.40 IN-STOCK FITTING',
          qty: 5,
          uom: 'PCS',
          heat_number: 'STK-HT-400',
          certificate_number: '',
          make: 'BENKAN',
          remarks: '',
          supplier_name: 'STOCK',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: 'Thailand',
          unit_price: 45,
          total_price: 225,
          unit_weight_kg: 1,
          total_net_weight_kg: 5,
          total_gross_weight_kg: 6,
          package_type: 'Pallet',
          package_no: '1',
        },
        {
          id: 'ROW-LCODE',
          sl_no: 2,
          client_po_item_no: '20',
          description: 'CUSTOM MACHINED FLANGE L-CODE ITEM',
          qty: 10,
          uom: 'PCS',
          heat_number: '',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079100',
          country_of_origin: '',
          unit_price: 0,
          total_price: 0,
          unit_weight_kg: 2,
          total_net_weight_kg: 20,
          total_gross_weight_kg: 23,
          package_type: 'Pallet',
          package_no: '1',
          l_code: 'L-20',
          is_local: true,
          purchase_type: 'local_purchase' as const,
        },
        {
          id: 'ROW-NONSTK',
          sl_no: 3,
          client_po_item_no: '30',
          description: 'NON-STOCK SPECIAL REDUCER',
          qty: 8,
          uom: 'PCS',
          heat_number: '',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: '',
          unit_price: 0,
          total_price: 0,
          unit_weight_kg: 2,
          total_net_weight_kg: 16,
          total_gross_weight_kg: 18,
          package_type: 'Pallet',
          package_no: '1',
        },
      ],
      saved_at: '2026-11-27',
    }

    const Wrapper = () => {
      const [ws, setWs] = React.useState(worksheetState)
      return (
        <InPagePurchaseOrderTab
          worksheetData={ws}
          selectedItemIds={new Set(['ROW-LCODE', 'ROW-NONSTK'])}
          onApply={(updated) => {
            worksheetState = { ...ws, items: updated }
            setWs(worksheetState)
          }}
          onBack={() => {}}
          showToast={() => {}}
        />
      )
    }

    const { unmount } = render(<Wrapper />)

    // 1. Only L-Code and Non-Stock items appear; Stock item does not appear
    expect(screen.queryByText(/CAP 4" SCH\.40 IN-STOCK FITTING/i)).not.toBeInTheDocument()
    expect(screen.getByText(/CUSTOM MACHINED FLANGE L-CODE ITEM/i)).toBeInTheDocument()
    expect(screen.getByText(/NON-STOCK SPECIAL REDUCER/i)).toBeInTheDocument()

    // 2. Open Create PO popup showing only selected items
    fireEvent.click(screen.getAllByRole('button', { name: /Create PO/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Create PO Modal' })
    expect(dialog).toBeInTheDocument()

    // 3. Remove Item 30 from popup, enter Supplier Unit Price 125 for Item 20 with partial PO Qty 6
    fireEvent.click(screen.getByRole('button', { name: 'Remove Item 30' }))
    expect(screen.queryByRole('button', { name: 'Remove Item 30' })).not.toBeInTheDocument()

    // Click Add More Items -> returns to selection page while Item 20 stays checked & Item 30 is unchecked
    fireEvent.click(screen.getAllByRole('button', { name: 'Add More Items' })[0])
    expect(screen.queryByRole('dialog', { name: 'Create PO Modal' })).not.toBeInTheDocument()
    const checkboxes = screen.getAllByTitle('Select non-stock item for Local Purchase') as HTMLInputElement[]
    expect(checkboxes[0]).toBeChecked()
    expect(checkboxes[1]).not.toBeChecked()

    // Reopen Create PO popup, set Supplier Unit Price = 125 & partial PO Qty = 6 on Item 20
    fireEvent.click(screen.getAllByRole('button', { name: /Create PO/i })[0])
    fireEvent.change(screen.getByLabelText('Popup PO Qty for item 20'), { target: { value: '6' } })
    fireEvent.change(screen.getByLabelText('Supplier Unit Price for item 20'), { target: { value: '125' } })
    expect(screen.getAllByText(/AED 750\.00/i).length).toBeGreaterThanOrEqual(2)

    // Confirm & Create PO -> partial PO (6 of 10) leaves ONLY remaining 4 pending for Item 20 + Item 30
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Create PO/i }))

    await waitFor(() => {
      // Ordered slice (6) does NOT appear; pending qty (4) & remaining non-stock item (8) appear
      expect(screen.getByText(/4 PCS/)).toBeInTheDocument()
      expect(screen.getByText(/8 PCS/)).toBeInTheDocument()
      expect(screen.queryByText(/6 PCS/)).not.toBeInTheDocument()
    })
    const createdSlice = worksheetState.items.find(it => it.po_created)
    expect(createdSlice?.supplier_unit_price).toBe(125)
    expect(createdSlice?.supplier_total_price).toBe(750)

    unmount()
  })

  it('provides supplier-wise PO tabs, receipt Heat/Cert entry, item rejection with reason, and Rejected Items reorder into New or Existing PO with traceability', async () => {
    mockBackendFetch()
    uploadedCertificatesCache.clear()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    let wsItems: any[] = [
      {
        id: 'SUPP-A-1',
        sl_no: 1,
        client_po_item_no: '1',
        description: 'MACHINED ELBOW 4" SCH.40',
        qty: 5,
        uom: 'PCS',
        heat_number: '',
        certificate_number: '',
        make: '',
        remarks: '',
        supplier_name: 'AL GHAITH OILFIELD SUPPLIES',
        supplier_po_number: 'LP-PO-2611-01',
        hs_code: '73079300',
        country_of_origin: '',
        unit_price: 100,
        total_price: 500,
        supplier_unit_price: 100,
        supplier_total_price: 500,
        unit_weight_kg: 2,
        total_net_weight_kg: 10,
        total_gross_weight_kg: 11.5,
        package_type: 'Pallet',
        package_no: '1',
        l_code: 'L-1',
        is_local: true,
        purchase_type: 'local_purchase',
        po_created: true,
        po_ordered_qty: 5,
      },
      {
        id: 'SUPP-B-1',
        sl_no: 2,
        client_po_item_no: '2',
        description: 'CUSTOM FLANGE 6" 300#',
        qty: 4,
        uom: 'PCS',
        heat_number: 'HT-B-99',
        certificate_number: 'MTC-B-99.pdf',
        make: '',
        remarks: '',
        supplier_name: 'PETROTECH ENGINEERING SERVICES',
        supplier_po_number: 'LP-PO-2611-02',
        hs_code: '73079100',
        country_of_origin: '',
        unit_price: 150,
        total_price: 600,
        supplier_unit_price: 150,
        supplier_total_price: 600,
        unit_weight_kg: 3,
        total_net_weight_kg: 12,
        total_gross_weight_kg: 13.8,
        package_type: 'Pallet',
        package_no: '1',
        l_code: 'L-2',
        is_local: true,
        purchase_type: 'local_purchase',
        po_created: true,
        po_ordered_qty: 4,
      },
    ]

    const wsBase = {
      id: 'WS-SUPP-REJECT',
      client: 'Client X',
      po_number: 'PO-CLIENT-99',
      msg_ref: 'MSG-26-99',
      order_date: '2026-11-27',
      currency: 'AED' as const,
      items: wsItems,
      saved_at: '2026-11-27',
    }

    const Wrapper = () => {
      const [itemsState, setItemsState] = React.useState(wsItems)
      return (
        <InPagePurchaseOrderTab
          worksheetData={{ ...wsBase, items: itemsState }}
          selectedItemIds={new Set()}
          onApply={(updated) => {
            wsItems = updated
            setItemsState(updated)
          }}
          onBack={() => {}}
          showToast={() => {}}
        />
      )
    }

    const { unmount } = render(<Wrapper />)

    // 1. Separate supplier tabs are visible
    const suppATab = screen.getByRole('button', { name: /AL GHAITH OILFIELD SUPPLIES/i })
    const suppBTab = screen.getByRole('button', { name: /PETROTECH ENGINEERING SERVICES/i })
    expect(suppATab).toBeInTheDocument()
    expect(suppBTab).toBeInTheDocument()

    // 2. Open Supplier A tab -> enter received Heat Number & Certificate Number
    fireEvent.click(suppATab)
    fireEvent.change(screen.getByLabelText('Receipt Heat Number for item 1'), { target: { value: 'HT-REC-01' } })
    fireEvent.change(screen.getByLabelText('Receipt Certificate Number for item 1'), { target: { value: 'CERT-REC-01.pdf' } })
    expect(wsItems.find(x => x.id === 'SUPP-A-1')?.heat_number).toBe('HT-REC-01')
    expect(wsItems.find(x => x.id === 'SUPP-A-1')?.certificate_number).toBe('CERT-REC-01.pdf')

    // 3. Reject item with discrepancy reason -> disappears from Supplier A active list and appears under Rejected Items tab
    fireEvent.click(screen.getByRole('button', { name: 'Reject item 1' }))
    expect(screen.getByRole('dialog', { name: 'Reject Material Modal' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Rejection Reason'), { target: { value: 'Certificate heat mismatch on inspection' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reject' }))

    // Switch to Rejected Items tab -> pending rejected item appears with original PO & reason
    fireEvent.click(screen.getByRole('button', { name: /Rejected Items/i }))
    expect(screen.getByText(/Certificate heat mismatch on inspection/i)).toBeInTheDocument()
    expect(screen.getByText('LP-PO-2611-01')).toBeInTheDocument()

    // 4. Add rejected item to Existing PO (PETROTECH ENGINEERING SERVICES -> LP-PO-2611-02)
    fireEvent.click(screen.getByLabelText('Select rejected item 1'))
    fireEvent.change(screen.getByLabelText('Existing Purchase Order Dropdown'), { target: { value: 'LP-PO-2611-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to Existing Purchase Order' }))

    // Rejected item is removed from pending list and retained in traceability log with Original PO -> Reason -> Replacement PO
    expect(screen.getByText(/No rejected items pending reorder/i)).toBeInTheDocument()
    expect(screen.getByText(/Rejected Material Traceability/i)).toBeInTheDocument()
    expect(screen.getAllByText('LP-PO-2611-01').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('LP-PO-2611-02').length).toBeGreaterThanOrEqual(1)

    unmount()
  })

  it('creates multiple POs across 3 vendors (3 from V1, 2 from V2, 5 from V3 out of 10 items), preserves sequential edits, and displays Created POs clearly', async () => {
    mockBackendFetch()
    await db.resetToDefault()
    setAuthToken('mock-token-admin')

    let wsItems: any[] = Array.from({ length: 10 }, (_, idx) => {
      const n = idx + 1
      return {
        id: `MV-ITEM-${n}`,
        sl_no: n,
        client_po_item_no: String(n),
        description: `NON-STOCK CUSTOM VALVE #${n}`,
        qty: n,
        uom: 'PCS',
        heat_number: '',
        certificate_number: '',
        make: '',
        remarks: '',
        supplier_name: '',
        supplier_po_number: '',
        hs_code: '84818000',
        country_of_origin: '',
        unit_price: 100,
        total_price: n * 100,
        unit_weight_kg: 1,
        total_net_weight_kg: n,
        total_gross_weight_kg: n * 1.15,
        package_type: 'Pallet',
        package_no: '1',
        l_code: `L-${n}`,
        is_local: true,
        purchase_type: 'local_purchase' as const,
      }
    })

    const wsBase = {
      id: 'WS-MULTI-VENDOR',
      client: 'Client Multi',
      po_number: 'PO-CLIENT-10',
      msg_ref: 'MSG-26-10',
      order_date: '2026-12-02',
      currency: 'AED' as const,
      items: wsItems,
      saved_at: '2026-12-02',
    }

    const Wrapper = () => {
      const [itemsState, setItemsState] = React.useState(wsItems)
      return (
        <InPagePurchaseOrderTab
          worksheetData={{ ...wsBase, items: itemsState }}
          selectedItemIds={new Set(itemsState.map(i => i.id))}
          onApply={(updated) => {
            wsItems = updated
            setItemsState(updated)
          }}
          onBack={() => {}}
          showToast={() => {}}
        />
      )
    }

    const { unmount } = render(<Wrapper />)

    // Assign 3 items to V1, 2 items to V2, 5 items to V3
    for (let i = 1; i <= 3; i++) {
      fireEvent.change(screen.getByLabelText(`Vendor for item ${i}`), {
        target: { value: 'AL GHAITH OILFIELD SUPPLIES' },
      })
    }
    for (let i = 4; i <= 5; i++) {
      fireEvent.change(screen.getByLabelText(`Vendor for item ${i}`), {
        target: { value: 'PETROTECH ENGINEERING SERVICES' },
      })
    }
    for (let i = 6; i <= 10; i++) {
      fireEvent.change(screen.getByLabelText(`Vendor for item ${i}`), {
        target: { value: 'AL SHARQ FABRICATORS LLC' },
      })
    }

    // Verify 3 distinct POs are planned automatically
    expect(screen.getByText(/Multi-Vendor PO Plan \(3 separate POs\)/i)).toBeInTheDocument()
    const poV1Input = screen.getByLabelText('Vendor PO Number for AL GHAITH OILFIELD SUPPLIES') as HTMLInputElement
    const poV2Input = screen.getByLabelText('Vendor PO Number for PETROTECH ENGINEERING SERVICES') as HTMLInputElement
    const poV3Input = screen.getByLabelText('Vendor PO Number for AL SHARQ FABRICATORS LLC') as HTMLInputElement
    expect(poV1Input.value).not.toBe(poV2Input.value)
    expect(poV2Input.value).not.toBe(poV3Input.value)
    expect(poV1Input.value).not.toBe(poV3Input.value)

    // Open Create PO popup -> shows 3 Vendor PO sections
    fireEvent.click(screen.getByRole('button', { name: /Create 3 POs \(10\)/i }))
    expect(screen.getByRole('dialog', { name: 'Create PO Modal' })).toBeInTheDocument()
    expect(screen.getByText(/Create 3 Purchase Orders — 10 Selected Items/i)).toBeInTheDocument()

    // Confirm & Create 3 POs -> creates all 3 POs and switches to Created POs view
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Create 3 POs/i }))

    await waitFor(() => {
      expect(screen.getByText(/Created Purchase Orders \(3\)/i)).toBeInTheDocument()
    })

    // Verify each vendor received the exact expected items and distinct PO numbers
    const v1Items = wsItems.filter(it => it.supplier_name === 'AL GHAITH OILFIELD SUPPLIES' && it.po_created)
    const v2Items = wsItems.filter(it => it.supplier_name === 'PETROTECH ENGINEERING SERVICES' && it.po_created)
    const v3Items = wsItems.filter(it => it.supplier_name === 'AL SHARQ FABRICATORS LLC' && it.po_created)
    expect(v1Items).toHaveLength(3)
    expect(v2Items).toHaveLength(2)
    expect(v3Items).toHaveLength(5)
    expect(new Set([v1Items[0].supplier_po_number, v2Items[0].supplier_po_number, v3Items[0].supplier_po_number]).size).toBe(3)

    // Created POs view clearly shows all 3 PO cards with item counts and export actions
    expect(screen.getByText(/3 Item\(s\)/i)).toBeInTheDocument()
    expect(screen.getByText(/2 Item\(s\)/i)).toBeInTheDocument()
    expect(screen.getByText(/5 Item\(s\)/i)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /PO \(\.pdf\)/i })).toHaveLength(3)

    // Filter Created POs by Vendor V2 narrows down cleanly
    fireEvent.change(screen.getByPlaceholderText(/Filter by PO #, Vendor, L-Code/i), {
      target: { value: 'PETROTECH' },
    })
    expect(screen.getByText(/2 Item\(s\)/i)).toBeInTheDocument()
    expect(screen.queryByText(/5 Item\(s\)/i)).not.toBeInTheDocument()

    unmount()
  })

  it('preserves pending drafts on remaining items during sequential PO creation and generates distinct PO numbers per vendor in LocalPurchaseAllocationModal', async () => {
    mockBackendFetch()
    await db.resetToDefault()
    setAuthToken('mock-token-admin')

    let wsItems: any[] = [
      {
        id: 'SEQ-1',
        sl_no: 1,
        client_po_item_no: '10',
        description: 'NON-STOCK ITEM 10',
        qty: 2,
        uom: 'PCS',
        heat_number: '',
        certificate_number: '',
        make: '',
        remarks: '',
        supplier_name: '',
        supplier_po_number: '',
        hs_code: '73079300',
        country_of_origin: '',
        unit_price: 50,
        total_price: 100,
        unit_weight_kg: 1,
        total_net_weight_kg: 2,
        total_gross_weight_kg: 2.3,
        package_no: '1',
        l_code: 'L-10',
        is_local: true,
        purchase_type: 'local_purchase' as const,
      },
      {
        id: 'SEQ-2',
        sl_no: 2,
        client_po_item_no: '20',
        description: 'NON-STOCK ITEM 20',
        qty: 3,
        uom: 'PCS',
        heat_number: '',
        certificate_number: '',
        make: '',
        remarks: '',
        supplier_name: '',
        supplier_po_number: '',
        hs_code: '73079300',
        country_of_origin: '',
        unit_price: 0,
        total_price: 0,
        unit_weight_kg: 1,
        total_net_weight_kg: 3,
        total_gross_weight_kg: 3.45,
        package_no: '1',
        l_code: '',
        is_local: true,
        purchase_type: 'local_purchase' as const,
      },
    ]

    const Wrapper = () => {
      const [itemsState, setItemsState] = React.useState(wsItems)
      return (
        <InPagePurchaseOrderTab
          worksheetData={{
            id: 'WS-SEQ',
            client: 'Client Seq',
            po_number: 'PO-SEQ',
            msg_ref: 'MSG-SEQ',
            currency: 'AED',
            items: itemsState,
          }}
          selectedItemIds={new Set(['SEQ-1', 'SEQ-2'])}
          onApply={(updated) => {
            wsItems = updated
            setItemsState(updated)
          }}
          onBack={() => {}}
          showToast={() => {}}
        />
      )
    }

    const { unmount } = render(<Wrapper />)

    // Edit L-Code on item 20, then uncheck item 20 before creating PO for item 10
    const lCode20 = screen.getByLabelText('L-Code for item 20') as HTMLInputElement
    fireEvent.change(lCode20, { target: { value: 'L-20' } })
    const checkboxes = screen.getAllByTitle('Select non-stock item for Local Purchase') as HTMLInputElement[]
    fireEvent.click(checkboxes[1]) // uncheck item 20

    // Create PO for item 10 -> confirm
    fireEvent.click(screen.getAllByRole('button', { name: /Create PO/i })[0])
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Create PO/i }))

    // Item 20 remains pending and retains its unsaved L-20 draft!
    await waitFor(() => {
      const remainingLCode = screen.getByLabelText('L-Code for item 20') as HTMLInputElement
      expect(remainingLCode.value).toBe('L-20')
    })
    unmount()

    // Also verify LocalPurchaseAllocationModal assigns distinct PO numbers when multiple suppliers are set
    let appliedModalItems: any[] = []
    const { unmount: unmountModal } = render(
      <LocalPurchaseAllocationModal
        isOpen={true}
        onClose={() => {}}
        data={{
          id: 'WS-LP-MULTI',
          client: 'Client LP',
          po_number: 'PO-LP',
          msg_ref: 'MSG-LP',
          currency: 'AED',
          items: [
            {
              id: 'LP-1',
              sl_no: 1,
              client_po_item_no: '1',
              description: 'MACHINED FLANGE 1',
              qty: 2,
              uom: 'PCS',
              heat_number: '',
              certificate_number: '',
              make: '',
              remarks: '',
              supplier_name: 'AL GHAITH OILFIELD SUPPLIES',
              supplier_po_number: '',
              hs_code: '73079100',
              country_of_origin: '',
              unit_price: 100,
              total_price: 200,
              unit_weight_kg: 1,
              total_net_weight_kg: 2,
              total_gross_weight_kg: 2.3,
              package_no: '1',
              l_code: 'L-1',
              is_local: true,
              is_machined: true,
            },
            {
              id: 'LP-2',
              sl_no: 2,
              client_po_item_no: '2',
              description: 'MACHINED FLANGE 2',
              qty: 2,
              uom: 'PCS',
              heat_number: '',
              certificate_number: '',
              make: '',
              remarks: '',
              supplier_name: 'PETROTECH ENGINEERING SERVICES',
              supplier_po_number: '',
              hs_code: '73079100',
              country_of_origin: '',
              unit_price: 150,
              total_price: 300,
              unit_weight_kg: 1,
              total_net_weight_kg: 2,
              total_gross_weight_kg: 2.3,
              package_no: '1',
              l_code: 'L-2',
              is_local: true,
              is_machined: true,
            },
          ],
        }}
        onApplyLocalPurchase={(updated) => {
          appliedModalItems = updated
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Apply & Split on Worksheet/i }))
    expect(appliedModalItems).toHaveLength(2)
    expect(appliedModalItems[0].supplier_po_number).toBeTruthy()
    expect(appliedModalItems[1].supplier_po_number).toBeTruthy()
    expect(appliedModalItems[0].supplier_po_number).not.toBe(appliedModalItems[1].supplier_po_number)
    unmountModal()
  })

  it('supports Create CIPL tab, multi-package split, persistent item weights, Certificate Excel weight import, and individual Packing Labels with PDF/Excel output', async () => {
    mockBackendFetch()
    db.resetToDefault()
    localStorage.clear()
    setAuthToken('mock-token-admin')

    const wsItems: any[] = [
      {
        id: 'CIPL-1',
        sl_no: 1,
        client_po_item_no: '10',
        description: 'ELBOW 8", 90DEG, SCH.40, A234 WPB',
        qty: 10,
        uom: 'PCS',
        heat_number: '68C00M104',
        certificate_number: 'MTC-68C00M104.pdf',
        make: 'BENKAN',
        remarks: '',
        supplier_name: 'STOCK',
        supplier_po_number: '',
        hs_code: '73079300',
        country_of_origin: 'Thailand',
        unit_price: 55,
        total_price: 550,
        unit_weight_kg: 0,
        total_net_weight_kg: 0,
        total_gross_weight_kg: 0,
        package_type: 'Pallet',
        package_no: '1',
      },
    ]

    const Wrapper = () => {
      const [itemsState, setItemsState] = React.useState(wsItems)
      return (
        <InPageCIPLTab
          worksheetData={{
            id: 'WS-CIPL-10',
            client: 'ADNOC Offshore',
            po_number: 'PO-CIPL-100',
            msg_ref: 'MSG-26-100',
            order_date: '2026-11-27',
            currency: 'AED',
            items: itemsState,
            saved_at: '2026-11-27',
          }}
          onApply={(updated) => setItemsState(updated)}
          onBack={() => {}}
          showToast={() => {}}
        />
      )
    }

    const { unmount } = render(<Wrapper />)

    // 1. Enter unit weight manually (12.5 kg) -> net weight updates to 125 kg and saves in DB
    fireEvent.change(screen.getByLabelText('Unit weight kg for item 1'), { target: { value: '12.5' } })
    expect(screen.getByLabelText('Net weight kg for item 1')).toHaveValue(125)
    expect(db.getRecordedItemWeight('ELBOW 8", 90DEG, SCH.40, A234 WPB')?.unit_weight_kg).toBe(12.5)

    // 2. Add Package #2 and split Item 1 across Package #1 and Package #2
    fireEvent.click(screen.getByRole('button', { name: 'Split item 1 across packages' }))
    expect(screen.getByLabelText('Package 1 Type')).toBeInTheDocument()
    expect(screen.getByLabelText('Package 2 Type')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Package 2 Dimensions'), { target: { value: '150 X 100 X 90 CM' } })

    // 3. Switch to Preview & Edit CIPL template view
    fireEvent.click(screen.getByRole('button', { name: /2\. Preview & Edit CIPL/i }))
    expect(screen.getByLabelText('CIPL Template Selector')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('CIPL Template Selector'), { target: { value: 'oilfield_detailed' } })
    expect(screen.getAllByText(/Oilfield Detailed/i).length).toBeGreaterThanOrEqual(2)

    // 4. Switch to Packing Labels view -> individual labels rendered for Package #1 & Package #2
    fireEvent.click(screen.getByRole('button', { name: /3\. Create Packing Labels/i }))
    expect(screen.getByText(/PACKAGE #1 OF 2/i)).toBeInTheDocument()
    expect(screen.getByText(/PACKAGE #2 OF 2/i)).toBeInTheDocument()

    // 5. Verify PDF byte generation succeeds for both CIPL and Packing Labels
    const ciplPdf = await generateCIPLPdfBytes({
      client: 'ADNOC Offshore',
      consigneeAddress: 'Abu Dhabi',
      poNumber: 'PO-CIPL-100',
      msgRef: 'MSG-26-100',
      invoiceNumber: 'MSG-26-100-CI',
      invoiceDate: '2026-11-27',
      currency: 'AED',
      template: 'oilfield_detailed',
      labelTemplate: 'warehouse_standard',
      items: [
        { ...wsItems[0], qty: '5 OF 10', unit_weight_kg: 12.5, total_net_weight_kg: 62.5, package_no: '1' },
        { ...wsItems[0], id: 'CIPL-2', qty: '5 OF 10', unit_weight_kg: 12.5, total_net_weight_kg: 62.5, package_no: '2' },
      ],
      packages: [
        { id: 'P1', packageNo: '1', packageType: 'PALLET', dimensions: '120 X 80 X 100 CM', tareWeightKg: 15 },
        { id: 'P2', packageNo: '2', packageType: 'WOODEN BOX', dimensions: '150 X 100 X 90 CM', tareWeightKg: 20 },
      ],
    })
    expect(ciplPdf.slice(0, 4)).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]))

    const labelsPdf = await generatePackingLabelsPdfBytes({
      client: 'ADNOC Offshore',
      consigneeAddress: 'Abu Dhabi',
      poNumber: 'PO-CIPL-100',
      msgRef: 'MSG-26-100',
      invoiceNumber: 'MSG-26-100-CI',
      invoiceDate: '2026-11-27',
      currency: 'AED',
      template: 'standard',
      labelTemplate: 'warehouse_standard',
      items: [
        { ...wsItems[0], qty: '5 OF 10', unit_weight_kg: 12.5, total_net_weight_kg: 62.5, package_no: '1' },
        { ...wsItems[0], id: 'CIPL-2', qty: '5 OF 10', unit_weight_kg: 12.5, total_net_weight_kg: 62.5, package_no: '2' },
      ],
      packages: [
        { id: 'P1', packageNo: '1', packageType: 'PALLET', dimensions: '120 X 80 X 100 CM', tareWeightKg: 15 },
        { id: 'P2', packageNo: '2', packageType: 'WOODEN BOX', dimensions: '150 X 100 X 90 CM', tareWeightKg: 20 },
      ],
    })
    expect(labelsPdf.slice(0, 4)).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]))

    unmount()

    // 6. Future instance for the same item auto-retrieves the recorded 12.5 kg weight from DB
    const secondRender = render(
      <InPageCIPLTab
        worksheetData={{
          id: 'WS-CIPL-NEXT',
          client: 'Future Client',
          po_number: 'PO-FUTURE',
          msg_ref: 'MSG-26-999',
          order_date: '2026-12-01',
          currency: 'AED',
          items: [{ ...wsItems[0], id: 'FUTURE-1', unit_weight_kg: 0, total_net_weight_kg: 0 }],
          saved_at: '2026-12-01',
        }}
        onApply={() => {}}
        onBack={() => {}}
        showToast={() => {}}
      />
    )
    expect(screen.getByLabelText('Unit weight kg for item 1')).toHaveValue(12.5)
    expect(screen.getByText('From DB')).toBeInTheDocument()
    secondRender.unmount()
  })

  it('awaits full backend bootstrap before mounting authenticated workspace on login and coalesces concurrent refreshes', async () => {
    clearAuthToken()
    localStorage.clear()
    await db.resetToDefault()

    const bootstrapOrder = {
      id: 'ORD-BOOT-FIRST',
      so_number: 'SO-2026-FIRST',
      po_number: 'FAB-2026-017',
      customer_id: 'CUST-FAB',
      customer_name: 'FAB EQUIPMENT SUPPLY FZE',
      order_date: '2026-11-27',
      required_delivery_date: '2026-12-15',
      status: 'Pending Storekeeper Approval',
      created_by: 'admin@msgoilfield.ae',
      allocations: [],
      items: [
        {
          id: 'SOI-BOOT-1',
          sales_order_id: 'ORD-BOOT-FIRST',
          item_id: 'ITEM-001',
          item_code: 'CAP-10-40',
          item_description: 'CAP 10", SCH.40, BW, SMLS',
          required_qty: 2,
          allocated_qty: 0,
          dispatched_qty: 0,
          uom: 'PCS',
          line_status: 'Pending',
        },
      ],
      created_at: '2026-11-27',
      updated_at: '2026-11-27',
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) {
        return new Response(
          JSON.stringify({ success: true, token: 'jwt-fresh-login', user: ADMIN_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.includes('/api/permissions')) {
        return new Response(
          JSON.stringify({ success: true, customPermissions: {}, granularPermissions: {} }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.includes('/api/bootstrap')) {
        await new Promise(r => setTimeout(r, 30))
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              config: db.getSystemConfig(),
              suppliers: [],
              customers: [],
              items: [],
              lots: [],
              balances: [],
              orders: [bootstrapOrder],
              mtcs: [],
              localPurchases: [],
              movements: [],
              approvals: [],
              dispatches: [],
              returns: [],
              adjustments: [],
              importJobs: [],
              users: [ADMIN_USER],
              audits: [],
              sourcingDrafts: [],
              locDrafts: [],
              storedFiles: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    })

    // 1. Concurrent refreshFromBackend calls coalesce cleanly onto the same promise
    setAuthToken('jwt-fresh-login')
    const [r1, r2] = await Promise.all([db.refreshFromBackend(), db.refreshFromBackend()])
    expect(r1).toBe(true)
    expect(r2).toBe(true)
    expect(db.getOrders().some(o => o.so_number === 'SO-2026-FIRST')).toBe(true)

    // 2. Logging in through UI loads fresh orders BEFORE rendering workspace (no page switch needed)
    clearAuthToken()
    await db.resetToDefault()
    const { unmount } = render(<App />)

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/admin@msgoilfield\.ae/i)).toBeInTheDocument()
    })

    fireEvent.change(screen.getByPlaceholderText(/admin@msgoilfield\.ae/i), {
      target: { value: 'admin@msgoilfield.ae' },
    })
    fireEvent.change(screen.getByPlaceholderText(/Enter password/i), {
      target: { value: 'Admin123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }))

    await waitFor(() => {
      expect(screen.getByText(/SO-2026-FIRST/i)).toBeInTheDocument()
    })

    unmount()
  })

  it('filters HeatNumberCombobox strictly to Excel heats mapped against the matching item and never dumps all sizes', async () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const rc6x3 = db.addItem({
      item_code: 'RC-6X3-S40-WPB',
      item_description: 'CONC. RED. 6" X 3", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6x3',
      uom: 'PCS',
      unit_price_aed: 95,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    const tee6x3 = db.addItem({
      item_code: 'TEE-6X3-XXS-WPB',
      item_description: 'EQUAL TEE 6" X 3", XXS, BW, SMLS, A234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6x3',
      uom: 'PCS',
      unit_price_aed: 150,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    const ecc6x3 = db.addItem({
      item_code: 'ER-6X3-S80-WPB',
      item_description: 'ECC. RED. 6" X 3", SCH.80, BW, SMLS, A234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6x3',
      uom: 'PCS',
      unit_price_aed: 110,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    const rc3x25 = db.addItem({
      item_code: 'RC-3X25-S40-WPB',
      item_description: 'CONC. RED. 3" X 2.1/2", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '3x2.5',
      uom: 'PCS',
      unit_price_aed: 55,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: rc6x3.id,
      heat_number: 'RC-6X3-S40-H1',
      yom: 2025,
      quantity: 5,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })
    db.addStockLot({
      item_id: tee6x3.id,
      heat_number: 'TEE-6X3-XXS-H2',
      yom: 2025,
      quantity: 2,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })
    db.addStockLot({
      item_id: ecc6x3.id,
      heat_number: '68C20M098',
      yom: 2025,
      quantity: 2,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })
    db.addStockLot({
      item_id: rc3x25.id,
      heat_number: '65N28008',
      yom: 2025,
      quantity: 9,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })

    const extraLots = db.getMasterStockView()

    // 1. Conc. Red. 6x3 Sch.40 must show ONLY RC-6X3-S40-H1 — never Tee/Ecc.Red/other sizes
    const { unmount } = render(
      <HeatNumberCombobox
        value=""
        description='CONC. RED. 6" X 3", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB, ASME B16.9'
        extraLots={extraLots}
        onChange={() => {}}
      />
    )

    fireEvent.click(screen.getByTitle(/Select from authentic Heat Numbers/i))
    await waitFor(() => {
      expect(screen.getByText('RC-6X3-S40-H1')).toBeInTheDocument()
    })
    expect(screen.queryByText('TEE-6X3-XXS-H2')).not.toBeInTheDocument()
    expect(screen.queryByText('68C20M098')).not.toBeInTheDocument()
    expect(screen.queryByText('65N28008')).not.toBeInTheDocument()
    unmount()

    // 2. Unmapped item in Excel must show empty state instead of dumping all sizes
    const { unmount: unmount2 } = render(
      <HeatNumberCombobox
        value=""
        description='ELBOW 12", 90DEG, SCH.40, LR, BW, SMLS, A234 WPB'
        extraLots={extraLots}
        onChange={() => {}}
      />
    )
    fireEvent.click(screen.getByTitle(/Select from authentic Heat Numbers/i))
    await waitFor(() => {
      expect(screen.getByText(/No heat number mapped in Excel for this item/i)).toBeInTheDocument()
    })
    expect(screen.queryByText('RC-6X3-S40-H1')).not.toBeInTheDocument()
    unmount2()
  })

  it('parses SO PDF MSG-1126-2254 including Item#31 (LSW40150S80RF) and keeps it eligible in Create Purchase Order even if unrelated 1.1/2 flanges exist in stock', async () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    // Generate a self-contained Zoho-format SO PDF matching MSG-1126-2254 (rows 30..33 + DISCOUNT artifact)
    const pdfDoc = await PDFDocument.create()
    const page = pdfDoc.addPage([595, 842])
    const lines = [
      'Sales Order# MSG-1126-2254',
      'Bill To',
      'SPEC OIL & GAS FZCO',
      'Ref# : PO-08057',
      '#',
      'Item & Description',
      'Client PO',
      'Item No',
      'Qty',
      'Rate',
      'Amount',
      '30 SW15150S80RFA105MFF-STOCK',
      'SOCKETWELD FLANGE RF, 1/2", 150#, S.80, A105N ASME B16.5',
      '30',
      '7.00',
      'pcs',
      '16.00',
      '112.00',
      '31 LSW15150S80RF',
      'FLANGE 1/2", 150#, SCH.80, SWRF, A105N, ASME B16.5',
      '30',
      '43.00',
      'pcs',
      '16.00',
      '688.00',
      '32 LSW40150S80RF',
      'FLANGE 1.1/2", 150#, SCH.80, SWRF, A105N, ASME B16.5',
      '31',
      '40.00',
      'pcs',
      '36.00',
      '1,440.00',
      '33 LSW20300S80F316L',
      'FLANGE 3/4", 300#, SCH.80S, SWRF, A182 F316/316L, ASME B16.5',
      '32',
      '6.00',
      'pcs',
      '122.00',
      '732.00',
      '34 D ISCOUNT',
      '1.00',
      '-3,250.00',
      '-3,250.00',
      'Sub Total',
      '180,000.00',
    ]
    const streamBody = lines
      .map((txt, idx) => `BT 1 0 0 1 40 ${780 - idx * 14} Tm (${txt.replace(/([()\\])/g, '\\$1')}) Tj ET`)
      .join('\n')
    const streamRef = pdfDoc.context.register(pdfDoc.context.stream(streamBody))
    page.node.set(PDFName.of('Contents'), streamRef)
    const pdfBytes = await pdfDoc.save()
    const file = new File([pdfBytes as any], 'MSG-1126-2254-SO.pdf', { type: 'application/pdf' })
    const parsed = await parseCustomerSOPDF(file)

    expect(parsed.soNumber).toBe('MSG-1126-2254')
    expect(parsed.items.length).toBe(4)
    expect(parsed.discount).toBe(3250)
    const poItem31 = parsed.items.find(it => it.clientPoItemNo === '31')
    expect(poItem31).toBeTruthy()
    expect(poItem31?.itemCode).toBe('LSW40150S80RF')
    expect(poItem31?.requiredQty).toBe(40)
    expect(poItem31?.rate).toBe(36)

    // Add an unrelated 1.1/2" 150# SCH.80 WNRF flange to Master Stock (same 28-char prefix, different fitting)
    const wnrfItem = db.addItem({
      item_code: 'WN40150S80RF-STOCK',
      item_description: 'FLANGE 1.1/2", 150#, SCH.80, WNRF, A105N, ASME B16.5',
      material_grade: 'A105N',
      specification: 'ASME B16.5',
      size: '1.5"',
      uom: 'PCS',
      unit_price_aed: 30,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: wnrfItem.id,
      heat_number: 'WN-40150-H1',
      yom: 2025,
      quantity: 25,
      purchase_type: 'regular',
      supplier_name: 'MELESI ITALY',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    })

    const masterStock = db.getMasterStockView()
    const item31Line = {
      id: 'ROW-SO-32',
      sl_no: 32,
      client_po_item_no: '31',
      item_code: 'LSW40150S80RF',
      description: poItem31!.itemDescription,
      qty: 40,
      uom: 'PCS',
      heat_number: '',
      certificate_number: '',
      make: '',
      remarks: '',
      supplier_name: '',
      supplier_po_number: '',
      hs_code: '73079100',
      country_of_origin: '',
      unit_price: 36,
      total_price: 1440,
      unit_weight_kg: 1.5,
      total_net_weight_kg: 60,
      total_gross_weight_kg: 69,
      package_no: '1',
    }

    expect(isItemAvailableInStock(item31Line, masterStock)).toBe(false)

    const { unmount } = render(
      <InPagePurchaseOrderTab
        worksheetData={{
          id: 'WS-MSG-2254',
          client: 'SPEC OIL & GAS FZCO',
          po_number: 'PO-08057',
          msg_ref: 'MSG-1126-2254',
          order_date: '2026-11-28',
          currency: 'AED',
          items: [item31Line],
          saved_at: '2026-11-28',
        }}
        selectedItemIds={new Set(['ROW-SO-32'])}
        onApply={() => {}}
        onBack={() => {}}
        showToast={() => {}}
      />
    )

    expect(screen.getByText(/FLANGE 1\.1\/2", 150#, SCH\.80, SWRF, A105N, ASME B16\.5/i)).toBeInTheDocument()
    const item31LCodeInput = screen.getByLabelText('L-Code for item 31') as HTMLInputElement
    expect(item31LCodeInput.type).toBe('text')
    expect(item31LCodeInput.value).toBe('LSW40150S80RF')
    unmount()
  })

  it('excludes already-applied stock items (available_qty=0, physical_qty>0) from Purchase Order creation and disables L-Code for stock items while keeping local/machined items enabled', () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    const elbow6 = db.addItem({
      item_code: 'EL90-150-S40-WPB-STOCK',
      item_description: 'ELBOW 6", 90DEG, SCH.40, LR, BW, SMLS, ASTM A/ SA 234WPB ,ASME B16.9',
      material_grade: 'A234 WPB',
      specification: 'ASME B16.9',
      size: '6"',
      uom: 'PCS',
      unit_price_aed: 171.6,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    const elbowLot = db.addStockLot({
      item_id: elbow6.id,
      heat_number: '025719',
      yom: 2025,
      quantity: 20,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'YARD-1',
      userEmail: 'admin@msgoilfield.ae',
    }).lot!

    // Simulate all 20 PCS already applied/reserved to the order (available_qty becomes 0 while physical_qty=20)
    const orderRes = db.createSalesOrder({
      customer_name: 'Stock Test Client',
      so_number: 'SO-ALLOC-STOCK',
      po_number: 'PO-ALLOC-STOCK',
      required_delivery_date: '2026-12-20',
      items: [
        {
          item_code: 'EL90-150-S40-WPB-STOCK',
          item_description: 'ELBOW 6", 90DEG, SCH.40, LR, BW, SMLS, ASTM A/ SA 234WPB ,ASME B16.9',
          uom: 'PCS',
          required_qty: 20,
        },
        {
          item_code: 'LBL-250-300',
          item_description: 'FLANGE 10", 300#, BLIND RF, A105N, ASME B16.5',
          uom: 'PCS',
          required_qty: 3,
          is_local: true,
          purchase_type: 'local_purchase',
        },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!

    const allocStockLine = orderRes.items[0]
    db.allocateManual(orderRes.id, allocStockLine.id, elbowLot.id, 20, 'admin@msgoilfield.ae')
    expect(db.getAvailableStockQtyForHeat('025719')).toBe(0)

    const wsData: SourcingWorksheetData = {
      id: 'WS-STOCK-VS-LOCAL',
      client: 'Stock Test Client',
      po_number: 'PO-ALLOC-STOCK',
      msg_ref: 'SO-ALLOC-STOCK',
      order_date: '2026-12-02',
      currency: 'AED',
      items: [
        {
          id: allocStockLine.id,
          sl_no: 7,
          client_po_item_no: '6',
          item_code: 'EL90-150-S40-WPB-STOCK',
          description: 'ELBOW 6", 90DEG, SCH.40, LR, BW, SMLS, ASTM A/ SA 234WPB ,ASME B16.9',
          qty: 20,
          uom: 'PCS',
          heat_number: '025719',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: '',
          unit_price: 171.6,
          total_price: 3432,
          unit_weight_kg: 10,
          total_net_weight_kg: 200,
          total_gross_weight_kg: 230,
          package_no: '1',
        },
        {
          id: 'ROW-BENKAN-STK',
          sl_no: 8,
          client_po_item_no: '7',
          description: 'ELBOW 8", 90DEG, SCH.40, LR, BW, SMLS, ASTM A/ SA 234WPB ,ASME B16.9',
          qty: 4,
          uom: 'PCS',
          heat_number: '68C00M089',
          certificate_number: '',
          make: 'BENKAN THAILAND CORP',
          remarks: '',
          supplier_name: 'BENKAN THAILAND',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: 'Thailand',
          unit_price: 365.65,
          total_price: 1462.6,
          unit_weight_kg: 15,
          total_net_weight_kg: 60,
          total_gross_weight_kg: 69,
          package_no: '1',
        },
        {
          id: 'ROW-MACH-LOCAL',
          sl_no: 3,
          client_po_item_no: '2',
          description: 'CONC. RED. 6" X 3", SCH.40, BW, SMLS, ASTM A/ SA 234 WPB (MACHINED FROM S.80 TO S.40)',
          qty: 1,
          uom: 'PCS',
          heat_number: '65P20M035',
          certificate_number: '',
          make: '',
          remarks: 'Machined/Fabricated item',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: '',
          unit_price: 92.65,
          total_price: 92.65,
          unit_weight_kg: 3,
          total_net_weight_kg: 3,
          total_gross_weight_kg: 3.45,
          package_no: '1',
          is_machined: true,
        },
      ],
      saved_at: '2026-12-02',
    }

    // 1. InPagePurchaseOrderTab hides both stock items (even allocated/0-avail) and keeps only local/machined row
    const { unmount } = render(
      <InPagePurchaseOrderTab
        worksheetData={wsData}
        selectedItemIds={new Set()}
        onApply={() => {}}
        onBack={() => {}}
        showToast={() => {}}
      />
    )

    expect(screen.getByText(/2 Stock item\(s\) hidden/i)).toBeInTheDocument()
    expect(screen.queryByText(/ELBOW 6", 90DEG/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/ELBOW 8", 90DEG/i)).not.toBeInTheDocument()
    expect(screen.getByText(/MACHINED FROM S\.80 TO S\.40/i)).toBeInTheDocument()
    expect(screen.getByLabelText('L-Code for item 2')).toBeEnabled()
    unmount()

    // 2. LocalPurchaseAllocationModal disables L-Code dropdown for stock items & enables it for local/machined row
    const { unmount: unmountModal } = render(
      <LocalPurchaseAllocationModal
        isOpen={true}
        onClose={() => {}}
        data={wsData}
        onApplyLocalPurchase={() => {}}
      />
    )
    expect(screen.getByLabelText('Modal L-Code for item 6')).toBeDisabled()
    expect(screen.getByLabelText('Modal L-Code for item 7')).toBeDisabled()
    expect(screen.getByLabelText('Modal L-Code for item 2')).toBeEnabled()
    unmountModal()
  })

  it('auto-calculates partial PO Qty and balance labels ("35 OF 50"/"15 OF 50" and "35 OF 64"/"15 OF 64") and renders X OF Y Qty visibly in Worksheet', () => {
    mockBackendFetch()
    db.resetToDefault()
    setAuthToken('mock-token-admin')

    // Case 1: Standalone 50 pcs pending item -> entering 35 shows "35 OF 50" and "Balance: 15 OF 50", Split creates both rows
    let latestItems: any[] = []
    const ws50 = {
      id: 'WS-SPLIT-50',
      client: 'STEELMARK MIDEAST W.L.L',
      po_number: 'PO-8969',
      msg_ref: 'MSG-1126-2259',
      currency: 'AED' as const,
      items: [
        {
          id: 'ROW-12-LOCAL',
          sl_no: 1,
          client_po_item_no: '12',
          item_code: 'LSO150150RF',
          l_code: 'LSO150150RF',
          description: 'FLANGE 6", 150#, SLIP ON RF, A105N, ASME B16.5',
          qty: 50,
          uom: 'PCS',
          heat_number: '',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079100',
          country_of_origin: '',
          unit_price: 136.5,
          total_price: 6825,
          unit_weight_kg: 5,
          total_net_weight_kg: 250,
          total_gross_weight_kg: 287.5,
          package_no: '1',
          is_local: true,
          purchase_type: 'local_purchase' as const,
        },
      ],
    }

    const { unmount } = render(
      <InPagePurchaseOrderTab
        worksheetData={ws50}
        selectedItemIds={new Set(['ROW-12-LOCAL'])}
        onApply={updated => {
          latestItems = updated
        }}
        onBack={() => {}}
        showToast={() => {}}
      />
    )

    const poQtyInput50 = screen.getByLabelText('PO Qty for item 12') as HTMLInputElement
    fireEvent.change(poQtyInput50, { target: { value: '35' } })

    expect(screen.getByText('35 OF 50')).toBeInTheDocument()
    expect(screen.getByText('Balance: 15 OF 50')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Split/i }))
    expect(latestItems).toHaveLength(2)
    expect(latestItems[0].qty).toBe('35 OF 50')
    expect(latestItems[1].qty).toBe('15 OF 50')
    unmount()

    // Case 2: Client PO Item 12 has Stock (14) + Local (50) = 64 -> entering 35 shows "35 OF 64" and "Balance: 15 OF 64"
    const ws64 = {
      ...ws50,
      id: 'WS-SPLIT-64',
      items: [
        {
          ...ws50.items[0],
          id: 'ROW-12-STOCK',
          sl_no: 1,
          item_code: 'SO150150RFA105MFF-STOCK',
          l_code: undefined,
          description: 'SLIP ON FLANGE, 6", 150#, RF, A105N ASME B16.5 NACE MR0175',
          qty: 14,
          heat_number: '23/39697',
          supplier_name: 'STOCK',
          is_local: false,
          purchase_type: 'regular' as const,
        },
        {
          ...ws50.items[0],
          sl_no: 2,
        },
      ],
    }

    let latest64: any[] = []
    const { unmount: unmount64 } = render(
      <InPagePurchaseOrderTab
        worksheetData={ws64}
        selectedItemIds={new Set(['ROW-12-LOCAL'])}
        onApply={updated => {
          latest64 = updated
        }}
        onBack={() => {}}
        showToast={() => {}}
      />
    )

    const poQtyInput64 = screen.getByLabelText('PO Qty for item 12') as HTMLInputElement
    fireEvent.change(poQtyInput64, { target: { value: '35' } })
    expect(screen.getByText('35 OF 64')).toBeInTheDocument()
    expect(screen.getByText('Balance: 15 OF 64')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Split/i }))
    expect(latest64).toHaveLength(3)
    expect(latest64.map(it => it.qty)).toEqual(['14 OF 64', '35 OF 64', '15 OF 64'])
    unmount64()

    // Case 3: Worksheet Qty inputs display "14 OF 64", "35 OF 64", "15 OF 64" as visible text instead of blank
    const orderRes = db.createSalesOrder({
      customer_name: 'STEELMARK MIDEAST W.L.L',
      po_number: 'PO-8969-SPLIT',
      so_number: 'SO-TEST-SPLIT-64',
      required_delivery_date: '2026-12-20',
      items: [
        { item_code: 'SO150150RFA105MFF-STOCK', item_description: 'SLIP ON FLANGE 6" 150# STOCK', required_qty: 14, client_po_item_no: '12', unit_price: 136.5 },
        { item_code: 'LSO150150RF', item_description: 'FLANGE 6", 150#, SLIP ON RF, A105N', required_qty: 35, client_po_item_no: '12', unit_price: 136.5 },
        { item_code: 'LSO150150RF', item_description: 'FLANGE 6", 150#, SLIP ON RF, A105N', required_qty: 15, client_po_item_no: '12', unit_price: 136.5 },
      ],
      userEmail: 'admin@msgoilfield.ae',
    })
    db.setActiveOrderId(orderRes.order!.id)

    const { unmount: unmountWs } = render(<TechnicalSourcingPortal />)
    const qtyInputs = screen.getAllByLabelText('Quantity for item 12') as HTMLInputElement[]
    expect(qtyInputs).toHaveLength(3)
    expect(qtyInputs.every(inp => inp.type === 'text')).toBe(true)
    expect(qtyInputs.map(inp => inp.value)).toEqual(['14 OF 64', '35 OF 64', '15 OF 64'])
    unmountWs()
  })

  it('auto-splits 4 pcs multi-heat stock (1 + 3) with Excel Cert #, provides Cancel button in PO tab, and keeps non-machined local PO items unflagged', async () => {
    db.resetToDefault()
    const item = db.addItem({
      item_code: 'RT15080WP6-STOCK',
      item_description: 'REDUCING TEE 6"X3", WPL6',
      material_grade: 'A420 WPL6',
      specification: 'ASME B16.9',
      size: '6"X3"',
      uom: 'PCS',
      unit_price_aed: 200,
      is_active: true,
    }, 'admin@msgoilfield.ae').item!

    db.addStockLot({
      item_id: item.id,
      heat_number: '65N11M052',
      yom: 2023,
      quantity: 1,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'LN-EB1',
      mtc_ref: 'T202311820106',
      userEmail: 'admin@msgoilfield.ae',
    })
    db.addStockLot({
      item_id: item.id,
      heat_number: '65N11M052-1',
      yom: 2023,
      quantity: 3,
      purchase_type: 'regular',
      supplier_name: 'BENKAN THAILAND',
      warehouse_location: 'LN-EB1',
      mtc_ref: 'T202311820106',
      userEmail: 'admin@msgoilfield.ae',
    })

    const mhOrder = db.createSalesOrder({
      customer_name: 'STEELMARK MIDEAST W.L.L',
      po_number: 'PO-MH-17',
      so_number: 'SO-MH-17',
      required_delivery_date: '2026-12-20',
      items: [
        {
          item_code: 'RT15080WP6-STOCK',
          item_description: 'REDUCING TEE 6"X3", WPL6',
          heat_number: '65N11M052',
          required_qty: 4,
          client_po_item_no: '17',
          unit_price: 200,
          uom: 'PCS',
          supplier_name: 'STOCK',
        },
      ],
      userEmail: 'admin@msgoilfield.ae',
    }).order!
    db.setActiveOrderId(mhOrder.id)

    const { unmount: unmountPortal } = render(<TechnicalSourcingPortal />)
    await waitFor(() => {
      const qtyInputs = screen.getAllByLabelText('Quantity for item 17') as HTMLInputElement[]
      expect(qtyInputs).toHaveLength(2)
      expect(qtyInputs.map(i => i.value)).toEqual(['1 OF 4', '3 OF 4'])
    })

    // Both split rows automatically receive the Excel certificate number T202311820106
    expect(screen.getAllByDisplayValue('T202311820106')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: /Apply Stock Items/i }))
    expect(db.getAvailableStockQtyForHeat('65N11M052')).toBe(0)
    expect(db.getAvailableStockQtyForHeat('65N11M052-1')).toBe(0)
    unmountPortal()

    // InPagePurchaseOrderTab Cancel button & non-machined local PO check
    const onBackMock = vi.fn()
    let appliedLocalItems: any[] = []
    const wsNonMachined: SourcingWorksheetData = {
      id: 'WS-NON-MACHINED',
      client: 'STEELMARK MIDEAST W.L.L',
      po_number: 'PO-8969',
      msg_ref: 'MSG-1126-2259',
      order_date: '2026-12-02',
      currency: 'AED',
      items: [
        {
          id: 'ROW-14-STK',
          sl_no: 14,
          client_po_item_no: '14',
          item_code: 'SO150150RFA105MFF-STOCK',
          description: 'FLANGE 6", 150#, SLIP ON RF, A105N, ASME B16.5',
          qty: '14 OF 24',
          split_qty: '14 OF 24',
          total_qty: 24,
          uom: 'PCS',
          heat_number: '23/39697',
          certificate_number: '',
          make: 'MELESI',
          remarks: 'Stock',
          supplier_name: 'STOCK',
          supplier_po_number: '',
          hs_code: '73079100',
          country_of_origin: 'Italy',
          unit_price: 100,
          total_price: 1400,
          unit_weight_kg: 8,
          total_net_weight_kg: 112,
          total_gross_weight_kg: 128.8,
          package_no: 'PKG # 1',
          is_local: false,
          is_machined: false,
        },
        {
          id: 'ROW-15-LOC',
          sl_no: 15,
          client_po_item_no: '14',
          item_code: 'LSO150150RF',
          description: 'FLANGE 6", 150#, SLIP ON RF, A105N, ASME B16.5',
          qty: '10 OF 24',
          split_qty: '10 OF 24',
          total_qty: 24,
          uom: 'PCS',
          heat_number: '',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: '',
          supplier_po_number: '',
          hs_code: '73079100',
          country_of_origin: 'UAE',
          unit_price: 100,
          total_price: 1000,
          unit_weight_kg: 8,
          total_net_weight_kg: 80,
          total_gross_weight_kg: 92,
          package_no: 'PKG # 1',
          l_code: 'L-14',
          is_local: true,
          purchase_type: 'local_purchase',
          is_machined: false,
        },
      ],
      saved_at: '2026-12-02',
    }

    const { unmount: unmountPo } = render(
      <InPagePurchaseOrderTab
        worksheetData={wsNonMachined}
        selectedItemIds={new Set(['ROW-15-LOC'])}
        onApply={updated => {
          appliedLocalItems = updated
        }}
        onBack={onBackMock}
        showToast={() => {}}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }))
    expect(onBackMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /Apply to Worksheet/i }))
    const localResult = appliedLocalItems.find(it => it.id === 'ROW-15-LOC')
    expect(localResult).toBeDefined()
    expect(localResult.is_machined).toBe(false)
    expect(localResult.po_ordered_qty).toBe(10)
    unmountPo()
  })
})
