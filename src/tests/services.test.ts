import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PDFDocument, PDFName } from 'pdf-lib'
import * as XLSX from 'xlsx'
import { db } from '../services/db'
import { getAuthToken, setAuthToken, clearAuthToken, apiGet, apiPost } from '../services/api'
import { vetHeatNumber, vetSalesOrder, runFullStockAudit, processChatQuery } from '../services/aiAssistantEngine'
import { parseMSGDescription, parseExcelBuffer } from '../services/excelEngine'
import { parseCustomerSOPDF } from '../services/pdfEngine'
import {
  autoDetectHSCode,
  autoDetectMake,
  autoDetectCountryOfOrigin,
  generateNextPONumber,
  groupItemsIntoPOOrders,
  buildSupplierPOPdfBytes,
  isLocalPurchaseProductCode,
  resolveItemLCode,
  computeClientItemGroupTotal,
  normalizeSplitQtyLabels,
  expandMultiHeatStockItems,
} from '../services/sourcingEngine'
import { computeCIPLPackageSummaries } from '../services/ciplDocuments'
import {
  encodeStaticAssetUrl,
  isValidPdfBytes,
  registerUploadedCertificate,
  getUploadedCertificateBytes,
  getAllVaultHeatOptions,
} from '../services/certificateVault'

describe('Frontend API & Token Client', () => {
  beforeEach(() => {
    clearAuthToken()
    vi.restoreAllMocks()
  })

  it('persists and clears auth tokens cleanly', () => {
    expect(getAuthToken()).toBeNull()
    setAuthToken('jwt-test-token')
    expect(getAuthToken()).toBe('jwt-test-token')
    clearAuthToken()
    expect(getAuthToken()).toBeNull()
  })

  it('handles apiGet and apiPost JSON responses and errors', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, value: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    const res = await apiGet('/api/health')
    expect(res.ok).toBe(true)
    expect(res.value).toBe(42)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Forbidden action' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    await expect(apiPost('/api/config', {})).rejects.toThrow('Forbidden action')
  })
})

describe('DBService Full Operational Lifecycle & Backend Sync', () => {
  beforeEach(async () => {
    clearAuthToken()
    localStorage.clear()
    await db.resetToDefault()
  })

  it('creates items, adds FIFO stock lots, allocates, approves, dispatches, cancels, returns, and adjusts stock', () => {
    const itemRes = db.addItem(
      {
        item_code: 'VIT-FLG-200',
        item_description: '2" 150# WNRF Flange ASTM A105N',
        material_grade: 'ASTM A105N',
        specification: 'ASME B16.5',
        size: '2" #150',
        uom: 'PCS',
        unit_price_aed: 45,
        is_active: true,
      },
      'admin@msgoilfield.ae'
    )
    expect(itemRes.success).toBe(true)

    const lotRes = db.addStockLot({
      item_id: itemRes.item!.id,
      heat_number: 'HT-VIT-01',
      yom: 2025,
      quantity: 20,
      purchase_type: 'regular',
      supplier_name: 'WMASS GERMANY',
      warehouse_location: 'BAY-A1',
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(lotRes.success).toBe(true)

    // Local purchase creates L-code and LP record
    const lpLotRes = db.addStockLot({
      item_id: itemRes.item!.id,
      heat_number: 'HT-LP-VIT',
      yom: 2026,
      quantity: 5,
      purchase_type: 'local_purchase',
      supplier_name: 'SHREE OILFIELD SUPPLY LLC',
      warehouse_location: 'LP-BAY',
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(lpLotRes.success).toBe(true)
    expect(db.getLocalPurchases().length).toBeGreaterThanOrEqual(1)

    const orderRes = db.createSalesOrder({
      customer_id: 'CUST-STS',
      customer_name: 'Bahrain Special Technical Services (STS) Co. W.L.L',
      po_number: 'PO-VIT-100',
      required_delivery_date: '2026-12-15',
      items: [
        {
          item_id: itemRes.item!.id,
          item_code: 'VIT-FLG-200',
          item_description: '2" 150# WNRF Flange ASTM A105N',
          uom: 'PCS',
          required_qty: 8,
        },
      ],
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(orderRes.success).toBe(true)
    const order = orderRes.order!
    const lineId = order.items[0].id

    // FIFO allocation
    const allocRes = db.allocateFIFO(order.id, lineId, 8, 'admin@msgoilfield.ae')
    expect(allocRes.success).toBe(true)
    const lotId = (lotRes as any).lotId || db.getLots().find(l => l.heat_number === 'HT-VIT-01')!.id
    expect(db.getBalances().find(b => b.stock_lot_id === lotId)?.available_qty).toBe(12)

    // Submit & Approve
    expect(db.submitForApproval(order.id, 'admin@msgoilfield.ae').success).toBe(true)
    expect(db.storekeeperApprove(order.id, 'Tariq Yard-1', 'Approved', 'Inspected OK').success).toBe(true)

    // Update status
    expect(db.updateOrderStatus(order.id, 'MTC Generated').success).toBe(true)

    // Dispatch 5 of 8
    const latestOrder = db.getOrders().find(o => o.id === order.id)!
    const allocId = latestOrder.allocations[0].id
    const dispRes = db.confirmDispatch(order.id, [{ allocation_id: allocId, dispatch_qty: 5 }], 'DN-VIT-01', 'TRK-VIT', 'admin@msgoilfield.ae', 'Partial')
    expect(dispRes.success).toBe(true)

    // Return 2 PCS + Stock Adjustment
    const retRes = db.recordMaterialReturn(order.id, lotId, 2, 'Excess site return', 'admin@msgoilfield.ae')
    expect(retRes.success).toBe(true)
    const adjRes = db.adjustStock(lotId, 18, 'Annual cycle count', 'admin@msgoilfield.ae')
    expect(adjRes.success).toBe(true)

    // Create & Cancel second SO
    const so2 = db.createSalesOrder({
      customer_id: 'CUST-001',
      customer_name: 'ADNOC',
      po_number: 'PO-VIT-CANCEL',
      required_delivery_date: '2026-12-20',
      items: [{ item_id: itemRes.item!.id, item_code: 'VIT-FLG-200', item_description: 'Flange', uom: 'PCS', required_qty: 3 }],
      userEmail: 'admin@msgoilfield.ae',
    }).order!
    expect(db.allocateFIFO(so2.id, so2.items[0].id, 3, 'admin@msgoilfield.ae').success).toBe(true)
    expect(db.cancelSalesOrder(so2.id, 'Cancelled by customer', 'admin@msgoilfield.ae').success).toBe(true)

    // AI Assistant Vetting & Chatbot
    expect(vetHeatNumber('HT-VIT-01')?.heatNumber).toBe('HT-VIT-01')
    expect(vetSalesOrder('PO-VIT-100')?.clientPo).toBe('PO-VIT-100')
    expect(runFullStockAudit().totalLots).toBeGreaterThanOrEqual(2)
  })

  it('preserves active auth token across resetToDefault and tracks backend sync errors', async () => {
    setAuthToken('keep-this-jwt')
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network offline'))
    await db.resetToDefault()
    expect(getAuthToken()).toBe('keep-this-jwt')
    expect(db.getLastSyncError()).toBe('Network offline')
  })

  it('runs sourcing helpers, Excel parser, and AI chat query engine', async () => {
    expect(autoDetectHSCode('ELBOW 90DEG 2" SCH.80 ASTM A234 WPB')).toMatch(/^7307/)
    expect(autoDetectHSCode('2" Flange SORF CL150 SS316/316L')).toMatch(/^7307/)
    expect(autoDetectMake('BENKAN THAILAND')).toBeTruthy()
    expect(autoDetectCountryOfOrigin('WMASS GERMANY')).toBeTruthy()

    const parsedDesc = parseMSGDescription('ELBOW 90 DEG 2" SCH.80 ASTM A234 WPB')
    expect(parsedDesc.cleanDesc).toContain('ELBOW')

    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([
      ['ITEM CODE', 'DESCRIPTION', 'HEAT NUMBER', 'QTY', 'LOCATION', 'SUPPLIER'],
      ['ELB-2-80', 'ELBOW 2" SCH80 WPB', 'HT-XL-1', 15, 'BAY-C1', 'BENKAN'],
    ])
    XLSX.utils.book_append_sheet(wb, ws, 'Stock')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const parsedExcel = parseExcelBuffer(buf)
    expect(parsedExcel.rows.length).toBeGreaterThanOrEqual(1)

    const chatReply = await processChatQuery('vet stock health')
    expect(chatReply.type).toBeDefined()
  })

  it('encodes # in certificate URLs and rejects HTML fallback bytes without %PDF header', () => {
    const encoded = encodeStaticAssetUrl('/certificates/FULL COUPLING 0.5 INCH, 3000#, NPT.pdf')
    expect(encoded).toContain('%23')
    expect(encoded).not.toContain('#')

    const htmlBytes = new TextEncoder().encode('<!doctype html><html><body>SPA</body></html>')
    expect(isValidPdfBytes(htmlBytes)).toBe(false)
    expect(registerUploadedCertificate('HT-HTML-BAD', htmlBytes, 'bad.pdf', 'HT-HTML-BAD')).toBe('')
    expect(getUploadedCertificateBytes('HT-HTML-BAD')).toBeNull()

    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj')
    expect(isValidPdfBytes(pdfBytes)).toBe(true)
    const blobUrl = registerUploadedCertificate('HT-PDF-GOOD', pdfBytes, 'good.pdf', 'HT-PDF-GOOD')
    expect(blobUrl).toBeTruthy()
    expect(getUploadedCertificateBytes('HT-PDF-GOOD')).toEqual(pdfBytes)
  })

  it('generates non-colliding PO numbers, groups created POs per vendor/PO#, and renders valid PO PDF bytes', async () => {
    expect(generateNextPONumber('LP-PO-2612-01', [])).toBe('LP-PO-2612-01')
    expect(generateNextPONumber('LP-PO-2612-01', ['lp-po-2612-01', 'LP-PO-2612-02'])).toBe('LP-PO-2612-03')
    expect(generateNextPONumber('PO-V1', ['PO-V1'])).toBe('PO-V2')
    expect(generateNextPONumber('PO-VENDOR', ['PO-VENDOR'])).toBe('PO-VENDOR-02')

    const sampleItems: any[] = [
      { id: '1', sl_no: 1, client_po_item_no: '1', description: 'Item A1', qty: 2, uom: 'PCS', supplier_name: 'VENDOR 1', supplier_po_number: 'PO-V1', po_created: true, supplier_unit_price: 50, l_code: 'L-1', po_currency: 'AED' },
      { id: '2', sl_no: 2, client_po_item_no: '2', description: 'Item A2', qty: 3, uom: 'PCS', supplier_name: 'VENDOR 1', supplier_po_number: 'PO-V1', po_created: true, supplier_unit_price: 20, l_code: 'L-2', po_currency: 'AED' },
      { id: '3', sl_no: 3, client_po_item_no: '3', description: 'Item B1', qty: 4, uom: 'PCS', supplier_name: 'VENDOR 2', supplier_po_number: 'PO-V2', po_created: true, supplier_unit_price: 25, l_code: 'L-3', po_currency: 'AED' },
      { id: '4', sl_no: 4, client_po_item_no: '4', description: 'Item A3', qty: 1, uom: 'PCS', supplier_name: 'VENDOR 1', supplier_po_number: 'PO-V1-B', po_created: true, supplier_unit_price: 80, l_code: 'L-4', po_currency: 'AED' },
      { id: '5', sl_no: 5, client_po_item_no: '5', description: 'Rejected', qty: 1, uom: 'PCS', supplier_name: 'VENDOR 1', supplier_po_number: 'PO-V1', po_created: true, is_rejected: true },
    ]
    const groups = groupItemsIntoPOOrders(sampleItems, 'AED')
    expect(groups).toHaveLength(3)
    expect(groups[0]).toMatchObject({ poNumber: 'PO-V1', supplierName: 'VENDOR 1', itemCount: 2, totalQty: 5, totalAmount: 160 })
    expect(groups[1]).toMatchObject({ poNumber: 'PO-V2', supplierName: 'VENDOR 2', itemCount: 1, totalQty: 4, totalAmount: 100 })
    expect(groups[2]).toMatchObject({ poNumber: 'PO-V1-B', supplierName: 'VENDOR 1', itemCount: 1, totalQty: 1, totalAmount: 80 })

    const pdf = await buildSupplierPOPdfBytes(groups[0].items, {
      supplierName: groups[0].supplierName,
      supplierPONumber: groups[0].poNumber,
      currency: 'AED',
      poDate: '2026-12-02',
    })
    expect(pdf.length).toBeGreaterThan(500)
    expect(String.fromCharCode(...pdf.slice(0, 5))).toBe('%PDF-')
  })

  const buildSyntheticSOPdfFile = async (fileName: string, textLines: string[]): Promise<File> => {
    const pdfDoc = await PDFDocument.create()
    const page = pdfDoc.addPage([595, 842])
    const streamBody = textLines
      .map((txt, idx) => `BT 1 0 0 1 40 ${780 - idx * 14} Tm (${txt.replace(/([()\\])/g, '\\$1')}) Tj ET`)
      .join('\n')
    const streamRef = pdfDoc.context.register(pdfDoc.context.stream(streamBody))
    page.node.set(PDFName.of('Contents'), streamRef)
    const pdfBytes = await pdfDoc.save()
    return new File([pdfBytes as unknown as BlobPart], fileName, { type: 'application/pdf' })
  }

  it('extracts L-Codes directly from uploaded Sales Order PDF item codes starting with L and classifies remaining -STOCK items as regular stock', async () => {
    expect(isLocalPurchaseProductCode('LSNPL2515S160')).toBe(true)
    expect(isLocalPurchaseProductCode('LEL9065S40WPB')).toBe(true)
    expect(isLocalPurchaseProductCode('EL9080S40WPBBENKAN-STOCK')).toBe(false)
    expect(resolveItemLCode('LSNPL2515S160')).toBe('LSNPL2515S160')
    expect(resolveItemLCode('WN80150S80RFA105MFF-STOCK')).toBe('')

    const file = await buildSyntheticSOPdfFile('MSG-1126-2233-SO-Test.pdf', [
      'Sales Order# MSG-1126-2233',
      'Bill To',
      'CREST SOLUTIONS FZE',
      'Ref# : CS/PO/1018',
      '#',
      'Item & Description',
      'Client PO',
      'Item No',
      'Qty',
      'Rate',
      'Amount',
      '1 LEL9065S40WPB',
      'ELBOW 2.1/2", 90 DEG, SCH.40, BW, SMLS, A234WPB',
      '1',
      '4.00',
      'pcs',
      '120.00',
      '480.00',
      '2 LSNPL2515S160',
      'SWAGE NIPPLE 1" X 1/2", SCH.160, SMLS, A105N',
      '2',
      '6.00',
      'pcs',
      '85.00',
      '510.00',
      '3 WN80150S80RFA105MFF-STOCK',
      'FLANGE 3", 150#, WNRF, A105N (MACHINED FROM S.80 TO S.40)',
      '3',
      '2.00',
      'pcs',
      '150.00',
      '300.00',
    ])
    const parsed = await parseCustomerSOPDF(file)

    expect(parsed.soNumber).toBe('MSG-1126-2233')
    expect(parsed.items).toHaveLength(3)

    const localParsed = parsed.items.filter(it => it.itemCode.startsWith('L'))
    const stockParsed = parsed.items.filter(it => !it.itemCode.startsWith('L'))
    expect(localParsed).toHaveLength(2)
    expect(stockParsed).toHaveLength(1)

    for (const lp of localParsed) {
      expect(lp.purchaseType).toBe('local_purchase')
      expect(lp.lCode).toBe(lp.itemCode)
    }
    for (const sp of stockParsed) {
      expect(sp.itemCode).toMatch(/-STOCK$/i)
      expect(sp.purchaseType).toBe('regular')
      expect(sp.lCode).toBeUndefined()
    }

    // Verify db.createSalesOrder keeps the exact SO item code as l_code without truncating/corrupting it
    const orderRes = db.createSalesOrder({
      customer_name: parsed.customerName || 'CREST SOLUTIONS FZE',
      po_number: parsed.poNumber || 'CS/PO/1018',
      so_number: 'SO-TEST-LCODE-2233',
      required_delivery_date: '2026-12-20',
      items: parsed.items.map(it => ({
        item_code: it.itemCode,
        item_description: it.itemDescription,
        required_qty: it.requiredQty,
        heat_number: it.heatNumber,
        l_code: it.lCode,
        purchase_type: it.purchaseType,
        is_local: it.purchaseType === 'local_purchase',
      })),
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(orderRes.success).toBe(true)
    const line1 = orderRes.order!.items.find(i => i.item_code === 'LEL9065S40WPB')
    const line2 = orderRes.order!.items.find(i => i.item_code === 'LSNPL2515S160')
    const line3 = orderRes.order!.items.find(i => i.item_code === 'WN80150S80RFA105MFF-STOCK')
    expect(line1?.l_code).toBe('LEL9065S40WPB')
    expect(line1?.purchase_type).toBe('local_purchase')
    expect(line2?.l_code).toBe('LSNPL2515S160')
    expect(line3?.l_code).toBeUndefined()
    expect(line3?.purchase_type).toBe('regular')
  })

  it('extracts customer DISCOUNT row from SO PDF without adding it as a line item and deducts it from client invoice totals', async () => {
    const discPdfFile = await buildSyntheticSOPdfFile('MSG-1126-2254-SO.pdf', [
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
      '1 LSW40150S80RF',
      'FLANGE 1.1/2", 150#, SCH.80, SWRF, A105N',
      '1',
      '10.00',
      'pcs',
      '500.00',
      '5,000.00',
      '2 WN80150S40RF-STOCK',
      'FLANGE 3", 150#, SCH.40, WNRF, A105N',
      '2',
      '20.00',
      'pcs',
      '1,000.00',
      '20,000.00',
      '3 DISCOUNT 1.00 -3,250.00 -3,250.00',
      'Sub Total',
      '21,750.00',
      'Standard Rate (5%)',
      '1,087.50',
      'Total',
      '22,837.50',
    ])
    const parsedDisc = await parseCustomerSOPDF(discPdfFile)

    expect(parsedDisc.soNumber).toBe('MSG-1126-2254')
    expect(parsedDisc.items).toHaveLength(2)
    expect(parsedDisc.items.some(it => /discount/i.test(it.itemDescription) || /discount/i.test(it.itemCode))).toBe(false)
    expect(parsedDisc.discount).toBe(3250)

    const itemsSubtotal = parsedDisc.items.reduce((sum, it) => sum + (it.requiredQty || 1) * (it.rate || 0), 0)
    expect(Math.round((itemsSubtotal - (parsedDisc.discount || 0)) * 100) / 100).toBe(21750)

    // Non-discount SO should remain clean with discount undefined
    const noDiscFile = await buildSyntheticSOPdfFile('MSG-1126-2227-SO.pdf', [
      'Sales Order# MSG-1126-2227',
      'Bill To',
      'SPEC OIL & GAS FZCO',
      'Ref# : PO-08011',
      '#',
      'Item & Description',
      'Client PO',
      'Item No',
      'Qty',
      'Rate',
      'Amount',
      '1 WN80150S40RF-STOCK',
      'FLANGE 3", 150#, SCH.40, WNRF, A105N',
      '1',
      '5.00',
      'pcs',
      '200.00',
      '1,000.00',
      'Sub Total',
      '1,000.00',
    ])
    const parsedNoDisc = await parseCustomerSOPDF(noDiscFile)
    expect(parsedNoDisc.discount).toBeUndefined()

    // Persist & update discount on SalesOrder and verify CIPL invoice totals deduct discount
    const created = db.createSalesOrder({
      customer_name: parsedDisc.customerName || 'SPEC OIL & GAS FZCO',
      po_number: parsedDisc.poNumber || 'PO-08057',
      so_number: 'SO-DISC-TEST-2254',
      required_delivery_date: '2026-12-20',
      discount: parsedDisc.discount,
      items: parsedDisc.items.slice(0, 2).map(it => ({
        item_code: it.itemCode,
        item_description: it.itemDescription,
        required_qty: it.requiredQty,
        unit_price: it.rate,
      })),
      userEmail: 'admin@msgoilfield.ae',
    })
    expect(created.success).toBe(true)
    expect(created.order?.discount).toBe(3250)

    const ciplSummary = computeCIPLPackageSummaries({
      client: 'SPEC OIL & GAS FZCO',
      consigneeAddress: 'Dubai',
      poNumber: 'PO-08057',
      msgRef: 'MSG-1126-2254',
      invoiceNumber: 'INV-2254',
      invoiceDate: '2026-12-02',
      currency: 'AED',
      template: 'standard',
      labelTemplate: 'warehouse_standard',
      discount: 3250,
      items: [
        {
          id: '1',
          sl_no: 1,
          client_po_item_no: '1',
          description: 'Item 1',
          qty: 10,
          uom: 'PCS',
          heat_number: 'H1',
          certificate_number: 'MTC-1',
          make: 'BENKAN',
          remarks: '',
          supplier_name: 'STOCK',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: 'Thailand',
          unit_price: 500,
          total_price: 5000,
          unit_weight_kg: 1,
          total_net_weight_kg: 10,
          total_gross_weight_kg: 11,
          package_no: '1',
        },
      ],
      packages: [
        {
          id: 'PKG-1',
          packageNo: '1',
          packageType: 'PALLET',
          dimensions: '100x100x80',
          tareWeightKg: 10,
        },
      ],
    })
    expect(ciplSummary.subtotalAmount).toBe(5000)
    expect(ciplSummary.discount).toBe(3250)
    expect(ciplSummary.totalAmount).toBe(1750)
  })

  it('computes Client PO Item group totals and synchronizes X OF TOTAL labels across Stock and Local splits (e.g. 14 OF 64, 35 OF 64, 15 OF 64)', () => {
    const groupedRows: { id: string; client_po_item_no: string; qty: number | string; split_qty?: string }[] = [
      { id: 'r1', client_po_item_no: '12', qty: 14 },
      { id: 'r2', client_po_item_no: '12', qty: 35 },
      { id: 'r3', client_po_item_no: '12', qty: 15 },
    ]
    expect(computeClientItemGroupTotal(groupedRows, groupedRows[1])).toBe(64)

    const labeled = normalizeSplitQtyLabels(groupedRows)
    expect(labeled[0].qty).toBe('14 OF 64')
    expect(labeled[1].qty).toBe('35 OF 64')
    expect(labeled[2].qty).toBe('15 OF 64')

    // Standalone 50 pc split -> 35 OF 50 and 15 OF 50
    const ungroupedSplit = normalizeSplitQtyLabels([
      { id: 'u1', client_po_item_no: '99', qty: 35 },
      { id: 'u2', client_po_item_no: '99', qty: 15 },
    ])
    expect(ungroupedSplit[0].qty).toBe('35 OF 50')
    expect(ungroupedSplit[1].qty).toBe('15 OF 50')

    // Single remaining row unwraps cleanly
    const singleRemaining = normalizeSplitQtyLabels([labeled[0]])
    expect(singleRemaining[0].qty).toBe(14)
    expect(singleRemaining[0].split_qty).toBeUndefined()
  })

  it('merges PDF TJ kerning words, sorts Zoho text by visual coordinates (y DESC, x ASC), guards duplicate position numbers, and parses multi-heat specs', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([600, 800])
    const rawStreamContent = [
      'BT',
      '/F1 10 Tf',
      // Deliberately emit footer & out-of-order columns in stream order to verify (y DESC, x ASC) reconstruction
      '1 0 0 1 50 400 Tm (Sub Total) Tj',
      '1 0 0 1 520 750 Tm (Amount) Tj',
      '1 0 0 1 450 750 Tm (Rate) Tj',
      '1 0 0 1 380 750 Tm (Qty) Tj',
      '1 0 0 1 310 750 Tm (Client PO Item No) Tj',
      '1 0 0 1 80 750 Tm (Item & Description) Tj',
      '1 0 0 1 30 750 Tm (#) Tj',
      '1 0 0 1 30 780 Tm (Sales Order# MSG-1126-2259) Tj',
      '1 0 0 1 30 765 Tm (Ref# : PO-9988) Tj',
      // Item 21 with kerning TJ split word & multi-heat annotation
      '1 0 0 1 520 650 Tm (400.00) Tj',
      '1 0 0 1 450 650 Tm (100.00) Tj',
      '1 0 0 1 380 650 Tm (4) Tj',
      '1 0 0 1 310 650 Tm (17) Tj',
      '1 0 0 1 80 635 Tm [(REDUC) 25 (ING TEE 6"X3", WPL6, HEAT NO: 65N11M052\\(3\\)/65N11M052-1\\(1\\) LN: EB-1)] TJ',
      '1 0 0 1 30 650 Tm (21) Tj',
      '1 0 0 1 80 650 Tm (RT150150WP6-STOCK) Tj',
      // Item 24 where duplicate row pos (24) appears before Client PO 19, Qty 3, Rate 56.55, Amount 169.65
      '1 0 0 1 30 580 Tm (24) Tj',
      '1 0 0 1 80 580 Tm (SO503KA105NJD-STOCK) Tj',
      '1 0 0 1 80 565 Tm [(GALVAN) 18 (ISED ) (SL) 15 (IP ON FLANGE)] TJ',
      '1 0 0 1 300 580 Tm (24) Tj',
      '1 0 0 1 325 580 Tm (19) Tj',
      '1 0 0 1 380 580 Tm (3) Tj',
      '1 0 0 1 450 580 Tm (56.55) Tj',
      '1 0 0 1 520 580 Tm (169.65) Tj',
      'ET',
    ].join('\n')
    const stream = doc.context.flateStream(rawStreamContent)
    const ref = doc.context.register(stream)
    page.node.set(PDFName.of('Contents'), ref)
    const pdfBytes = await doc.save()
    const pdfFile = new File([pdfBytes.slice().buffer], 'MSG-1126-2259.pdf', { type: 'application/pdf' })

    const parsed = await parseCustomerSOPDF(pdfFile)
    expect(parsed.items).toHaveLength(2)

    const item21 = parsed.items[0]
    expect(item21.clientPoItemNo).toBe('17')
    expect(item21.requiredQty).toBe(4)
    expect(item21.itemDescription).toContain('REDUCING TEE')
    expect(item21.itemDescription).not.toContain('REDUC ING')
    expect(item21.heatNumber).toBe('65N11M052(3)/65N11M052-1(1)')

    const item24 = parsed.items[1]
    expect(item24.clientPoItemNo).toBe('19')
    expect(item24.requiredQty).toBe(3)
    expect(item24.rate).toBe(56.55)
    expect(item24.itemDescription).toContain('GALVANISED')
    expect(item24.itemDescription).toContain('SLIP ON')
    expect(item24.itemDescription).not.toContain('GALVAN ISED')
    expect(item24.itemDescription).not.toContain('SL IP')
  })

  it('extracts Excel Certificate No, deduplicates vault heat options, and auto-splits multi-heat stock (1 + 3 = 4)', async () => {
    // 1. Single-row Excel parsing preserves Certificate No -> DB -> Master Stock View
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([
      ['Item Name', 'Description', 'Heat Number', 'Certificate No', 'Stock On Hand', 'Supplier', 'Warehouse Location'],
      ['RT15080WP6-STOCK', 'REDUCING TEE 6"X3", WPL6', '65N11M052', 'T202311820106', 1, 'BENKAN THAILAND', 'LN-EB1'],
      ['RT15080WP6-STOCK', 'REDUCING TEE 6"X3", WPL6', '65N11M052-1', 'T202311820106', 3, 'BENKAN THAILAND', 'LN-EB1'],
    ])
    XLSX.utils.book_append_sheet(wb, ws, 'Stock')
    const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer

    const parsedExcel = parseExcelBuffer(xlsxBuf)
    expect(parsedExcel.validCount).toBe(2)
    expect(parsedExcel.rows[0].certificate_number).toBe('T202311820106')
    expect(parsedExcel.rows[0].selected_mtc_ref).toBe('T202311820106')
    expect(parsedExcel.rows[1].certificate_number).toBe('T202311820106')

    db.importExcelStock(parsedExcel.rows, 'stock.xlsx', 'excel-admin@msgoilfield.ae')
    const stockView = db.getMasterStockView()
    const lotPrimary = stockView.find(l => l.heat_number === '65N11M052')!
    const lotSecondary = stockView.find(l => l.heat_number === '65N11M052-1')!
    expect(lotPrimary.certificate_number).toBe('T202311820106')
    expect(lotSecondary.certificate_number).toBe('T202311820106')

    // 2. Vault options deduplicate repeated entries for the same heat and retain certificateNumber (even when description uses 6"*3")
    const duplicateExtraLots = [
      ...stockView.map(l => ({ ...l, item_description: 'REDUCING TEE 6"*3". SCH.XS, WPL6' })),
      { ...lotPrimary, available_qty: 0, physical_qty: 0 },
    ]
    const options = await getAllVaultHeatOptions(
      'REDUCING TEE 6"X3", WPL6',
      duplicateExtraLots as any,
      db.getMTCs(),
      'RT15080WP6-STOCK'
    )
    const heatPrimaryOpts = options.filter(o => o.heatNumber.toUpperCase() === '65N11M052')
    expect(heatPrimaryOpts).toHaveLength(1)
    expect(heatPrimaryOpts[0].certificateNumber).toBe('T202311820106')

    // 3. Multi-heat stock auto-split divides 4 pcs across 65N11M052 (1 pc) and 65N11M052-1 (3 pcs) with Excel Cert #
    const expanded = expandMultiHeatStockItems(
      [
        {
          id: 'ROW-17',
          sl_no: 21,
          client_po_item_no: '17',
          item_code: 'RT15080WP6-STOCK',
          description: 'REDUCING TEE 6"X3", WPL6, MACHINED FROM S.80 TO S.40',
          qty: 4,
          uom: 'PCS',
          heat_number: '65N11M052',
          certificate_number: '',
          make: '',
          remarks: '',
          supplier_name: 'STOCK',
          supplier_po_number: '',
          hs_code: '73079300',
          country_of_origin: '',
          unit_price: 200,
          total_price: 800,
          unit_weight_kg: 5,
          total_net_weight_kg: 20,
          total_gross_weight_kg: 23,
          package_no: 'PKG # 1',
        },
      ],
      stockView as any,
      db.getMTCs()
    )

    expect(expanded).toHaveLength(2)
    expect(expanded[0].heat_number).toBe('65N11M052')
    expect(expanded[0].qty).toBe('1 OF 4')
    expect(expanded[0].certificate_number).toBe('T202311820106')
    expect(expanded[1].heat_number).toBe('65N11M052-1')
    expect(expanded[1].qty).toBe('3 OF 4')
    expect(expanded[1].certificate_number).toBe('T202311820106')
  })
})
