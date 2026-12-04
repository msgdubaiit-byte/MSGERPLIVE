// Technical Sourcing, Item Splitting, Dual Excel (Client/Stores) & CIPL Engine
// Integrated from https://github.com/konkanishow-gif/msg123

import * as XLSX from 'xlsx'
import ExcelJS from 'exceljs'
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import JSZip from 'jszip'

export function extractQtyNumber(qtyStr: number | string | undefined | null): number {
  if (typeof qtyStr === 'number') return isNaN(qtyStr) ? 0 : qtyStr
  if (!qtyStr) return 0
  const str = String(qtyStr).trim()
  const ofMatch = str.match(/^([\d.]+)\s*(?:OF|of)/i)
  if (ofMatch) {
    return parseFloat(ofMatch[1]) || 0
  }
  return parseFloat(str.replace(/,/g, '')) || 0
}

export function extractTotalQtyNumber(qtyStr: number | string | undefined | null): number {
  if (typeof qtyStr === 'number') return isNaN(qtyStr) ? 0 : qtyStr
  if (!qtyStr) return 0
  const str = String(qtyStr).trim()
  const ofMatch = str.match(/([\d.]+)\s*(?:OF|of)\s*([\d.]+)/i)
  if (ofMatch && ofMatch[2]) {
    return parseFloat(ofMatch[2]) || 0
  }
  return extractQtyNumber(qtyStr)
}

export function formatQtyValue(val: number): string {
  const rounded = Math.round(val * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

export function getClientItemGroupKey(item: { client_po_item_no?: string; group_id?: string }): string {
  const cNo = String(item.client_po_item_no || '').trim()
  if (cNo) return `po:${cNo}`
  const gId = String(item.group_id || '').trim()
  if (gId) return `grp:${gId}`
  return ''
}

/**
 * Computes the total required quantity across all active (non-rejected) rows
 * sharing the same Client PO Item No (or group_id), so partial/multi-source splits
 * display the true overall fraction (e.g. "35 OF 64" when Stock has 14 + Local has 50).
 */
export function computeClientItemGroupTotal(
  allItems: { id?: string; client_po_item_no?: string; group_id?: string; qty?: number | string; total_qty?: number; is_rejected?: boolean }[],
  targetItem: { id?: string; client_po_item_no?: string; group_id?: string; qty?: number | string; total_qty?: number }
): number {
  const key = getClientItemGroupKey(targetItem)
  const targetQty = extractQtyNumber(targetItem.qty)
  if (!key) {
    return Math.max(targetQty, extractTotalQtyNumber(targetItem.qty), Number(targetItem.total_qty || 0))
  }
  const activeSiblings = allItems.filter(it => !it.is_rejected && getClientItemGroupKey(it) === key)
  if (activeSiblings.length <= 1) {
    return Math.max(targetQty, extractTotalQtyNumber(targetItem.qty), Number(targetItem.total_qty || 0))
  }
  const sum = activeSiblings.reduce((acc, it) => acc + extractQtyNumber(it.qty), 0)
  return Math.round(sum * 100) / 100
}

/**
 * Synchronizes "X OF TOTAL" split labels across all active rows grouped by Client PO Item No.
 * Groups with 2+ rows receive consistent "<batch> OF <groupTotal>" labels; single-row groups unwrap cleanly.
 */
export function normalizeSplitQtyLabels<T extends {
  id?: string
  client_po_item_no?: string
  group_id?: string
  qty: number | string
  split_qty?: string
  total_qty?: number
  is_rejected?: boolean
}>(items: T[]): T[] {
  const groupTotals = new Map<string, { count: number; total: number; groupId: string }>()

  items.forEach(it => {
    if (it.is_rejected) return
    const key = getClientItemGroupKey(it)
    if (!key) return
    const cur = groupTotals.get(key) || {
      count: 0,
      total: 0,
      groupId: it.group_id || `grp-${String(it.client_po_item_no || '').trim() || key}`,
    }
    cur.count += 1
    cur.total = Math.round((cur.total + extractQtyNumber(it.qty)) * 100) / 100
    if (!cur.groupId && it.group_id) cur.groupId = it.group_id
    groupTotals.set(key, cur)
  })

  return items.map(it => {
    if (it.is_rejected) return it
    const key = getClientItemGroupKey(it)
    const grp = key ? groupTotals.get(key) : undefined
    const batchQty = extractQtyNumber(it.qty)

    if (grp && grp.count > 1 && grp.total > 0) {
      const label = `${formatQtyValue(batchQty)} OF ${formatQtyValue(grp.total)}`
      return {
        ...it,
        qty: label,
        split_qty: label,
        total_qty: grp.total,
        group_id: grp.groupId,
      }
    }

    if (it.split_qty || it.group_id || it.total_qty || (typeof it.qty === 'string' && /\bOF\b/i.test(it.qty))) {
      const copy: any = { ...it, qty: batchQty }
      delete copy.split_qty
      delete copy.total_qty
      delete copy.group_id
      return copy as T
    }

    return it
  })
}

export interface SourcingLineItem {
  id: string
  sl_no: number
  client_po_item_no: string
  item_code?: string
  description: string
  qty: number | string
  split_qty?: string
  total_qty?: number
  group_id?: string
  uom: string
  heat_number: string
  certificate_number: string
  make: string
  remarks: string
  supplier_name: string
  supplier_po_number: string
  hs_code: string
  country_of_origin: string
  unit_price: number
  total_price: number
  unit_weight_kg: number
  total_net_weight_kg: number
  total_gross_weight_kg: number
  package_type?: string
  package_no: string
  is_machined?: boolean
  parent_sl_no?: number
  is_new_added?: boolean
  l_code?: string
  is_local?: boolean
  purchase_type?: 'regular' | 'local_purchase'
  supplier_unit_price?: number
  supplier_total_price?: number
  po_ordered_qty?: number
  po_created?: boolean
  po_date?: string
  po_delivery_date?: string
  po_payment_terms?: string
  po_delivery_location?: string
  po_currency?: 'AED' | 'USD'
  po_notes?: string
  is_rejected?: boolean
  rejection_reason?: string
  rejected_at?: string
  original_po_number?: string
  original_supplier_name?: string
  replacement_po_number?: string
  replacement_supplier_name?: string
  reordered?: boolean
}

export interface MasterStockCheckLot {
  heat_number?: string
  item_code?: string
  item_description?: string
  available_qty?: number
  physical_qty?: number
  purchase_type?: string
  l_code?: string
  certificate_number?: string
  mtc_ref?: string
  make?: string
  country_of_origin?: string
  supplier_name?: string
}

export interface OrderAllocationCheck {
  sales_order_item_id?: string
  so_item_id?: string
  allocation_status?: string
  allocated_qty?: number
}

export function isExplicitStockItemCode(itemCode?: string | null): boolean {
  const code = String(itemCode || '').trim().toUpperCase()
  if (!code) return false
  return /(?:^|[-_])STOCK$/i.test(code) || code.includes('-STOCK') || code.includes('_STOCK')
}

export function parseMultiHeatSpec(rawHeat?: string | null): Array<{ heat: string; qty: number }> {
  const str = String(rawHeat || '').trim()
  if (!str) return []
  const matches = Array.from(str.matchAll(/([A-Za-z0-9][A-Za-z0-9\-_]{2,})\s*\(\s*(\d+(?:\.\d+)?)\s*\)/g))
  if (matches.length < 2) return []
  return matches
    .map(m => ({ heat: m[1].trim(), qty: parseFloat(m[2]) || 0 }))
    .filter(s => s.heat && s.qty > 0)
}

export function resolveStockLotCertInfo(
  heatNumber: string,
  masterStock: MasterStockCheckLot[] = [],
  dbMtcs: Array<{ heat_number?: string; certificate_reference?: string; supplier_name?: string }> = []
): { certRef: string; availQty: number; make: string; countryOfOrigin: string } {
  const key = (heatNumber || '').trim().toUpperCase()
  if (!key) return { certRef: '', availQty: 0, make: '', countryOfOrigin: '' }
  const matchingLots = masterStock.filter(l => (l.heat_number || '').trim().toUpperCase() === key)
  const preferredLot =
    matchingLots.find(l => (l.available_qty ?? 0) > 0 && Boolean(l.certificate_number || l.mtc_ref)) ||
    matchingLots.find(l => (l.available_qty ?? 0) > 0) ||
    matchingLots.find(l => Boolean(l.certificate_number || l.mtc_ref)) ||
    matchingLots[0]
  const matchingMtc = dbMtcs.find(m => (m.heat_number || '').trim().toUpperCase() === key)
  const certRef = String(
    preferredLot?.certificate_number || preferredLot?.mtc_ref || matchingMtc?.certificate_reference || ''
  ).trim()
  const availQty = matchingLots.reduce((sum, l) => sum + Math.max(0, Number(l.available_qty ?? 0)), 0)
  const make = String(preferredLot?.make || preferredLot?.supplier_name || matchingMtc?.supplier_name || '').trim()
  const countryOfOrigin = String(preferredLot?.country_of_origin || '').trim()
  return { certRef, availQty, make, countryOfOrigin }
}

const isSyntheticCertRef = (cert?: string | null): boolean => {
  const trimmed = String(cert || '').trim()
  return !trimmed || /^MTC-.*\.pdf$/i.test(trimmed) || /^MTC-[A-Z0-9\-_\/]+$/i.test(trimmed)
}

const getHeatFamilyRoot = (heat: string): string => heat.trim().toUpperCase().replace(/-\d+$/, '')

export function expandMultiHeatStockItems(
  inputItems: SourcingLineItem[],
  masterStock: MasterStockCheckLot[] = [],
  dbMtcs: Array<{ heat_number?: string; certificate_reference?: string; supplier_name?: string }> = [],
  options: { autoAssignBlankStockHeats?: boolean } = {}
): SourcingLineItem[] {
  const regularLots = masterStock.filter(
    l => l.purchase_type !== 'local_purchase' && Number(l.available_qty ?? 0) > 0 && Boolean((l.heat_number || '').trim())
  )

  const remainingByHeat = new Map<string, number>()
  const lotsByHeat = new Map<string, MasterStockCheckLot>()
  for (const lot of regularLots) {
    const hKey = (lot.heat_number || '').trim().toUpperCase()
    remainingByHeat.set(hKey, (remainingByHeat.get(hKey) ?? 0) + Math.max(0, Number(lot.available_qty ?? 0)))
    if (!lotsByHeat.has(hKey) || (!lotsByHeat.get(hKey)?.certificate_number && !lotsByHeat.get(hKey)?.mtc_ref)) {
      lotsByHeat.set(hKey, lot)
    }
  }

  const getLotMatchesForItem = (it: SourcingLineItem, primaryHeatKey?: string) => {
    const itCode = (it.item_code || '').trim().toUpperCase()
    const hasRealCode = Boolean(itCode && !itCode.startsWith('ITEM-') && itCode !== 'GENERIC-ITEM')
    const itDesc = (it.description || '').trim()
    const itSize = extractNormalizedSize(itDesc)
    const primaryRoot = primaryHeatKey ? getHeatFamilyRoot(primaryHeatKey) : ''

    const scored: Array<{ heatKey: string; lot: MasterStockCheckLot; score: number }> = []
    for (const [hKey, lot] of lotsByHeat.entries()) {
      if ((remainingByHeat.get(hKey) ?? 0) <= 0) continue
      if (primaryHeatKey && hKey === primaryHeatKey) continue

      const lotCode = (lot.item_code || '').trim().toUpperCase()
      const lotDesc = (lot.item_description || '').trim()
      const lotSize = extractNormalizedSize(lotDesc)
      const sameRoot = Boolean(primaryRoot && getHeatFamilyRoot(hKey) === primaryRoot && (!itSize || !lotSize || itSize === lotSize))
      const sameCode = Boolean(hasRealCode && lotCode && lotCode === itCode)
      const specCompat = Boolean(itDesc && lotDesc && areItemSpecsCompatible(itDesc, `${lotCode} ${lotDesc}`))

      if (sameRoot || sameCode || specCompat) {
        const score = (sameRoot ? 100 : 0) + (sameCode ? 50 : 0) + (specCompat ? 10 : 0)
        scored.push({ heatKey: hKey, lot, score })
      }
    }
    return scored.sort((a, b) => b.score - a.score)
  }

  const out: SourcingLineItem[] = []
  let seqCounter = 0

  for (const it of inputItems) {
    const info = it.heat_number ? resolveStockLotCertInfo(it.heat_number, masterStock, dbMtcs) : null
    const baseItem: SourcingLineItem = {
      ...it,
      ...(info && info.certRef && isSyntheticCertRef(it.certificate_number) ? { certificate_number: info.certRef } : {}),
      ...(!it.make && info?.make ? { make: info.make } : {}),
      ...(!it.country_of_origin && info?.countryOfOrigin ? { country_of_origin: info.countryOfOrigin } : {}),
    }

    const isLocalRow =
      baseItem.is_local === true ||
      baseItem.purchase_type === 'local_purchase' ||
      Boolean((baseItem.l_code || '').trim()) ||
      isLocalPurchaseProductCode(baseItem.item_code) ||
      (baseItem.supplier_name || '').trim().toUpperCase() === 'LOCAL'

    const qtyNeeded = extractQtyNumber(baseItem.qty)
    if (isLocalRow || baseItem.po_created || baseItem.is_rejected || qtyNeeded <= 0) {
      out.push(baseItem)
      continue
    }

    const makeSliceRow = (sliceIdx: number, sliceQty: number, totalQty: number, heat: string): SourcingLineItem => {
      const hKey = heat.trim().toUpperCase()
      const lotInfo = hKey ? resolveStockLotCertInfo(heat, masterStock, dbMtcs) : { certRef: '', availQty: 0, make: '', countryOfOrigin: '' }
      const unitP = Number(baseItem.unit_price || 0)
      const unitWt = Number(baseItem.unit_weight_kg || 0)
      const netWt = Math.round(sliceQty * unitWt * 100) / 100
      const qFmt = formatQtyValue(sliceQty)
      const totFmt = formatQtyValue(totalQty)
      const groupKey = baseItem.group_id || `grp-${baseItem.client_po_item_no || baseItem.sl_no || seqCounter}`
      seqCounter += 1

      return {
        ...baseItem,
        id: sliceIdx === 0 ? baseItem.id : `${baseItem.id}-MH-${seqCounter}`,
        qty: `${qFmt} OF ${totFmt}`,
        split_qty: `${qFmt} OF ${totFmt}`,
        total_qty: totalQty,
        group_id: groupKey,
        heat_number: heat,
        certificate_number: lotInfo.certRef || (hKey === (baseItem.heat_number || '').trim().toUpperCase() ? baseItem.certificate_number : '') || '',
        make: baseItem.make || lotInfo.make || '',
        country_of_origin: baseItem.country_of_origin || lotInfo.countryOfOrigin || '',
        total_price: Math.round(sliceQty * unitP * 100) / 100,
        total_net_weight_kg: netWt,
        total_gross_weight_kg: Math.round(netWt * 1.15 * 100) / 100,
      }
    }

    const parsedMulti = parseMultiHeatSpec(baseItem.heat_number)
    if (parsedMulti.length >= 2) {
      let remaining = qtyNeeded
      const slices: Array<{ heat: string; qty: number }> = []
      const hasAnyStock = parsedMulti.some(s => (remainingByHeat.get(s.heat.toUpperCase()) ?? 0) > 0)

      if (hasAnyStock) {
        for (const s of parsedMulti) {
          if (remaining <= 0) break
          const hKey = s.heat.toUpperCase()
          const avail = remainingByHeat.get(hKey) ?? 0
          if (avail <= 0) continue
          const take = Math.min(remaining, avail)
          remainingByHeat.set(hKey, Math.round((avail - take) * 100) / 100)
          slices.push({ heat: s.heat, qty: take })
          remaining = Math.round((remaining - take) * 100) / 100
        }
        if (remaining > 0) {
          slices.push({ heat: '', qty: remaining })
        }
      } else {
        for (const s of parsedMulti) {
          slices.push(s)
        }
      }

      if (slices.length >= 2) {
        slices.forEach((s, idx) => out.push(makeSliceRow(idx, s.qty, qtyNeeded, s.heat)))
        continue
      }
    }

    const rawHeat = (baseItem.heat_number || '').trim()
    const heatKey = rawHeat.toUpperCase()
    if (heatKey) {
      const primaryAvail = remainingByHeat.get(heatKey) ?? 0
      if (qtyNeeded > 1 && primaryAvail > 0 && primaryAvail < qtyNeeded) {
        const siblings = getLotMatchesForItem(baseItem, heatKey)
        if (siblings.length > 0) {
          const slices: Array<{ heat: string; qty: number }> = [{ heat: rawHeat, qty: primaryAvail }]
          remainingByHeat.set(heatKey, 0)
          let remaining = Math.round((qtyNeeded - primaryAvail) * 100) / 100

          for (const sib of siblings) {
            if (remaining <= 0) break
            const sibAvail = remainingByHeat.get(sib.heatKey) ?? 0
            if (sibAvail <= 0) continue
            const take = Math.min(remaining, sibAvail)
            remainingByHeat.set(sib.heatKey, Math.round((sibAvail - take) * 100) / 100)
            slices.push({ heat: sib.lot.heat_number || sib.heatKey, qty: take })
            remaining = Math.round((remaining - take) * 100) / 100
          }

          if (slices.length >= 2) {
            if (remaining > 0) {
              slices.push({ heat: '', qty: remaining })
            }
            slices.forEach((s, idx) => out.push(makeSliceRow(idx, s.qty, qtyNeeded, s.heat)))
            continue
          }
          remainingByHeat.set(heatKey, primaryAvail)
        }
      } else if (primaryAvail > 0) {
        const take = Math.min(qtyNeeded, primaryAvail)
        remainingByHeat.set(heatKey, Math.round((primaryAvail - take) * 100) / 100)
      }
      out.push(baseItem)
      continue
    }

    if (options.autoAssignBlankStockHeats && (isExplicitStockItemCode(baseItem.item_code) || (baseItem.supplier_name || '').trim().toUpperCase() === 'STOCK')) {
      const candidates = getLotMatchesForItem(baseItem)
      if (candidates.length > 0) {
        let remaining = qtyNeeded
        const slices: Array<{ heat: string; qty: number }> = []
        for (const cand of candidates) {
          if (remaining <= 0) break
          const candAvail = remainingByHeat.get(cand.heatKey) ?? 0
          if (candAvail <= 0) continue
          const take = Math.min(remaining, candAvail)
          remainingByHeat.set(cand.heatKey, Math.round((candAvail - take) * 100) / 100)
          slices.push({ heat: cand.lot.heat_number || cand.heatKey, qty: take })
          remaining = Math.round((remaining - take) * 100) / 100
        }
        if (slices.length === 1 && remaining <= 0) {
          const singleHeat = slices[0].heat
          const lotInfo = resolveStockLotCertInfo(singleHeat, masterStock, dbMtcs)
          out.push({
            ...baseItem,
            heat_number: singleHeat,
            certificate_number: lotInfo.certRef || baseItem.certificate_number,
            make: baseItem.make || lotInfo.make,
            country_of_origin: baseItem.country_of_origin || lotInfo.countryOfOrigin,
          })
          continue
        }
        if (slices.length >= 2) {
          if (remaining > 0) {
            slices.push({ heat: '', qty: remaining })
          }
          slices.forEach((s, idx) => out.push(makeSliceRow(idx, s.qty, qtyNeeded, s.heat)))
          continue
        }
      }
    }

    out.push(baseItem)
  }

  return normalizeSplitQtyLabels(out)
}

export function isLocalPurchaseItem(item?: {
  item_code?: string
  description?: string
  item_description?: string
  supplier_name?: string
  supplier_po_number?: string
  remarks?: string
  l_code?: string
  is_local?: boolean
  purchase_type?: string
  is_machined?: boolean
} | null): boolean {
  if (!item) return false
  if (
    item.is_local === true ||
    item.purchase_type === 'local_purchase' ||
    Boolean((item.l_code || '').trim()) ||
    isLocalPurchaseProductCode(item.item_code) ||
    (item.supplier_po_number || '').trim().toUpperCase().startsWith('LP-') ||
    (item.supplier_name || '').trim().toUpperCase().includes('LOCAL') ||
    (item.remarks || '').toLowerCase().includes('local purchase')
  ) {
    return true
  }
  if (isExplicitStockItemCode(item.item_code) || (item.supplier_name || '').trim().toUpperCase() === 'STOCK') {
    return false
  }
  const descAndRemarks = `${item.description || item.item_description || ''} ${item.remarks || ''}`
  return (
    Boolean(item.is_machined) ||
    isMeaningfulItem({ description: item.description || item.item_description, remarks: item.remarks }) ||
    /\bNON[-\s]?STOCK\b/i.test(descAndRemarks)
  )
}

/**
 * Returns remaining pending quantity eligible for Create Purchase Order.
 * Stock items, rejected items, and items already fully included in a created PO return 0.
 */
export function getRemainingPurchaseQty(
  item: {
    id?: string
    qty?: number | string
    heat_number?: string
    item_code?: string
    description?: string
    item_description?: string
    supplier_name?: string
    supplier_po_number?: string
    remarks?: string
    l_code?: string
    is_local?: boolean
    purchase_type?: string
    is_machined?: boolean
    po_ordered_qty?: number
    po_created?: boolean
    is_rejected?: boolean
  },
  masterStock: MasterStockCheckLot[] = [],
  activeOrderAllocations: OrderAllocationCheck[] = []
): number {
  if (!item) return 0
  if (isItemAvailableInStock(item, masterStock, activeOrderAllocations)) return 0
  if (item.po_created || item.is_rejected) return 0
  const total = extractQtyNumber(item.qty)
  if (total <= 0) return 0
  const ordered = Number(item.po_ordered_qty ?? 0)
  return Math.max(0, Math.round((total - ordered) * 100) / 100)
}

/**
 * Determines whether a sourcing line item is currently available in regular warehouse stock.
 * Items that are available in stock are ineligible for Local Purchase; only non-stock items
 * (and existing Local Purchase lines) may be procured via Local Purchase with an L-Code.
 */
const STOCK_CHECK_DN_TO_INCH: Record<string, string> = {
  '15': '0.5',
  '20': '0.75',
  '25': '1',
  '30': '1.25',
  '32': '1.25',
  '40': '1.5',
  '50': '2',
  '65': '2.5',
  '80': '3',
  '100': '4',
  '125': '5',
  '150': '6',
  '200': '8',
  '250': '10',
  '300': '12',
  '350': '14',
  '400': '16',
  '450': '18',
  '500': '20',
  '600': '24',
}

const VALID_SPEC_NPS_SIZES = new Set([
  '0.25', '0.375', '0.5', '0.75', '1', '1.25', '1.5', '2', '2.5', '3',
  '3.5', '4', '5', '6', '8', '10', '12', '14', '16', '18', '20', '24',
])

function normalizeSpecSizeToken(raw: string): string {
  const s = raw.trim()
  if (s === '1.12') return '1.5'
  if (s.includes('.')) {
    return s.replace(/0+$/, '').replace(/\.$/, '')
  }
  return s
}

export function extractNormalizedSize(text?: string | null): string | null {
  if (!text) return null
  let t = String(text).toUpperCase()
  t = t.replace(/\b(\d+)\s*[-\s.]\s*1\/2\b/g, (_m, w) => String(parseInt(w, 10) + 0.5))
  t = t.replace(/\b(\d+)\s*[-\s.]\s*1\/4\b/g, (_m, w) => String(parseInt(w, 10) + 0.25))
  t = t.replace(/\b(\d+)\s*[-\s.]\s*3\/4\b/g, (_m, w) => String(parseInt(w, 10) + 0.75))
  t = t.replace(/3\/4/g, '0.75').replace(/1\/2/g, '0.5').replace(/1\/4/g, '0.25').replace(/3\/8/g, '0.375')
  t = t.replace(/^\s*\d+\s*-\s*/, '')
  t = t.replace(/\b(?:HN|HEAT|HT)\s*[-:#]?\s*(?:NO\.?\s*)?[A-Z0-9-]+\b/g, ' ')
  t = t.replace(/\b(?:150|300|600|900|1500|2500|3000|6000|9001500)\s*(?:#|LBS?)\b/g, ' ')
  t = t.replace(/\bCL\.?\s*(?:150|300|600|900|1500|2500|3000)\b/g, ' ')
  t = t.replace(/\b(?:B16\.\d+|B36\.\d+|SP-\d+|A105N?|SA\s*105N?|A106\s*GR\.?\s*B?|A234|A403|A420|A860|A182|WPL6|WPHY\d+|WP304\/?304L?|WP316\/?316L?|F304\/?304L?|F316\/?316L?|SS316L?|WPB)\b/g, ' ')
  t = t.replace(/\b(?:SCH\.?\s*\d+[A-Z]*|S\.?\d+[A-Z]*|90\s*DEG|45\s*DEG|180\s*DEG|90EL|45EL)\b/g, ' ')
  t = t.replace(/\(QTY-\d+\)|\bQTY[-\s]*\d+\b|\(\d+NOS\)/g, ' ')
  t = t.replace(/\bDN\s*(\d+)\b/g, (_m, dn) => ` ${STOCK_CHECK_DN_TO_INCH[dn] || dn}IN `)

  const twoDim = t.match(/(\d+(?:\.\d+)?)\s*(?:["\u201d']|''|IN(?:CH)?)?\s*[X*\u00d7]\s*(\d+(?:\.\d+)?)\s*(?:["\u201d']|''|IN(?:CH)?)?/)
  if (twoDim) {
    const a = normalizeSpecSizeToken(twoDim[1])
    const b = normalizeSpecSizeToken(twoDim[2])
    if (VALID_SPEC_NPS_SIZES.has(a) && VALID_SPEC_NPS_SIZES.has(b)) {
      return `${a}x${b}`
    }
  }

  const explicitInch = t.match(/\b(\d+(?:\.\d+)?)\s*(?:["\u201d']|''|IN(?:CH)?\b)/)
  if (explicitInch) {
    const n = normalizeSpecSizeToken(explicitInch[1])
    if (VALID_SPEC_NPS_SIZES.has(n)) return n
  }

  const tokens = t.match(/(?<![A-Z0-9.])(\d+(?:\.\d+)?)(?![A-Z0-9.])/g) || []
  for (const tok of tokens) {
    const n = normalizeSpecSizeToken(tok)
    if (VALID_SPEC_NPS_SIZES.has(n)) return n
  }

  return null
}

export interface ItemSpecSignature {
  size: string | null
  fittingType: string | null
  scheduleOrClass: string | null
  grade: string | null
}

export function parseItemSpecSignature(text?: string | null): ItemSpecSignature {
  const raw = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim()
  if (!raw) return { size: null, fittingType: null, scheduleOrClass: null, grade: null }

  const size = extractNormalizedSize(raw)

  let fittingType: string | null = null
  if (/\bCONC?\.?\s*RED|\bRED\.?\s*CONC|\bCONCENTRIC\s+RED|\bRC\s+(?:WPB|WPL6|A|S\d|\d)|^(?:\d+-)?RC\b|\bL?CR\d/i.test(raw)) {
    fittingType = 'CONC_RED'
  } else if (/\bECC?\.?\s*RED|\bRED\.?\s*ECC|\bECCENTRIC\s+RED|\bER\s+(?:WPB|WPL6|A|S\d|\d)|^(?:\d+-)?ER\b|\bL?ER\d/i.test(raw)) {
    fittingType = 'ECC_RED'
  } else if (/\bRED\.?\s*TEE\b|\bREDUCING\s+TEE\b|\bRT\s+(?:WPB|WPL6|A)|^(?:\d+-)?RT\b|\bL?RT\d/i.test(raw)) {
    fittingType = 'RED_TEE'
  } else if (/\bEQUAL\s+TEE\b|\bTEE\b|\bT\s+(?:WPB|WPL6|F\d+|SS)|^(?:\d+-)?T\s+|\bL?TEE\d/i.test(raw)) {
    fittingType = 'EQUAL_TEE'
  } else if (/\b45\s*DEG\b|\bEL(?:BOW)?\s*45\b|\b45EL\b|\bL?EL45\b/i.test(raw)) {
    fittingType = 'ELBOW_45'
  } else if (/\b90\s*DEG\b|\bEL(?:BOW)?\s*90\b|\b90EL\b|\bL?EL90\b|\bELBOW\b/i.test(raw)) {
    fittingType = 'ELBOW_90'
  } else if (/\bCAP\b|\bCA\s+(?:WPB|WPL6)\b/i.test(raw)) {
    fittingType = 'CAP'
  } else if (/\bBLIND\b|\bBL\s+IND\b|\bLBL\d/i.test(raw)) {
    fittingType = 'BLIND_FLANGE'
  } else if (/\bSWRF\b|\bSW\s*RF\b|\bSOCKET\s*WELD\s+FLANGE\b|\bSOCKETWELD\s+FLANGE\b|\bL?SW\d/i.test(raw)) {
    fittingType = 'SWRF_FLANGE'
  } else if (/\bWNRF\b|\bWELD\s*NECK\b|\bORIFICE\s+FLANGE\b|\bL?WN\d/i.test(raw)) {
    fittingType = 'WNRF_FLANGE'
  } else if (/\bSLIP[\s-]*ON\b|\bSORF\b/i.test(raw)) {
    fittingType = 'SO_FLANGE'
  } else if (/\bFLANGE\b/i.test(raw)) {
    fittingType = 'FLANGE'
  } else if (/\bSOCKOLET\b|\bL?SO\d/i.test(raw)) {
    fittingType = 'SOCKOLET'
  } else if (/\bWELDOLET\b|\bL?WO\d/i.test(raw)) {
    fittingType = 'WELDOLET'
  } else if (/\bTHREADOLET\b|\bL?TO\d/i.test(raw)) {
    fittingType = 'THREADOLET'
  } else if (/\bCOUPLING\b|\bCPL\b/i.test(raw)) {
    fittingType = 'COUPLING'
  } else if (/\bUNION\b/i.test(raw)) {
    fittingType = 'UNION'
  } else if (/\bPLUG\b/i.test(raw)) {
    fittingType = 'PLUG'
  } else if (/\bNIPPLE\b|\bNPL\b/i.test(raw)) {
    fittingType = 'NIPPLE'
  } else if (/\bPIPE\b|\bLPIPE\b/i.test(raw)) {
    fittingType = 'PIPE'
  }

  let scheduleOrClass: string | null = null
  const clsMatch = raw.match(/\b(150|300|600|900|1500|2500|3000|6000|9000)\s*(?:#|LBS?)\b/) || raw.match(/\bCL\.?\s*(150|300|600|900|1500|2500|3000)\b/)
  const schMatch = raw.match(/\b(?:SCH\.?|S\.?)\s*(10S?|20|40S?|80S?|160|STD|XS|XXS)\b/) || raw.match(/\b(XXS|XS|STD|S10S|S40S|S80S|S40|S80|S160)\b/)
  const classPart = clsMatch ? `${clsMatch[1]}#` : ''
  let schPart = schMatch ? schMatch[1] : ''
  if (schPart === 'STD' || schPart === 'S40') schPart = '40'
  if (schPart === 'XS' || schPart === 'S80') schPart = '80'
  if (schPart === 'S40S') schPart = '40S'
  if (schPart === 'S80S') schPart = '80S'
  if (schPart === 'S10S') schPart = '10S'
  if (schPart === 'S160') schPart = '160'
  if (classPart || schPart) {
    scheduleOrClass = [classPart, schPart ? `SCH${schPart}` : ''].filter(Boolean).join('|')
  }

  let grade: string | null = null
  if (/\bWPL6\b|\bA350\s*(?:GR\.?)?\s*LF2\b|\bLF2\b/i.test(raw)) grade = 'LTCS'
  else if (/\b316L?\b|\bF316/i.test(raw)) grade = 'SS316'
  else if (/\b304L?\b|\bF304/i.test(raw)) grade = 'SS304'
  else if (/\bWPHY\d*\b/i.test(raw)) grade = 'WPHY'
  else if (/\bWPB\b|\bA234\b/i.test(raw)) grade = 'WPB'
  else if (/\bA105N?\b/i.test(raw)) grade = 'A105'
  else if (/\bA106\b/i.test(raw)) grade = 'A106'

  return { size, fittingType, scheduleOrClass, grade }
}

export function areItemSpecsCompatible(aText?: string | null, bText?: string | null): boolean {
  const a = parseItemSpecSignature(aText)
  const b = parseItemSpecSignature(bText)

  // Sizes must match whenever both specify a size (or when target specifies a size)
  if (a.size && b.size && a.size !== b.size) return false
  if (a.size && !b.size) return false

  // Fitting categories must match when both are known (e.g. CONC_RED != ECC_RED != EQUAL_TEE, SWRF != WNRF)
  if (a.fittingType && b.fittingType && a.fittingType !== b.fittingType) return false

  // Schedule / rating parts must match when both specify one
  if (a.scheduleOrClass && b.scheduleOrClass) {
    const aParts = a.scheduleOrClass.split('|')
    const bParts = b.scheduleOrClass.split('|')
    const aCls = aParts.find(p => p.endsWith('#'))
    const bCls = bParts.find(p => p.endsWith('#'))
    const aSch = aParts.find(p => p.startsWith('SCH'))
    const bSch = bParts.find(p => p.startsWith('SCH'))
    if (aCls && bCls && aCls !== bCls) return false
    if (aSch && bSch && aSch !== bSch) return false
  }

  // Material grade must match when both specify one (WPB != LTCS/WPL6 != SS316)
  if (a.grade && b.grade && a.grade !== b.grade) return false

  return Boolean(a.size || a.fittingType)
}

export function isLocalPurchaseProductCode(itemCode?: string | null): boolean {
  const code = String(itemCode || '').trim().toUpperCase()
  if (!code) return false
  if (code.endsWith('-STOCK') || code.includes('STOCK')) return false
  if (
    code.startsWith('LOT-') ||
    code.startsWith('ITEM-') ||
    code.startsWith('GENERIC') ||
    /^(?:LINE|LOCATION|LN)(?:[-_0-9]|$)/.test(code)
  ) {
    return false
  }
  return (
    code.startsWith('L-') ||
    code.startsWith('L_') ||
    /^LOC(?:[-_0-9]|$)/.test(code) ||
    /^L[A-Z0-9_-]{3,}$/.test(code)
  )
}

/**
 * Resolves the L-Code for a line item: uses an explicit saved L-Code if present,
 * otherwise extracts the L-prefixed item_code from the Sales Order when applicable.
 */
export function resolveItemLCode(itemCode?: string | null, existingLCode?: string | null): string {
  const explicit = String(existingLCode || '').trim()
  if (explicit) return explicit
  const code = String(itemCode || '').trim()
  if (isLocalPurchaseProductCode(code)) {
    return code.toUpperCase()
  }
  return ''
}

export function isItemAvailableInStock(
  item: {
    id?: string
    heat_number?: string
    item_code?: string
    description?: string
    item_description?: string
    supplier_name?: string
    supplier_po_number?: string
    remarks?: string
    l_code?: string
    is_local?: boolean
    purchase_type?: string
    is_machined?: boolean
  },
  masterStock: MasterStockCheckLot[] = [],
  activeOrderAllocations: OrderAllocationCheck[] = []
): boolean {
  if (!item) return false

  // Already designated as a Local Purchase item or explicit L-prefixed product code -> keep in Local Purchase
  if (
    item.is_local === true ||
    item.purchase_type === 'local_purchase' ||
    Boolean((item.l_code || '').trim()) ||
    isLocalPurchaseProductCode(item.item_code) ||
    (item.supplier_po_number || '').trim().toUpperCase().startsWith('LP-') ||
    (item.supplier_name || '').trim().toUpperCase().includes('LOCAL') ||
    (item.remarks || '').toLowerCase().includes('local purchase')
  ) {
    return false
  }

  // Explicitly allocated to warehouse stock on the active order
  if (
    item.id &&
    activeOrderAllocations.some(
      a =>
        (a.sales_order_item_id === item.id || a.so_item_id === item.id) &&
        a.allocation_status !== 'Released' &&
        Number(a.allocated_qty || 0) > 0
    )
  ) {
    return true
  }

  const supp = (item.supplier_name || '').trim().toUpperCase()
  if (isExplicitStockItemCode(item.item_code) || supp === 'STOCK') {
    return true
  }

  const heat = (item.heat_number || '').trim()
  const hasHeat = Boolean(heat && heat !== '-' && heat.toUpperCase() !== 'N/A')
  const regularLots = masterStock.filter(l => l.purchase_type !== 'local_purchase')
  const hasStockInLot = (l: MasterStockCheckLot) =>
    (l.available_qty ?? 0) > 0 || (l.physical_qty ?? 0) > 0

  // 1. Check matching lot by Heat Number in Master Stock (including allocated lots where available_qty=0 & physical_qty>0)
  if (hasHeat) {
    const heatMatches = regularLots.filter(
      l => (l.heat_number || '').trim().toUpperCase() === heat.toUpperCase()
    )
    if (heatMatches.some(hasStockInLot)) {
      return true
    }
  }

  // 2. Check matching lot by exact Item Code or full compatible spec in Master Stock
  const itemCode = (item.item_code || '').trim().toUpperCase()
  const desc = (item.description || item.item_description || '').trim().toUpperCase()
  const isMachinedOrNonStock =
    Boolean(item.is_machined) ||
    isMeaningfulItem({ description: desc, remarks: item.remarks }) ||
    /\bNON[-\s]?STOCK\b/i.test(desc)

  const itemMatches = regularLots.filter(l => {
    const lotCode = (l.item_code || '').trim().toUpperCase()
    if (itemCode && lotCode && itemCode !== 'GENERIC-ITEM' && !itemCode.startsWith('ITEM-') && lotCode === itemCode) {
      return true
    }
    const lotDesc = (l.item_description || '').trim().toUpperCase().replace(/\s+/g, ' ')
    if (!desc || !lotDesc) return false
    if (lotDesc === desc.replace(/\s+/g, ' ')) return true
    return areItemSpecsCompatible(desc, `${lotCode} ${lotDesc}`)
  })

  if (!isMachinedOrNonStock && itemMatches.some(hasStockInLot)) {
    return true
  }

  // 3. Fallback for standard mill/stock heats on non-machined items (e.g. Benkan/Melesi/Delcorte/Metalfar/Ulma/Chero/Omsa)
  if (hasHeat && !isMachinedOrNonStock) {
    const isBenkanHeat = /^(68C|68[0-9]|67C|67[0-9]|65P|65N|65[0-9]|62C|62E|61G)/i.test(heat)
    const isMillSupplier =
      !supp ||
      supp.includes('BENKAN') ||
      supp.includes('DELCORTE') ||
      supp.includes('METALFAR') ||
      supp.includes('MELESI') ||
      supp.includes('ULMA') ||
      supp.includes('CHERO') ||
      supp.includes('OMSA') ||
      supp.includes('WMASS') ||
      supp.includes('BOTHWELL') ||
      supp.includes('KITZ')
    if (isBenkanHeat || isMillSupplier) {
      return true
    }
  }

  return false
}

export function buildLCodeOptions(
  localPurchases: { l_code?: string; supplier_name?: string; item_code?: string }[] = [],
  lots: { l_code?: string; purchase_type?: string }[] = [],
  suggestedCode?: string,
  soItemCode?: string
): { code: string; label: string }[] {
  const seen = new Set<string>()
  const options: { code: string; label: string }[] = []

  const cleanSOItemCode = String(soItemCode || '').trim()
  if (isLocalPurchaseProductCode(cleanSOItemCode)) {
    const upper = cleanSOItemCode.toUpperCase()
    seen.add(upper)
    options.push({ code: upper, label: `${upper} (SO Item Code)` })
  }

  for (const lp of localPurchases) {
    const code = (lp.l_code || '').trim()
    if (!code || seen.has(code.toUpperCase())) continue
    seen.add(code.toUpperCase())
    const detail = [lp.item_code, lp.supplier_name].filter(Boolean).join(' · ')
    options.push({ code, label: detail ? `${code} (${detail})` : code })
  }

  for (const lot of lots) {
    if (lot.purchase_type !== 'local_purchase') continue
    const code = (lot.l_code || '').trim()
    if (!code || seen.has(code.toUpperCase())) continue
    seen.add(code.toUpperCase())
    options.push({ code, label: code })
  }

  if (suggestedCode && suggestedCode.trim() && !seen.has(suggestedCode.trim().toUpperCase())) {
    const clean = suggestedCode.trim()
    seen.add(clean.toUpperCase())
    options.push({ code: clean, label: `${clean} (New L-Code)` })
  }

  return options
}

export interface CreatedPurchaseOrderGroup {
  key: string
  poNumber: string
  supplierName: string
  items: SourcingLineItem[]
  itemCount: number
  totalQty: number
  totalAmount: number
  currency: 'AED' | 'USD'
  poDate: string
  deliveryDate: string
  paymentTerms: string
  deliveryLocation: string
  notes: string
  mtcAttachedCount: number
}

/** Returns default PO prefix with zero-padded YYMM, e.g. LP-PO-2612-01. */
export function getDefaultPOPrefix(date: Date = new Date()): string {
  const yy = String(date.getFullYear()).slice(-2)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  return `LP-PO-${yy}${mm}-01`
}

/**
 * Generates the next unused PO number starting from baseOrPrefix,
 * guaranteeing uniqueness against usedPONumbers (case-insensitive).
 */
export function generateNextPONumber(
  baseOrPrefix: string,
  usedPONumbers: Iterable<string>
): string {
  const used = new Set<string>()
  for (const po of usedPONumbers) {
    const clean = String(po || '').trim().toUpperCase()
    if (clean) used.add(clean)
  }

  let candidate = (baseOrPrefix || '').trim() || getDefaultPOPrefix()
  if (!used.has(candidate.toUpperCase())) {
    return candidate
  }

  const match = candidate.match(/^(.*?)(\d+)$/)
  const prefix = match ? match[1] : `${candidate}-`
  let num = match ? Number(match[2]) + 1 : 2
  const width = match ? match[2].length : 2

  for (let i = 0; i < 10000; i++) {
    const nextCandidate = `${prefix}${String(num).padStart(width, '0')}`
    if (!used.has(nextCandidate.toUpperCase())) {
      return nextCandidate
    }
    num++
  }
  return `${prefix}${Date.now()}`
}

/**
 * Groups ordered supplier line items into distinct Purchase Orders keyed by (poNumber, supplierName).
 */
export function groupItemsIntoPOOrders(
  items: SourcingLineItem[],
  fallbackCurrency: 'AED' | 'USD' = 'AED'
): CreatedPurchaseOrderGroup[] {
  const orderedLines = (items || []).filter(it => {
    const supp = (it.supplier_name || '').trim()
    return (
      !it.is_rejected &&
      supp.length > 0 &&
      supp.toUpperCase() !== 'STOCK' &&
      (it.po_created || Boolean((it.supplier_po_number || '').trim()))
    )
  })

  const groupMap = new Map<string, CreatedPurchaseOrderGroup>()

  for (const it of orderedLines) {
    const supp = it.supplier_name.trim()
    const poNum = (it.supplier_po_number || '').trim() || 'PO-PENDING'
    const key = `${poNum.toUpperCase()}:::${supp.toUpperCase()}`
    const qty = extractQtyNumber(it.qty)
    const unitP = Number(it.supplier_unit_price ?? it.unit_price ?? 0)
    const lineTotal = Math.round(qty * unitP * 100) / 100

    let group = groupMap.get(key)
    if (!group) {
      group = {
        key,
        poNumber: poNum,
        supplierName: supp,
        items: [],
        itemCount: 0,
        totalQty: 0,
        totalAmount: 0,
        currency: it.po_currency || fallbackCurrency,
        poDate: it.po_date || '',
        deliveryDate: it.po_delivery_date || '',
        paymentTerms: it.po_payment_terms || '',
        deliveryLocation: it.po_delivery_location || '',
        notes: it.po_notes || '',
        mtcAttachedCount: 0,
      }
      groupMap.set(key, group)
    }

    group.items.push(it)
    group.itemCount += 1
    group.totalQty = Math.round((group.totalQty + qty) * 100) / 100
    group.totalAmount = Math.round((group.totalAmount + lineTotal) * 100) / 100
    if (!group.poDate && it.po_date) group.poDate = it.po_date
    if (!group.deliveryDate && it.po_delivery_date) group.deliveryDate = it.po_delivery_date
    if (!group.paymentTerms && it.po_payment_terms) group.paymentTerms = it.po_payment_terms
    if (!group.deliveryLocation && it.po_delivery_location) group.deliveryLocation = it.po_delivery_location
    if (!group.notes && it.po_notes) group.notes = it.po_notes
    if ((it.heat_number || '').trim() && (it.certificate_number || '').trim()) {
      group.mtcAttachedCount += 1
    }
  }

  return Array.from(groupMap.values())
}

export interface SourcingWorksheetData {
  id?: string
  client: string
  po_number: string
  msg_ref: string
  order_date?: string
  delivery_date?: string
  currency?: string
  port_of_loading?: string
  port_of_discharge?: string
  vessel_flight?: string
  payment_terms?: string
  invoice_number?: string
  bapco_transmittal?: string
  discount?: number
  items: SourcingLineItem[]
  filter_machined_only?: boolean
  use_supplier_po?: boolean
  saved_at?: string
  editor_username?: string
}

export const MANUFACTURING_KEYWORDS = [
  'machined',
  'machining',
  'machine',
  'fabricated',
  'fabrication',
  'fabricate',
  'fab',
  'made from',
  'modified',
  'modify',
  'mod',
  'locally',
  'offered',
  'offer',
]

export const MAKE_MAPPINGS: [RegExp, string][] = [
  [/JD[-_]?STOCK|\bDELCORTE\b|MEGA\/JD/i, 'DELCORTE FRANCE'],
  [/BENKAN\/TK|\bBENKAN\b/i, 'BENKAN THAILAND'],
  [/\bBOTHWELL\b/i, 'BOTHWELL TAIWAN'],
  [/\bCHERO\b|\bCHERO\s+PIPING\b|\bCHERO\s+FORGED\b|\bCHERO\s*F\b/i, 'CHERO ITALY'],
  [/\bBONNEY\s+FORGE\b/i, 'BONNEY FORGE USA'],
  [/\bPROMAT\b/i, 'PROMAT UK'],
  [/OMSA[-_]?STOCK|\bOMSA\b/i, 'OMSA GERMANY'],
  [/W[-_]?STOCK|WMA?ASS/i, 'WMASS GERMANY'],
  [/TK[-_]?STOCK|\bTK\b/i, 'TK KOREA'],
  [/ST&H(?:[-_]?STOCK)?|\bSTH\b/i, 'ST&H KOREA'],
  [/(?:^|\b|\d)MFF|METALFAR/i, 'Metalfar Italy'],
  [/\bULMA\b/i, 'ULMA SPAIN'],
  [/\bMELESI\b/i, 'MELESI ITALY'],
  [/\bMEGA\b/i, 'MEGA ITALY'],
  [/\bRACCORTUBI\b/i, 'RACCORTUBI ITALY'],
  [/\bKITZ\b/i, 'KITZ JAPAN'],
  [/\bVALVEWORKS\b/i, 'VALVEWORKS USA'],
  [/\bSEGYUNG\b/i, 'SEGYUNG KOREA'],
]

export function autoDetectMake(rawText: string): string {
  if (!rawText) return ''
  for (const [pattern, makeVal] of MAKE_MAPPINGS) {
    if (pattern.test(rawText)) return makeVal
  }
  return ''
}

export function autoDetectSupplier(make: string = '', desc: string = '', lotSupplier?: string): string {
  if (lotSupplier && lotSupplier.trim()) return lotSupplier.trim()
  const text = `${make} ${desc}`.toUpperCase()
  if (/\b(DELCORTE|JD[-_]?STOCK)\b/.test(text)) return 'DELCORTE SAS'
  if (/\b(BENKAN|TK\b)/.test(text)) return 'BENKAN CORP'
  if (/\b(MEGA)\b/.test(text)) return 'MEGA S.P.A.'
  if (/\b(BOTHWELL|BOTH-WELL)\b/.test(text)) return 'BOTH-WELL STEEL'
  if (/\b(ULMA)\b/.test(text)) return 'ULMA PIPING'
  if (/\b(CHERO)\b/.test(text)) return 'CHERO PIPING S.P.A.'
  if (/\b(BONNEY\s*FORGE)\b/.test(text)) return 'BONNEY FORGE USA'
  if (/\b(PROMAT)\b/.test(text)) return 'PROMAT BD LTD'
  if (/\b(OMSA)\b/.test(text)) return 'OMSA GERMANY'
  if (/\b(WMASS|WMAASS)\b/.test(text)) return 'WMASS GERMANY'
  if (/\b(ST&H|STH)\b/.test(text)) return 'ST&H KOREA'
  if (/\b(MELESI)\b/.test(text)) return 'OFFICINE AMBROGIO MELESI'
  if (/\b(METALFAR|MFF)\b/.test(text)) return 'METALFAR PRODOTTI INDUSTRIALI'
  if (/\b(RACCORTUBI)\b/.test(text)) return 'RACCORTUBI S.P.A.'
  if (/\b(KITZ)\b/.test(text)) return 'KITZ CORP'
  if (/\b(VALVEWORKS)\b/.test(text)) return 'VALVEWORKS USA'
  if (/\b(SEGYUNG)\b/.test(text)) return 'SEGYUNG HEAVY INDUSTRIES'
  if (/\b(LOCALLY|LOCAL|FABRICATED|MODIFIED)\b/.test(text)) return 'LOCAL UAE SUPPLIER'
  
  if (make && make.trim()) {
    const cleanMake = make.split(',')[0].replace(/\b(FRANCE|ITALY|GERMANY|SPAIN|KOREA|THAILAND|USA|UK|TAIWAN|JAPAN)\b/gi, '').trim()
    if (cleanMake) return cleanMake.toUpperCase()
  }

  if (/\b(FLANGE|WN|BLIND)\b/.test(text)) return 'ULMA PIPING'
  return 'BENKAN CORP'
}

export function autoDetectCountryOfOrigin(make: string = '', desc: string = '', remarks: string = ''): string {
  const text = `${make} ${desc} ${remarks}`.toUpperCase()
  if (/\b(FRANCE|DELCORTE)\b/.test(text)) return 'France'
  if (/\b(GERMANY|OMSA|WMASS|WMAASS)\b/.test(text)) return 'Germany'
  if (/\b(ITALY|ITALIAN|METALFAR|MFF|MELESI|MEGA|RACCORTUBI|AR\s*ITALY)\b/.test(text) || text.includes('ITAL')) return 'Italy'
  if (/\b(KOREA|TK|ST&H|STH|SEGYUNG)\b/.test(text)) return 'South Korea'
  if (/\b(THAILAND|BENKAN)\b/.test(text)) return 'Thailand'
  if (/\b(SPAIN|ULMA)\b/.test(text)) return 'Spain'
  if (/\b(TAIWAN)\b/.test(text)) return 'Taiwan'
  if (/\b(USA|UNITED STATES|VALVEWORKS)\b/.test(text)) return 'USA'
  if (/\b(UK|UNITED KINGDOM|ENGLAND|PROMAT)\b/.test(text)) return 'United Kingdom'
  if (/\b(JAPAN|KITZ)\b/.test(text)) return 'Japan'
  if (/\b(INDIA)\b/.test(text)) return 'India'
  if (/\b(CHINA)\b/.test(text)) return 'China'
  if (/\b(UAE|UNITED ARAB EMIRATES|DUBAI)\b/.test(text)) return 'UAE'
  return 'Italy'
}

export function normalizeHSCode(rawCode: string = ''): string | null {
  if (!rawCode) return null
  const str = String(rawCode).trim()
  if (!str) return null
  
  // 1. Detect and auto-correct known clerical/OCR typos:
  // e.g. "700.7", "7007", "70.07", "730.7" are common typos for steel pipe fittings heading 7307.
  // Note: Chapter 70 is Glassware (7007 = safety glass). In oilfield piping, 700.7 / 7007 is 100% a typo for 7307.
  if (/^700[.\-_]?7$/i.test(str) || /^70\.07$/i.test(str) || /^7007$/i.test(str) || /^730[.\-_]?7$/i.test(str)) {
    return '7307.99.00'
  }

  // 2. Extract standard 4 to 8 digit number sequence
  // Handles: 7307, 7307.21, 7307.21.00, 73072100, 7307.93.00, 7304.11, etc.
  const match = str.match(/\b([0-9]{4})(?:[.\-_]?([0-9]{2}))?(?:[.\-_]?([0-9]{2}))?\b/)
  if (match) {
    let p1 = match[1]
    if (p1 === '7007') p1 = '7307'
    const p2 = match[2] || '00'
    const p3 = match[3] || '00'
    return `${p1}.${p2}.${p3}`
  }

  // 3. Fallback digits cleanup
  let digits = str.replace(/[^0-9]/g, '')
  if (digits === '7007') digits = '7307'

  if (digits.length >= 8) {
    let head = digits.slice(0, 4)
    if (head === '7007') head = '7307'
    return `${head}.${digits.slice(4, 6)}.${digits.slice(6, 8)}`
  } else if (digits.length === 6) {
    let head = digits.slice(0, 4)
    if (head === '7007') head = '7307'
    return `${head}.${digits.slice(4, 6)}.00`
  } else if (digits.length >= 4) {
    let head = digits.slice(0, 4)
    if (head === '7007') head = '7307'
    return `${head}.${digits.slice(4).padEnd(2, '0')}.00`
  }
  return null
}

export function autoDetectHSCode(descText: string = '', itemCode: string = '', explicitHS: string = ''): string {
  // 1. If explicit HSN was passed:
  if (explicitHS && explicitHS.trim()) {
    const raw = explicitHS.trim()
    // If explicit is an obvious typo like 700.7 / 7007 or generic "7307" / "7307.00.00" / "7307.99.00",
    // don't blindly stop — allow heuristic evaluation of the description to give the accurate 8-digit tariff line!
    const isTypoOrGeneric = /^(?:700[.\-_]?7|70\.07|7007|730[.\-_]?7|7307|7307\.00(?:\.00)?|7307\.99(?:\.00)?)$/i.test(raw)

    if (!isTypoOrGeneric) {
      const norm = normalizeHSCode(explicitHS)
      if (norm && norm !== '7307.00.00' && norm !== '7307.99.00' && !norm.startsWith('7007')) {
        return norm
      }
    }
  }

  const combined = `${descText} ${itemCode}`.toUpperCase()

  // 2. Check for embedded HSN / HS Code in description or code
  const embeddedMatch = combined.match(/(?:HSN|HS\s*CODE|HS|TARIFF|COMMODITY)[\s:#\-]+([0-9]{3,4}(?:[.\-_]?[0-9]{1,4})?)/i)
  if (embeddedMatch) {
    const rawFound = embeddedMatch[1]
    const isTypoOrGeneric = /^(?:700[.\-_]?7|70\.07|7007|730[.\-_]?7|7307|7307\.00(?:\.00)?|7307\.99(?:\.00)?)$/i.test(rawFound)
    if (!isTypoOrGeneric) {
      const norm = normalizeHSCode(rawFound)
      if (norm && !norm.startsWith('7007')) return norm
    }
  }

  // 3. Material Grade Classification: Stainless/Duplex vs Carbon Steel
  const isStainless = /\b(316|316L|316TI|F316|F316L|WP316|WP316L|TP316|304|304L|304H|F304|WP304|SS|S\.S|STAINLESS|DUPLEX|F51|S31803|2205|SUPER\s*DUPLEX|F53|F55|S32750|S32760|INCONEL|625|825|HASTELLOY|C276|MONEL|400|ALLOY\s*20|TITANIUM|904L)\b/i.test(combined)

  // 4. Component Type Identification

  // A. FLANGES: WN, SORF, WSO, BLRF, RTJ, Spectacle Blind
  const isFlange =
    /\b(FLANGE|FLG|WNRF|WNFF|SORF|SOFF|WSO|BLRF|BLFF|BLIND|BLND|SWRF|SWFF|THRF|RTJ|SPECTACLE|SP\s*BLIND|PADDLE|ORIFICE\s*FLANGE|WELD\s*NECK|SLIP\s*ON|LAP\s*JOINT)\b/i.test(combined) ||
    /^(?:WN|WSO|SORF|BLRF|SWRF|BLIND)\d+/i.test(itemCode)

  if (isFlange) {
    return isStainless ? '7307.21.00' : '7307.91.00'
  }

  // B. BUTT-WELD FITTINGS: Elbows, Tees, Reducers, Caps, Crosses
  const isButtWeld =
    /\b(ELBOW|ELB|EL90|EL45|90\s*DEG|45\s*DEG|180\s*DEG|LR\s*ELBOW|SR\s*ELBOW|EQUAL\s*TEE|RED\s*TEE|REDUCING\s*TEE|EQ\s*TEE|TEE|REDUCER|CONC\s*RED|ECC\s*RED|CONCENTRIC|ECCENTRIC|END\s*CAP|CAP\b|CROSS\b|BEND\b|BUTT\s*WELD|BW\s*FITTING)\b/i.test(combined) ||
    /^(?:EL|TEE|RED|CAP)\d+/i.test(itemCode)

  if (isButtWeld) {
    return isStainless ? '7307.23.00' : '7307.93.00'
  }

  // C. FORGED / THREADED / SOCKET-WELD FITTINGS & BRANCH OUTLETS (Olets, Nipples, Couplings, Bushings)
  const isForgedOrThreaded =
    /\b(SWAGE|NIPPLE|HEX\s*NIPPLE|CONC\s*SWAGE|ECC\s*SWAGE|COUPLING|HALF\s*COUPLING|FULL\s*COUPLING|UNION|WELDOLET|SOCKOLET|THREADOLET|NIPPOLET|LATROLET|ELBOLET|FLANGEOLET|BUSHING|HEX\s*BUSHING|PLUG|HEX\s*PLUG|ROUND\s*PLUG|BULL\s*PLUG|OLET|FORGED\s*FITTING|3000#|6000#|9000#|SOCKET\s*WELD|THREADED|NPT)\b/i.test(combined) ||
    /^(?:SW|CPL|UN|WOL|SOL|TOL|PLUG)\d+/i.test(itemCode)

  if (isForgedOrThreaded) {
    return isStainless ? '7307.29.00' : '7307.92.00'
  }

  // D. SEAMLESS PIPES & TUBING
  const isPipe = /\b(PIPE|LINE\s*PIPE|SMLS\s*PIPE|SMLS|SEAMLESS|CASING|TUBING|TUBE|API\s*5L|A106|A333|A312)\b/i.test(combined)
  if (isPipe) {
    return isStainless ? '7304.11.00' : '7304.19.00'
  }

  // E. FASTENERS (Stud Bolts, Nuts)
  const isFastener = /\b(STUD\s*BOLT|STUD|HEX\s*BOLT|BOLT|HEX\s*NUT|NUT|WASHER|FASTENER|B7\b|B7M\b|B8\b|B8M\b|2H\b|7M\b|A193|A194)\b/i.test(combined)
  if (isFastener) {
    return '7318.15.00'
  }

  // F. GASKETS
  const isGasket = /\b(GASKET|SWG|SPIRAL\s*WOUND|RTJ\s*GASKET|RING\s*JOINT|OCTAGONAL|OVAL|CNAF|GRAPHITE\s*GASKET|PTFE\s*GASKET)\b/i.test(combined)
  if (isGasket) {
    return '8484.10.00'
  }

  // G. VALVES
  const isValve = /\b(VALVE|BALL\s*VALVE|GATE\s*VALVE|GLOBE\s*VALVE|CHECK\s*VALVE|BUTTERFLY\s*VALVE|NEEDLE\s*VALVE|DBB|PLUG\s*VALVE)\b/i.test(combined)
  if (isValve) {
    return '8481.80.00'
  }

  // Fallback fitting HSN code
  return isStainless ? '7307.29.00' : '7307.99.00'
}

export function estimateUnitWeight(desc: string = '', _uom: string = 'EA'): number {
  const d = desc.toUpperCase()
  let wt = 0.5
  if (d.includes('DN 50') || d.includes('2"') || d.includes('2 INCH')) {
    wt = d.includes('#3000') ? 0.75 : 1.1
  } else if (d.includes('DN 25') || d.includes('1"') || d.includes('1 INCH')) {
    wt = d.includes('#3000') ? 0.35 : 0.5
  } else if (d.includes('DN 20') || d.includes('3/4"')) {
    wt = d.includes('#3000') ? 0.2 : 0.25
  } else if (d.includes('DN 15') || d.includes('1/2"')) {
    wt = d.includes('#3000') ? 0.1 : 0.15
  } else if (d.includes('DN 10') || d.includes('3/8"')) {
    wt = d.includes('#3000') ? 0.05 : 0.08
  } else if (d.includes('FLANGE')) {
    wt = 4.5
  } else if (d.includes('VALVE')) {
    wt = 3.5
  } else if (d.includes('TEE')) {
    wt = 0.8
  } else if (d.includes('ELBOW')) {
    wt = 0.6
  } else if (d.includes('NIPPLE') || d.includes('PLUG')) {
    wt = 0.15
  }
  return wt
}

export function isMeaningfulItem(item: { remarks?: string; description?: string }): boolean {
  const text = `${item.remarks || ''} ${item.description || ''}`.toLowerCase()
  return MANUFACTURING_KEYWORDS.some(kw => new RegExp(`\\b${kw}`, 'i').test(text))
}

export function numToWords(num: number): string {
  const rounded = Math.round(num)
  if (rounded === 0) return 'ZERO'

  const ones = [
    '', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
    'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN',
    'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'
  ]
  const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY']

  function convertBelowThousand(n: number): string {
    const res: string[] = []
    if (n >= 100) {
      res.push(ones[Math.floor(n / 100)] + ' HUNDRED')
      n %= 100
    }
    if (n >= 20) {
      res.push(tens[Math.floor(n / 10)])
      n %= 10
    }
    if (n > 0) {
      res.push(ones[n])
    }
    return res.join(' ')
  }

  const scales: [number, string][] = [
    [1000000000, 'BILLION'],
    [1000000, 'MILLION'],
    [1000, 'THOUSAND']
  ]
  const words: string[] = []
  let remainder = rounded

  for (const [scaleVal, scaleName] of scales) {
    if (remainder >= scaleVal) {
      const chunk = Math.floor(remainder / scaleVal)
      words.push(convertBelowThousand(chunk) + ' ' + scaleName)
      remainder %= scaleVal
    }
  }

  if (remainder > 0) {
    words.push(convertBelowThousand(remainder))
  }

  return words.join(' ').trim()
}

export function formatFullHsCode(hs?: string): string {
  if (!hs) return '730799000000'
  const clean = String(hs).replace(/[^0-9]/g, '')
  if (clean.length === 8) {
    return clean + '0000'
  } else if (clean.length === 6) {
    return clean + '000000'
  }
  return clean || '730799000000'
}

async function fetchLogoBuffer(): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch('/logo.png')
    if (res.ok) return await res.arrayBuffer()
  } catch {}
  try {
    const res2 = await fetch('/assets/logo.png')
    if (res2.ok) return await res2.arrayBuffer()
  } catch {}
  return null
}

async function downloadWorkbook(workbook: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function applyRegionBorders(
  ws: ExcelJS.Worksheet,
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
  border: Partial<ExcelJS.Borders>
) {
  for (let r = startRow; r <= endRow; r++) {
    const row = ws.getRow(r)
    for (let c = startCol; c <= endCol; c++) {
      row.getCell(c).border = border
    }
  }
}

// 1 & 2. High-Fidelity Summary Sheet Generator (Client: 9 cols, Stores: 11 cols)
export async function generateSummaryExcelWorkbook(
  data: SourcingWorksheetData,
  isInternal: boolean = false,
  filterMachinedOnly: boolean = false
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('SUMMARY SHEET', {
    views: [{ showGridLines: true }]
  })

  const thinSide: ExcelJS.Border = { style: 'thin', color: { argb: 'FF000000' } }
  const thinBorder: Partial<ExcelJS.Borders> = {
    left: thinSide,
    right: thinSide,
    top: thinSide,
    bottom: thinSide,
  }

  const headerFont = { name: 'Calibri', size: 16, bold: true }
  const metaLabelFont = { name: 'Calibri', size: 11, bold: true }
  const tableHeaderFont = { name: 'Calibri', size: 10, bold: true }
  const dataFont = { name: 'Calibri', size: 10 }

  let headers: string[]
  let maxColLetter: string
  let totalCols: number

  if (isInternal) {
    headers = [
      'SL NO', 'CLIENT PO ITEM NO', 'Description', 'PO Qty', 'UOM',
      'Heat Number', 'Certificate Number', 'MAKE', 'Remarks',
      'SUPPLIER NAME', 'SUPPLIER PO #'
    ]
    maxColLetter = 'K'
    totalCols = 11
  } else {
    headers = [
      'SL NO', 'CLIENT PO ITEM NO', 'Description', 'PO Qty', 'UOM',
      'Heat Number', 'Certificate Number', 'MAKE', 'Remarks'
    ]
    maxColLetter = 'I'
    totalCols = 9
  }

  // Filter items
  const rawItems = data.items || []
  let items = rawItems
  if (filterMachinedOnly) {
    const filtered = rawItems.filter(isMeaningfulItem)
    items = filtered.length > 0 ? filtered : rawItems
  }

  // 1. Title Row: SUMMARY SHEET (height 30)
  ws.mergeCells(`A1:${maxColLetter}1`)
  const titleCell = ws.getCell('A1')
  titleCell.value = isInternal ? 'MSG OILFIELD - STORES SUMMARY SHEET' : 'MSG OILFIELD - SUMMARY SHEET'
  titleCell.font = headerFont
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 30

  for (let c = 1; c <= totalCols; c++) {
    ws.getRow(1).getCell(c).border = thinBorder
  }

  // 2. Metadata Block (Rows 2, 3, 4, height 22 each)
  ws.mergeCells('A2:E2')
  const cellA2 = ws.getCell('A2')
  cellA2.value = `Client : ${data.client || ''}`
  cellA2.font = metaLabelFont
  cellA2.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(2).height = 22

  ws.mergeCells('A3:E3')
  const cellA3 = ws.getCell('A3')
  cellA3.value = `PO Number: ${data.po_number || ''}`
  cellA3.font = metaLabelFont
  cellA3.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(3).height = 22

  ws.mergeCells('A4:E4')
  const cellA4 = ws.getCell('A4')
  cellA4.value = `MSG Ref: ${data.msg_ref || ''}`
  cellA4.font = metaLabelFont
  cellA4.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(4).height = 22

  // Spacer and Logo merged blocks
  if (isInternal) {
    ws.mergeCells('F2:I4')
    ws.mergeCells('J2:K4')
  } else {
    ws.mergeCells('F2:H4')
    ws.mergeCells('I2:I4')
  }

  for (let r = 2; r <= 4; r++) {
    for (let c = 1; c <= totalCols; c++) {
      ws.getRow(r).getCell(c).border = thinBorder
    }
  }

  // Logo Embed
  const logoBuf = await fetchLogoBuffer()
  if (logoBuf) {
    try {
      const imgId = wb.addImage({
        buffer: logoBuf,
        extension: 'png',
      })
      ws.addImage(imgId, {
        tl: { col: isInternal ? 9.05 : 8.05, row: 1.05 },
        ext: { width: 135, height: 55 }
      })
    } catch {}
  }

  // 3. Table Headers (Row 5, height 24)
  ws.getRow(5).height = 24
  const headerFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF2F2F2' },
  }

  headers.forEach((hText, idx) => {
    const colIdx = idx + 1
    const cell = ws.getRow(5).getCell(colIdx)
    cell.value = hText
    cell.font = tableHeaderFont
    cell.fill = headerFill
    cell.border = thinBorder

    const isCenter = [
      'SL NO', 'CLIENT PO ITEM NO', 'PO Qty', 'UOM',
      'Heat Number', 'Certificate Number', 'MAKE',
      'SUPPLIER NAME', 'SUPPLIER PO #'
    ].includes(hText)

    cell.alignment = {
      horizontal: isCenter ? 'center' : 'left',
      vertical: 'middle',
      wrapText: true,
    }
  })

  // 4. Data Rows (Row 6 onwards, height 26 each)
  const startRow = 6
  items.forEach((item, idx) => {
    const rowIdx = startRow + idx
    const row = ws.getRow(rowIdx)
    row.height = 26

    const slVal = item.sl_no || idx + 1
    const cpoVal = String(item.client_po_item_no || item.sl_no || (idx + 1)).trim()
    const descVal = item.description || ''

    const rawQty = (item as any).qty
    let valQty: number | string = rawQty
    if (typeof rawQty === 'string' && /of/i.test(rawQty)) {
      valQty = rawQty.toUpperCase()
    } else {
      const n = Number(rawQty)
      if (!isNaN(n)) valQty = n
    }

    const cSl = row.getCell(1)
    cSl.value = slVal
    cSl.alignment = { horizontal: 'center', vertical: 'middle' }

    const cCpo = row.getCell(2)
    cCpo.value = cpoVal
    cCpo.alignment = { horizontal: 'center', vertical: 'middle' }

    const cDesc = row.getCell(3)
    cDesc.value = descVal
    cDesc.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }

    const cQty = row.getCell(4)
    cQty.value = valQty
    cQty.alignment = { horizontal: 'center', vertical: 'middle' }
    if (typeof valQty === 'number') {
      cQty.numFmt = '#,##0.00'
    }

    const cUom = row.getCell(5)
    cUom.value = item.uom || ''
    cUom.alignment = { horizontal: 'center', vertical: 'middle' }

    const cHeat = row.getCell(6)
    cHeat.value = item.heat_number || ''
    cHeat.alignment = { horizontal: 'center', vertical: 'middle' }

    const cCert = row.getCell(7)
    cCert.value = item.certificate_number || ''
    cCert.alignment = { horizontal: 'center', vertical: 'middle' }

    const cMake = row.getCell(8)
    cMake.value = item.make || ''
    cMake.alignment = { horizontal: 'center', vertical: 'middle' }

    const cRem = row.getCell(9)
    cRem.value = item.remarks || ''
    cRem.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }

    if (isInternal) {
      const cSupp = row.getCell(10)
      cSupp.value = item.supplier_name || ''
      cSupp.alignment = { horizontal: 'center', vertical: 'middle' }

      const cSpo = row.getCell(11)
      cSpo.value = item.supplier_po_number || ''
      cSpo.alignment = { horizontal: 'center', vertical: 'middle' }
    }

    for (let c = 1; c <= totalCols; c++) {
      const cell = row.getCell(c)
      cell.font = dataFont
      cell.border = thinBorder
    }
  })

  const maxDataRow = Math.max(startRow + items.length - 1, startRow)
  ws.autoFilter = `A5:${maxColLetter}${maxDataRow}`

  // Column Dimensions
  const columnWidths: Record<string, number> = isInternal
    ? {
        A: 10,  // SL NO
        B: 22,  // CLIENT PO ITEM NO
        C: 90,  // Description
        D: 14,  // PO Qty
        E: 10,  // UOM
        F: 22,  // Heat Number
        G: 26,  // Certificate Number
        H: 22,  // MAKE
        I: 30,  // Remarks
        J: 28,  // SUPPLIER NAME
        K: 22   // SUPPLIER PO #
      }
    : {
        A: 10,  // SL NO
        B: 22,  // CLIENT PO ITEM NO
        C: 90,  // Description
        D: 14,  // PO Qty
        E: 10,  // UOM
        F: 22,  // Heat Number
        G: 26,  // Certificate Number
        H: 22,  // MAKE
        I: 30   // Remarks
      }

  for (const [colLtr, w] of Object.entries(columnWidths)) {
    const colNum = colLtr.charCodeAt(0) - 64
    if (colNum <= totalCols) {
      ws.getColumn(colNum).width = w
    }
  }

  return wb
}

export async function generateClientSummaryExcel(
  data: SourcingWorksheetData,
  filterMachinedOnly: boolean = false
): Promise<void> {
  const wb = await generateSummaryExcelWorkbook(data, false, filterMachinedOnly)
  const safeMsgRef = (data.msg_ref || 'SO').replace(/[\s\/\\:]/g, '_')
  const safePo = (data.po_number || '').replace(/[\s\/\\:]/g, '_')
  const filename = safePo
    ? `Client_Summary_${safeMsgRef}_${safePo}.xlsx`
    : `Client_Summary_${safeMsgRef}.xlsx`
  await downloadWorkbook(wb, filename)
}

export async function generateStoresSummaryExcel(
  data: SourcingWorksheetData,
  filterMachinedOnly: boolean = false
): Promise<void> {
  const wb = await generateSummaryExcelWorkbook(data, true, filterMachinedOnly)
  const safeMsgRef = (data.msg_ref || 'SO').replace(/[\s\/\\:]/g, '_')
  const safePo = (data.po_number || '').replace(/[\s\/\\:]/g, '_')
  const filename = safePo
    ? `Internal_Stores_Summary_${safeMsgRef}_${safePo}.xlsx`
    : `Internal_Stores_Summary_${safeMsgRef}.xlsx`
  await downloadWorkbook(wb, filename)
}

// 3. High-Fidelity CIPL Excel Generator (Two Worksheets: "INVOICE" & "PACKING LIST")
export async function generateCIPLLogisticWorkbook(data: SourcingWorksheetData): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()

  const fontFam = 'Arial'
  const fCompany = { name: fontFam, size: 9.5, bold: true }
  const fCompanySub = { name: fontFam, size: 8.5, bold: false }
  const fCompanyTrn = { name: fontFam, size: 8.5, bold: true }
  const fTitle = { name: fontFam, size: 11, bold: true, underline: true as const }
  const fMetaBold = { name: fontFam, size: 8.5, bold: true }
  const fMetaReg = { name: fontFam, size: 8.5, bold: false }
  const fTh = { name: fontFam, size: 8.5, bold: true }
  const fData = { name: fontFam, size: 8.5, bold: false }
  const fDataBold = { name: fontFam, size: 8.5, bold: true }

  const thinSide: ExcelJS.Border = { style: 'thin', color: { argb: 'FF000000' } }
  const thinBorder: Partial<ExcelJS.Borders> = {
    left: thinSide,
    right: thinSide,
    top: thinSide,
    bottom: thinSide,
  }

  const logoBuf = await fetchLogoBuffer()

  const clientName = (data.client || 'Valoris Energy Services Company').trim() || 'Valoris Energy Services Company'
  const poNumber = String(data.po_number || '10025 // 10044').trim() || '10025 // 10044'
  const msgRef = String(data.msg_ref || 'MSG-0826-2117 / MSG-0926-2135').trim() || 'MSG-0826-2117 / MSG-0926-2135'

  let currency = (data.currency || 'AED').trim().toUpperCase()
  if (currency === '$' || currency === 'DOLLAR' || currency === 'US DOLLAR' || currency === 'US$') {
    currency = 'USD'
  } else if (currency === 'DIRHAM' || currency === 'DHS') {
    currency = 'AED'
  }

  let invNo = data.invoice_number
  if (!invNo) {
    if (msgRef.includes('/')) {
      const parts = msgRef.split('/').map(p => p.trim())
      invNo = parts.map(p => p.endsWith('-CI') ? p : `${p}-CI`).join(' / ')
    } else {
      invNo = msgRef.endsWith('-CI') ? msgRef : `${msgRef}-CI`
    }
  }

  const d = new Date()
  const todayStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`

  // Process items
  const rawItems = data.items || []
  const processedItems: Array<{
    sl_no: number
    client_po_item_no: string
    description: string
    qty: number
    display_qty?: string
    uom: string
    hs_code: string
    origin: string
    rate: number
    amount: number
    package_type: string
    package_no: string
    dims: string
    unit_weight: number
    total_weight: number
    po_number: string
    supplier_po?: string
  }> = []

  const distinctOrigins = new Set<string>()
  const distinctHs = new Set<string>()

  rawItems.forEach((it, idx) => {
    const sl = it.sl_no || (idx + 1)
    const clientPoIt = it.client_po_item_no || String(sl)
    const desc = it.description || ''
    const make = it.make || ''
    const remarks = it.remarks || ''

    const coo = (it.country_of_origin || autoDetectCountryOfOrigin(make, desc, remarks)).toUpperCase()
    const hs = formatFullHsCode(it.hs_code || autoDetectHSCode(desc))

    distinctOrigins.add(coo)
    distinctHs.add(hs)

    let qtyVal = 1
    const rawQty = String(it.qty || '1').trim()
    const mOf = rawQty.match(/([\d.]+)\s*(?:OF|of)/i)
    if (mOf) {
      qtyVal = parseFloat(mOf[1]) || 1
    } else {
      qtyVal = parseFloat(rawQty.replace(/,/g, '')) || 1
    }

    let uom = (it.uom || 'EA').toUpperCase()
    if (['PCS', 'PC', 'NOS'].includes(uom)) {
      uom = 'EA'
    }

    const rateVal = it.unit_price || 25.0
    const amtVal = it.total_price || (qtyVal * rateVal)

    let rawPkg = (it.package_type || it.package_no || 'Pallet').toUpperCase()
    let pkgType = 'PALLET'
    if (rawPkg.includes('BOX') || rawPkg.includes('CARTON')) pkgType = 'CARTON BOX'
    else if (rawPkg.includes('CRATE')) pkgType = 'WOODEN CRATE'
    else if (rawPkg.includes('WOODEN BOX') || rawPkg.includes('W.BOX')) pkgType = 'WOODEN BOX'
    else pkgType = 'PALLET'

    const pkgNo = String(it.package_no || '1').replace(/\D/g, '') || '1'
    const unitWt = it.unit_weight_kg || estimateUnitWeight(desc, uom)
    const totWt = it.total_net_weight_kg || Math.round(qtyVal * unitWt * 100) / 100
    const dims = pkgNo === '1' ? '120 X 80 X 100 CM' : '100 X 80 X 80 CM'

    const suppPoVal = (it.supplier_po_number || (it as any).supplier_po || '').trim()
    let itemPo = poNumber
    if (data.use_supplier_po && suppPoVal) {
      itemPo = suppPoVal
    } else if (poNumber.includes('//')) {
      const parts = poNumber.split('//').map(p => p.trim())
      itemPo = pkgNo === '1' ? parts[0] : parts[parts.length - 1]
    }

    processedItems.push({
      sl_no: sl,
      client_po_item_no: clientPoIt,
      description: desc,
      qty: qtyVal,
      display_qty: rawQty,
      uom,
      hs_code: hs,
      origin: coo,
      rate: rateVal,
      amount: amtVal,
      package_type: pkgType,
      package_no: pkgNo,
      dims,
      unit_weight: unitWt,
      total_weight: totWt,
      po_number: itemPo,
      supplier_po: suppPoVal
    })
  })

  const originSummaryStr = Array.from(distinctOrigins).sort().join(', ') || 'FRANCE, ITALY, TAIWAN'
  const hsSummaryStr = distinctHs.size > 0
    ? `CS Fittings: ${Array.from(distinctHs).sort().join('; ')};`
    : 'CS Fittings: 730799000000;'

  // Helper to render Common Header for both worksheets
  function renderCommonHeader(ws: ExcelJS.Worksheet, titleText: string): number {
    ws.views = [{ showGridLines: true }]

    ws.getColumn(1).width = 8.5   // SR NO
    ws.getColumn(2).width = 46.0  // DESCRIPTION
    ws.getColumn(3).width = 8.0   // QTY
    ws.getColumn(4).width = 8.0   // UOM
    ws.getColumn(5).width = 16.0  // H.S. CODE
    ws.getColumn(6).width = 14.0  // ORIGIN
    ws.getColumn(7).width = 16.0  // UNIT PRICE / UNIT WEIGHT
    ws.getColumn(8).width = 18.0  // TOTAL VALUE / TOTAL WEIGHT

    // Company info
    const c1 = ws.getCell('A1'); c1.value = 'MSG OILFIELD EQUIPMENT TRADING LLC'; c1.font = fCompany
    const c2 = ws.getCell('A2'); c2.value = 'DUBAI INDUSTRIAL CITY (DIC), PHASE 1'; c2.font = fCompanySub
    const c3 = ws.getCell('A3'); c3.value = 'SAI SHUAIB 2, WAREHOUSE NO: J-04,'; c3.font = fCompanySub
    const c4 = ws.getCell('A4'); c4.value = 'DUBAI, UNITED ARAB EMIRATES'; c4.font = fCompanySub
    const c5 = ws.getCell('A5'); c5.value = 'TRN NO:100518964000003'; c5.font = fCompanyTrn

    // Logo Embed at E1
    if (logoBuf) {
      try {
        const imgId = wb.addImage({
          buffer: logoBuf,
          extension: 'png',
        })
        ws.addImage(imgId, {
          tl: { col: 4.1, row: 0.1 },
          ext: { width: 135, height: 45 }
        })
      } catch {}
    }

    // Row 6: Title
    ws.mergeCells('A6:H6')
    const c6 = ws.getCell('A6')
    c6.value = titleText
    c6.font = fTitle
    c6.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(6).height = 22

    // Left Box (A7:D18)
    const leftBoxData = [
      { text: 'CONSIGNEE :-', font: fMetaBold },
      { text: clientName, font: fMetaReg },
      { text: 'Al-Alyha, Abqaiq,', font: fMetaReg },
      { text: 'Eastern Province Area -33267,', font: fMetaReg },
      { text: 'Kingdom of Saudi Arabia', font: fMetaReg },
      { text: 'Tel: +966 38084168', font: fMetaReg },
      { text: '', font: fMetaReg },
      { text: `ORDER NUMBER : ${poNumber}`, font: fMetaBold },
      { text: 'MODE OF SHIPMENT : BY LAND', font: fMetaBold },
      { text: 'FREIGHT TERMS : EX-WORKS', font: fMetaBold },
      { text: 'PLACE OF LOADING : DUBAI, U.A.E', font: fMetaBold },
      { text: 'PLACE OF DISCHARGE : SAUDI ARABIA', font: fMetaBold },
    ]

    // Right Box (E7:H18)
    const rightBoxData = [
      { text: `DATE : ${todayStr}`, font: fMetaBold },
      { text: `Inv.No :              ${invNo}`, font: fMetaBold },
      { text: '', font: fMetaReg },
      { text: `S O.REF: ${msgRef}`, font: fMetaBold },
      { text: 'SOLD TO / INVOICED TO', font: fMetaBold },
      { text: clientName, font: fMetaReg },
      { text: 'Al-Alyha, Abqaiq, Eastern Province Area -33267,', font: fMetaReg },
      { text: 'Kingdom of Saudi Arabia', font: fMetaReg },
      { text: 'TRN : 313093495600003', font: fMetaBold },
      { text: 'HS CODE:', font: fMetaBold },
      { text: hsSummaryStr, font: fMetaReg },
      { text: `COUNTRY OF ORIGIN : ${originSummaryStr}`, font: fMetaBold },
    ]

    for (let i = 0; i < 12; i++) {
      const r = 7 + i
      ws.getRow(r).height = 14.5

      // Left
      ws.mergeCells(`A${r}:D${r}`)
      const cL = ws.getCell(`A${r}`)
      cL.value = leftBoxData[i].text
      cL.font = leftBoxData[i].font
      cL.alignment = { horizontal: 'left', vertical: 'middle' }

      // Right
      ws.mergeCells(`E${r}:H${r}`)
      const cR = ws.getCell(`E${r}`)
      cR.value = rightBoxData[i].text
      cR.font = rightBoxData[i].font
      cR.alignment = { horizontal: 'left', vertical: 'middle' }

      // Outer box borders
      for (let c = 1; c <= 8; c++) {
        const topS = r === 7 ? thinSide : undefined
        const botS = r === 18 ? thinSide : undefined
        const leftS = (c === 1 || c === 5) ? thinSide : undefined
        const rightS = (c === 4 || c === 8) ? thinSide : undefined

        ws.getRow(r).getCell(c).border = {
          top: topS,
          bottom: botS,
          left: leftS,
          right: rightS,
        }
      }
    }

    return 19
  }

  // =========================================================================
  // 1. SHEET: INVOICE
  // =========================================================================
  const wsInv = wb.addWorksheet('INVOICE', { views: [{ showGridLines: true }] })
  const startRowInv = renderCommonHeader(wsInv, 'INVOICE')

  // Table Headers (Row 19)
  const invHeaders = [
    'SR NO', 'DESCRIPTION', 'QTY', 'UOM', 'H.S. CODE', 'ORIGIN',
    `UNIT PRICE/${currency}`, `TOTAL VALUE/${currency}`
  ]
  wsInv.getRow(startRowInv).height = 24
  invHeaders.forEach((h, idx) => {
    const cell = wsInv.getRow(startRowInv).getCell(idx + 1)
    cell.value = h
    cell.font = fTh
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = thinBorder
  })

  let currRowInv = startRowInv + 1

  // Group items by PO Number
  const poGroups: Record<string, typeof processedItems> = {}
  processedItems.forEach(it => {
    if (!poGroups[it.po_number]) poGroups[it.po_number] = []
    poGroups[it.po_number].push(it)
  })

  let grandTotalAmt = 0
  const invItemRows: number[] = []

  for (const [pNum, pItems] of Object.entries(poGroups)) {
    // PO Header Row
    wsInv.mergeCells(`A${currRowInv}:H${currRowInv}`)
    const cPo = wsInv.getCell(`A${currRowInv}`)
    cPo.value = data.use_supplier_po ? `SUPPLIER PO NO: ${pNum}` : `PO NO: ${pNum}`
    cPo.font = fDataBold
    cPo.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
    applyRegionBorders(wsInv, currRowInv, 1, currRowInv, 8, thinBorder)
    wsInv.getRow(currRowInv).height = 20
    currRowInv++

    pItems.forEach((it, pIdx) => {
      invItemRows.push(currRowInv)
      const r = wsInv.getRow(currRowInv)
      r.height = 20

      const hasOf = String(it.display_qty || '').toUpperCase().includes('OF')
      const c1 = r.getCell(1); c1.value = pIdx + 1; c1.alignment = { horizontal: 'center', vertical: 'middle' }
      const c2 = r.getCell(2); c2.value = it.description; c2.alignment = { horizontal: 'left', vertical: 'middle' }
      const c3 = r.getCell(3); c3.value = hasOf ? it.display_qty : it.qty; c3.alignment = { horizontal: 'center', vertical: 'middle' }
      const c4 = r.getCell(4); c4.value = it.uom; c4.alignment = { horizontal: 'center', vertical: 'middle' }
      const c5 = r.getCell(5); c5.value = it.hs_code; c5.alignment = { horizontal: 'center', vertical: 'middle' }
      const c6 = r.getCell(6); c6.value = it.origin; c6.alignment = { horizontal: 'center', vertical: 'middle' }

      const c7 = r.getCell(7)
      c7.value = it.rate
      c7.alignment = { horizontal: 'right', vertical: 'middle' }
      c7.numFmt = '0.00'

      const c8 = r.getCell(8)
      if (hasOf) {
        c8.value = it.amount
      } else {
        c8.value = { formula: `C${currRowInv}*G${currRowInv}` }
      }
      c8.alignment = { horizontal: 'right', vertical: 'middle' }
      c8.numFmt = '0.00'

      for (let c = 1; c <= 8; c++) {
        const cell = r.getCell(c)
        cell.font = fData
        cell.border = thinBorder
      }

      grandTotalAmt += it.amount
      currRowInv++
    })
  }

  // Total Row (deduct customer discount if applicable)
  const firstInvR = invItemRows[0] || (startRowInv + 2)
  const lastInvR = invItemRows[invItemRows.length - 1] || (startRowInv + 2)
  const discountAmt = Math.max(0, Number(data.discount || 0))
  const netTotalAmt = Math.max(0, Math.round((grandTotalAmt - discountAmt) * 100) / 100)

  let subTotRowNum: number | null = null
  let discRowNum: number | null = null
  if (discountAmt > 0) {
    subTotRowNum = currRowInv
    wsInv.mergeCells(`A${currRowInv}:B${currRowInv}`)
    const cSubLbl = wsInv.getCell(`A${currRowInv}`)
    cSubLbl.value = 'SUB TOTAL'
    cSubLbl.font = fDataBold
    cSubLbl.alignment = { horizontal: 'right', vertical: 'middle' }
    const cSubCur = wsInv.getCell(`G${currRowInv}`)
    cSubCur.value = currency
    cSubCur.font = fDataBold
    cSubCur.alignment = { horizontal: 'center', vertical: 'middle' }
    const cSubVal = wsInv.getCell(`H${currRowInv}`)
    cSubVal.value = { formula: `SUM(H${firstInvR}:H${lastInvR})` }
    cSubVal.font = fDataBold
    cSubVal.alignment = { horizontal: 'right', vertical: 'middle' }
    cSubVal.numFmt = '0.00'
    applyRegionBorders(wsInv, currRowInv, 1, currRowInv, 8, thinBorder)
    wsInv.getRow(currRowInv).height = 20
    currRowInv++

    discRowNum = currRowInv
    wsInv.mergeCells(`A${currRowInv}:B${currRowInv}`)
    const cDiscLbl = wsInv.getCell(`A${currRowInv}`)
    cDiscLbl.value = 'LESS: CUSTOMER DISCOUNT'
    cDiscLbl.font = fDataBold
    cDiscLbl.alignment = { horizontal: 'right', vertical: 'middle' }
    const cDiscCur = wsInv.getCell(`G${currRowInv}`)
    cDiscCur.value = currency
    cDiscCur.font = fDataBold
    cDiscCur.alignment = { horizontal: 'center', vertical: 'middle' }
    const cDiscVal = wsInv.getCell(`H${currRowInv}`)
    cDiscVal.value = -discountAmt
    cDiscVal.font = fDataBold
    cDiscVal.alignment = { horizontal: 'right', vertical: 'middle' }
    cDiscVal.numFmt = '0.00'
    applyRegionBorders(wsInv, currRowInv, 1, currRowInv, 8, thinBorder)
    wsInv.getRow(currRowInv).height = 20
    currRowInv++
  }

  wsInv.mergeCells(`A${currRowInv}:B${currRowInv}`)
  const cTotLabel = wsInv.getCell(`A${currRowInv}`)
  cTotLabel.value = `TOTAL VALUE IN ${currency}.`
  cTotLabel.font = fDataBold
  cTotLabel.alignment = { horizontal: 'center', vertical: 'middle' }

  const cTotQ = wsInv.getCell(`C${currRowInv}`)
  const anyHasOfInv = processedItems.some(it => String(it.display_qty || '').toUpperCase().includes('OF'))
  if (anyHasOfInv) {
    const totQtyPcs = processedItems.reduce((sum, it) => sum + (it.qty || 1), 0)
    cTotQ.value = totQtyPcs
  } else {
    cTotQ.value = { formula: `SUM(C${firstInvR}:C${lastInvR})` }
  }
  cTotQ.font = fDataBold
  cTotQ.alignment = { horizontal: 'center', vertical: 'middle' }

  const cTotUom = wsInv.getCell(`D${currRowInv}`)
  cTotUom.value = 'NOS'
  cTotUom.font = fDataBold
  cTotUom.alignment = { horizontal: 'center', vertical: 'middle' }

  const cCur = wsInv.getCell(`G${currRowInv}`)
  cCur.value = currency
  cCur.font = fDataBold
  cCur.alignment = { horizontal: 'center', vertical: 'middle' }

  const cTotVal = wsInv.getCell(`H${currRowInv}`)
  cTotVal.value = subTotRowNum && discRowNum
    ? { formula: `H${subTotRowNum}+H${discRowNum}` }
    : { formula: `SUM(H${firstInvR}:H${lastInvR})` }
  cTotVal.font = fDataBold
  cTotVal.alignment = { horizontal: 'right', vertical: 'middle' }
  cTotVal.numFmt = '0.00'

  applyRegionBorders(wsInv, currRowInv, 1, currRowInv, 8, thinBorder)
  wsInv.getRow(currRowInv).height = 22
  currRowInv++

  // In Words Row (leave 1 spacer row)
  currRowInv++
  wsInv.mergeCells(`A${currRowInv}:H${currRowInv}`)
  const cWords = wsInv.getCell(`A${currRowInv}`)
  cWords.value = `IN WORDS : ${currency}. ${numToWords(netTotalAmt)} ONLY`
  cWords.font = fDataBold
  cWords.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
  applyRegionBorders(wsInv, currRowInv, 1, currRowInv, 8, thinBorder)
  wsInv.getRow(currRowInv).height = 20
  currRowInv++

  // Shipping Marks & Packing Details Box
  const pkgSet = new Set(processedItems.map(it => `${it.package_type} ${it.package_no}`))
  const totPkgCount = Math.max(pkgSet.size, 1)
  const pkgTypeName = processedItems[0]?.package_type || 'CARTON BOX'
  const totNetWt = processedItems.reduce((sum, it) => sum + it.total_weight, 0)
  const totGrossWt = totNetWt

  const rBoxStart = currRowInv
  const leftBoxInv2 = [
    { text: `PACKING DETAILS: TOTAL OF ${totPkgCount} PACKAGE`, font: fMetaBold },
    { text: `(${totPkgCount} ${pkgTypeName})`, font: fMetaReg },
    { text: `NET WEIGHT : ${totNetWt.toFixed(2)} KGS`, font: fMetaBold },
    { text: `GROSS WEIGHT : ${totGrossWt.toFixed(2)} KGS`, font: fMetaBold },
    { text: '', font: fMetaReg }
  ]
  const rightBoxInv2 = [
    { text: 'SHIPPING MARKS :-', font: fMetaBold },
    { text: clientName, font: fMetaReg },
    { text: 'Al-Alyha, Abqaiq, Eastern Province Area -33267,', font: fMetaReg },
    { text: 'Kingdom of Saudi Arabia', font: fMetaReg },
    { text: `PO REF # ${poNumber}`, font: fMetaBold }
  ]

  for (let i = 0; i < 5; i++) {
    const r = rBoxStart + i
    wsInv.getRow(r).height = 14.5

    wsInv.mergeCells(`A${r}:D${r}`)
    const cL = wsInv.getCell(`A${r}`)
    cL.value = leftBoxInv2[i].text
    cL.font = leftBoxInv2[i].font
    cL.alignment = { horizontal: 'left', vertical: 'middle' }

    wsInv.mergeCells(`E${r}:H${r}`)
    const cR = wsInv.getCell(`E${r}`)
    cR.value = rightBoxInv2[i].text
    cR.font = rightBoxInv2[i].font
    cR.alignment = { horizontal: 'left', vertical: 'middle' }

    for (let c = 1; c <= 8; c++) {
      const topS = i === 0 ? thinSide : undefined
      const botS = i === 4 ? thinSide : undefined
      const leftS = (c === 1 || c === 5) ? thinSide : undefined
      const rightS = (c === 4 || c === 8) ? thinSide : undefined
      wsInv.getRow(r).getCell(c).border = { top: topS, bottom: botS, left: leftS, right: rightS }
    }
  }

  // =========================================================================
  // 2. SHEET: PACKING LIST
  // =========================================================================
  const wsPk = wb.addWorksheet('PACKING LIST', { views: [{ showGridLines: true }] })
  const startRowPk = renderCommonHeader(wsPk, 'PACKING LIST')

  const pkHeaders = [
    'SR NO', 'DESCRIPTION', 'QTY', 'UOM', 'H.S. CODE', 'ORIGIN',
    'UNIT WEIGHT /\nKGS', 'TOTAL WEIGHT /\nKGS'
  ]
  wsPk.getRow(startRowPk).height = 24
  pkHeaders.forEach((h, idx) => {
    const cell = wsPk.getRow(startRowPk).getCell(idx + 1)
    cell.value = h
    cell.font = fTh
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = thinBorder
  })

  let currRowPk = startRowPk + 1

  // Group items by Package
  const pkgGroups: Record<string, { label: string; dims: string; items: typeof processedItems }> = {}
  processedItems.forEach(it => {
    const pKey = `${it.package_type} - ${it.package_no}`
    if (!pkgGroups[pKey]) {
      pkgGroups[pKey] = {
        label: pKey,
        dims: it.dims,
        items: []
      }
    }
    pkgGroups[pKey].items.push(it)
  })

  const pkItemRows: number[] = []
  const pkgSubtotalRows: number[] = []

  for (const [, pInfo] of Object.entries(pkgGroups)) {
    // Package Header Row
    wsPk.mergeCells(`A${currRowPk}:F${currRowPk}`)
    const cPkTitle = wsPk.getCell(`A${currRowPk}`)
    cPkTitle.value = pInfo.label
    cPkTitle.font = fDataBold
    cPkTitle.alignment = { horizontal: 'center', vertical: 'middle' }

    wsPk.mergeCells(`G${currRowPk}:H${currRowPk}`)
    const cPkDims = wsPk.getCell(`G${currRowPk}`)
    cPkDims.value = pInfo.dims
    cPkDims.font = fDataBold
    cPkDims.alignment = { horizontal: 'center', vertical: 'middle' }

    applyRegionBorders(wsPk, currRowPk, 1, currRowPk, 8, thinBorder)
    wsPk.getRow(currRowPk).height = 20
    currRowPk++

    // Sub-group by PO
    const pkgPoGroups: Record<string, typeof processedItems> = {}
    pInfo.items.forEach(it => {
      if (!pkgPoGroups[it.po_number]) pkgPoGroups[it.po_number] = []
      pkgPoGroups[it.po_number].push(it)
    })

    const cartonItemRows: number[] = []

    for (const [pNum, poItems] of Object.entries(pkgPoGroups)) {
      wsPk.mergeCells(`A${currRowPk}:H${currRowPk}`)
      const cPo = wsPk.getCell(`A${currRowPk}`)
      cPo.value = data.use_supplier_po ? `SUPPLIER PO NO: ${pNum}` : `PO NO: ${pNum}`
      cPo.font = fDataBold
      cPo.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
      applyRegionBorders(wsPk, currRowPk, 1, currRowPk, 8, thinBorder)
      wsPk.getRow(currRowPk).height = 20
      currRowPk++

      poItems.forEach((it, pIdx) => {
        pkItemRows.push(currRowPk)
        cartonItemRows.push(currRowPk)
        const r = wsPk.getRow(currRowPk)
        r.height = 20

        const hasOf = String(it.display_qty || '').toUpperCase().includes('OF')
        const c1 = r.getCell(1); c1.value = pIdx + 1; c1.alignment = { horizontal: 'center', vertical: 'middle' }
        const c2 = r.getCell(2); c2.value = it.description; c2.alignment = { horizontal: 'left', vertical: 'middle' }
        const c3 = r.getCell(3); c3.value = hasOf ? it.display_qty : it.qty; c3.alignment = { horizontal: 'center', vertical: 'middle' }
        const c4 = r.getCell(4); c4.value = it.uom; c4.alignment = { horizontal: 'center', vertical: 'middle' }
        const c5 = r.getCell(5); c5.value = it.hs_code; c5.alignment = { horizontal: 'center', vertical: 'middle' }
        const c6 = r.getCell(6); c6.value = it.origin; c6.alignment = { horizontal: 'center', vertical: 'middle' }

        const c7 = r.getCell(7)
        c7.value = it.unit_weight
        c7.alignment = { horizontal: 'right', vertical: 'middle' }
        c7.numFmt = '0.00'

        const c8 = r.getCell(8)
        if (hasOf) {
          c8.value = it.total_weight
        } else {
          c8.value = { formula: `C${currRowPk}*G${currRowPk}` }
        }
        c8.alignment = { horizontal: 'right', vertical: 'middle' }
        c8.numFmt = '0.00'

        for (let c = 1; c <= 8; c++) {
          const cell = r.getCell(c)
          cell.font = fData
          cell.border = thinBorder
        }

        currRowPk++
      })
    }

    // Package Subtotal Row
    const rSub = currRowPk
    pkgSubtotalRows.push(rSub)
    const firstCartonR = cartonItemRows[0] || (currRowPk - 1)
    const lastCartonR = cartonItemRows[cartonItemRows.length - 1] || (currRowPk - 1)

    wsPk.mergeCells(`A${currRowPk}:E${currRowPk}`)
    applyRegionBorders(wsPk, currRowPk, 1, currRowPk, 5, thinBorder)

    const cLblNet = wsPk.getCell(`F${currRowPk}`)
    cLblNet.value = 'NET WEIGHT'
    cLblNet.font = fDataBold
    cLblNet.alignment = { horizontal: 'center', vertical: 'middle' }
    cLblNet.border = thinBorder

    const cValNet = wsPk.getCell(`G${currRowPk}`)
    cValNet.value = { formula: `SUM(H${firstCartonR}:H${lastCartonR})` }
    cValNet.font = fDataBold
    cValNet.alignment = { horizontal: 'right', vertical: 'middle' }
    cValNet.numFmt = '0.00'
    cValNet.border = thinBorder

    const cLblGross = wsPk.getCell(`H${currRowPk}`)
    cLblGross.value = { formula: `="GROSS WEIGHT: " & TEXT(G${rSub}, "0.00")` }
    cLblGross.font = fDataBold
    cLblGross.alignment = { horizontal: 'center', vertical: 'middle' }
    cLblGross.border = thinBorder

    wsPk.getRow(currRowPk).height = 20
    currRowPk++
  }

  // Grand Total Packing Rows
  const rGrandNet = currRowPk
  const firstPkR = pkItemRows[0] || (startRowPk + 2)
  const lastPkR = pkItemRows[pkItemRows.length - 1] || (startRowPk + 2)
  const subNetFormula = pkgSubtotalRows.length > 0
    ? '=' + pkgSubtotalRows.map(r => `G${r}`).join('+')
    : `=SUM(H${firstPkR}:H${lastPkR})`

  // Row 1: TOTAL NET WEIGHT IN KGS.
  wsPk.mergeCells(`A${currRowPk}:B${currRowPk}`)
  const cTotPkQ = wsPk.getCell(`C${currRowPk}`)
  const anyHasOfPk = processedItems.some(it => String(it.display_qty || '').toUpperCase().includes('OF'))
  if (anyHasOfPk) {
    const totQtyPcs = processedItems.reduce((sum, it) => sum + (it.qty || 1), 0)
    cTotPkQ.value = totQtyPcs
  } else {
    cTotPkQ.value = { formula: `SUM(C${firstPkR}:C${lastPkR})` }
  }
  cTotPkQ.font = fDataBold
  cTotPkQ.alignment = { horizontal: 'center', vertical: 'middle' }

  const cTotPkUom = wsPk.getCell(`D${currRowPk}`)
  cTotPkUom.value = 'NOS'
  cTotPkUom.font = fDataBold
  cTotPkUom.alignment = { horizontal: 'center', vertical: 'middle' }

  wsPk.mergeCells(`E${currRowPk}:G${currRowPk}`)
  const cNetTitle = wsPk.getCell(`E${currRowPk}`)
  cNetTitle.value = 'TOTAL NET WEIGHT IN KGS.'
  cNetTitle.font = fDataBold
  cNetTitle.alignment = { horizontal: 'center', vertical: 'middle' }

  const cNetTot = wsPk.getCell(`H${currRowPk}`)
  cNetTot.value = { formula: subNetFormula }
  cNetTot.font = fDataBold
  cNetTot.alignment = { horizontal: 'right', vertical: 'middle' }
  cNetTot.numFmt = '0.00'

  applyRegionBorders(wsPk, currRowPk, 1, currRowPk, 8, thinBorder)
  wsPk.getRow(currRowPk).height = 22
  currRowPk++

  // Row 2: TOTAL GROSS WEIGHT IN KGS.
  const rGrandGross = currRowPk
  wsPk.mergeCells(`E${currRowPk}:G${currRowPk}`)
  const cGrossTitle = wsPk.getCell(`E${currRowPk}`)
  cGrossTitle.value = 'TOTAL GROSS WEIGHT IN KGS.'
  cGrossTitle.font = fDataBold
  cGrossTitle.alignment = { horizontal: 'center', vertical: 'middle' }

  const cGrossTot = wsPk.getCell(`H${currRowPk}`)
  cGrossTot.value = { formula: `H${rGrandNet}` }
  cGrossTot.font = fDataBold
  cGrossTot.alignment = { horizontal: 'right', vertical: 'middle' }
  cGrossTot.numFmt = '0.00'

  applyRegionBorders(wsPk, currRowPk, 5, currRowPk, 8, thinBorder)
  wsPk.getRow(currRowPk).height = 22
  currRowPk += 2

  // Packing Details & Shipping Marks Box
  const rPkBox = currRowPk
  const rightBoxPk2 = [
    { text: 'SHIPPING MARKS :-', font: fMetaBold },
    { text: clientName, font: fMetaReg },
    { text: 'Al-Alyha, Abqaiq, Eastern Province Area -33267,', font: fMetaReg },
    { text: 'Kingdom of Saudi Arabia', font: fMetaReg },
    { text: `PO REF # ${poNumber}`, font: fMetaBold }
  ]

  for (let i = 0; i < 5; i++) {
    const r = rPkBox + i
    wsPk.getRow(r).height = 14.5

    wsPk.mergeCells(`A${r}:D${r}`)
    const cL = wsPk.getCell(`A${r}`)
    if (i === 0) {
      cL.value = `PACKING DETAILS: TOTAL OF ${totPkgCount} PACKAGE`
      cL.font = fMetaBold
    } else if (i === 1) {
      cL.value = `(${totPkgCount} ${pkgTypeName})`
      cL.font = fMetaReg
    } else if (i === 2) {
      cL.value = { formula: `="NET WEIGHT : " & TEXT(H${rGrandNet}, "0.00") & " KGS"` }
      cL.font = fMetaBold
    } else if (i === 3) {
      cL.value = { formula: `="GROSS WEIGHT : " & TEXT(H${rGrandGross}, "0.00") & " KGS"` }
      cL.font = fMetaBold
    } else {
      cL.value = ''
      cL.font = fMetaReg
    }
    cL.alignment = { horizontal: 'left', vertical: 'middle' }

    wsPk.mergeCells(`E${r}:H${r}`)
    const cR = wsPk.getCell(`E${r}`)
    cR.value = rightBoxPk2[i].text
    cR.font = rightBoxPk2[i].font
    cR.alignment = { horizontal: 'left', vertical: 'middle' }

    for (let c = 1; c <= 8; c++) {
      const topS = i === 0 ? thinSide : undefined
      const botS = i === 4 ? thinSide : undefined
      const leftS = (c === 1 || c === 5) ? thinSide : undefined
      const rightS = (c === 4 || c === 8) ? thinSide : undefined
      wsPk.getRow(r).getCell(c).border = { top: topS, bottom: botS, left: leftS, right: rightS }
    }
  }

  return wb
}

export async function generateCIPLLogisticExcel(data: SourcingWorksheetData): Promise<void> {
  const wb = await generateCIPLLogisticWorkbook(data)
  const safeMsgRef = (data.msg_ref || 'SO').replace(/[\s\/\\:]/g, '_')
  const safePo = (data.po_number || '').replace(/[\s\/\\:]/g, '_')
  const filename = safePo
    ? `CIPL_${safeMsgRef}_${safePo}.xlsx`
    : `CIPL_${safeMsgRef}.xlsx`
  await downloadWorkbook(wb, filename)
}

const toWinAnsiSafe = (val: unknown): string =>
  String(val ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export interface SupplierPOPdfOptions {
  supplierName: string
  supplierPONumber: string
  msgRef?: string
  customerPONumber?: string
  currency?: 'AED' | 'USD'
  poDate?: string
  deliveryDate?: string
  paymentTerms?: string
  deliveryLocation?: string
  notes?: string
}

/** Builds official Purchase Order PDF bytes for a single supplier PO. */
export async function buildSupplierPOPdfBytes(
  items: SourcingLineItem[],
  opts: SupplierPOPdfOptions
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier)

  const currency = opts.currency || 'AED'
  const suppName = toWinAnsiSafe(opts.supplierName || 'General Supplier')
  const suppPO = toWinAnsiSafe(opts.supplierPONumber || opts.msgRef || 'PO-SUPP-01')
  const poDate = toWinAnsiSafe(opts.poDate || new Date().toISOString().substring(0, 10))
  const deliveryDate = toWinAnsiSafe(opts.deliveryDate || '-')
  const paymentTerms = toWinAnsiSafe(opts.paymentTerms || 'As Agreed')
  const deliveryLoc = toWinAnsiSafe(opts.deliveryLocation || 'MSG Oilfield Stores, Dubai')
  const notes = toWinAnsiSafe(opts.notes || 'All mill test certificates (EN 10204 3.1) must accompany physical goods.')

  const rowsPerPage = 16
  const totalPages = Math.max(1, Math.ceil(items.length / rowsPerPage))
  let grandTotal = 0

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const page = pdfDoc.addPage([842, 595]) // Landscape A4
    const { width, height } = page.getSize()

    // Header Banner
    page.drawRectangle({
      x: 0,
      y: height - 80,
      width,
      height: 80,
      color: rgb(0.06, 0.15, 0.28),
    })

    page.drawText('MSG OILFIELD EQUIPMENT TRADING LLC', {
      x: 35,
      y: height - 36,
      size: 15,
      font: fontBold,
      color: rgb(1, 1, 1),
    })

    page.drawText('OFFICIAL SUPPLIER PURCHASE ORDER', {
      x: 35,
      y: height - 56,
      size: 10,
      font: fontBold,
      color: rgb(0.95, 0.6, 0.2),
    })

    page.drawText(`PO #: ${suppPO}`, {
      x: 560,
      y: height - 36,
      size: 13,
      font: fontBold,
      color: rgb(1, 1, 1),
    })

    page.drawText(`Page ${pageIdx + 1} of ${totalPages}`, {
      x: 560,
      y: height - 56,
      size: 9,
      font: fontRegular,
      color: rgb(0.85, 0.9, 0.95),
    })

    // Metadata grid
    page.drawText(`SUPPLIER: ${suppName.toUpperCase().slice(0, 52)}`, {
      x: 35,
      y: height - 102,
      size: 11,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.1),
    })

    page.drawText(`MSG Ref : ${toWinAnsiSafe(opts.msgRef || '-')}`, {
      x: 35,
      y: height - 118,
      size: 9,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    })

    page.drawText(`Customer PO Ref : ${toWinAnsiSafe(opts.customerPONumber || '-')}`, {
      x: 35,
      y: height - 133,
      size: 9,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    })

    page.drawText(`Deliver To : ${deliveryLoc.slice(0, 60)}`, {
      x: 35,
      y: height - 148,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    })

    page.drawText(`PO Issue Date : ${poDate}`, {
      x: 520,
      y: height - 102,
      size: 9,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    })

    page.drawText(`Delivery Date : ${deliveryDate}`, {
      x: 520,
      y: height - 118,
      size: 9,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    })

    page.drawText(`Payment Terms : ${paymentTerms.slice(0, 32)}`, {
      x: 520,
      y: height - 133,
      size: 9,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    })

    page.drawText('Required Quality : EN 10204 3.1 Certified', {
      x: 520,
      y: height - 148,
      size: 9,
      font: fontBold,
      color: rgb(0.1, 0.5, 0.2),
    })

    // Table Header
    const tableTop = height - 168
    page.drawRectangle({
      x: 35,
      y: tableTop - 20,
      width: width - 70,
      height: 20,
      color: rgb(0.1, 0.2, 0.4),
    })

    page.drawText('SL', { x: 42, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText('L-Code', { x: 68, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText('Item Description & Specification', { x: 122, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText('Qty', { x: 468, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText('UOM', { x: 508, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText(`Unit (${currency})`, { x: 548, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText(`Total (${currency})`, { x: 618, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })
    page.drawText('Heat / Remarks', { x: 695, y: tableTop - 14, size: 8, font: fontBold, color: rgb(1, 1, 1) })

    const slice = items.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage)
    slice.forEach((it, idx) => {
      const globalIdx = pageIdx * rowsPerPage + idx
      const rowY = tableTop - 40 - idx * 21
      const qtyNum = extractQtyNumber(it.qty)
      const unitP = Number(it.supplier_unit_price ?? it.unit_price ?? 0)
      const lineTot = Math.round(qtyNum * unitP * 100) / 100
      grandTotal = Math.round((grandTotal + lineTot) * 100) / 100

      page.drawRectangle({
        x: 35,
        y: rowY - 4,
        width: width - 70,
        height: 19,
        color: idx % 2 === 0 ? rgb(0.97, 0.98, 1) : rgb(1, 1, 1),
      })

      page.drawText(String(globalIdx + 1), { x: 42, y: rowY + 2, size: 8, font: fontRegular, color: rgb(0.2, 0.2, 0.2) })
      page.drawText(toWinAnsiSafe(it.l_code || '-').slice(0, 10), { x: 68, y: rowY + 2, size: 7.5, font: fontMono, color: rgb(0.15, 0.2, 0.5) })
      page.drawText(toWinAnsiSafe(it.description).slice(0, 56), { x: 122, y: rowY + 2, size: 7.5, font: fontMono, color: rgb(0.1, 0.1, 0.1) })
      page.drawText(String(qtyNum), { x: 468, y: rowY + 2, size: 8, font: fontBold, color: rgb(0.1, 0.1, 0.1) })
      page.drawText(toWinAnsiSafe(it.uom || 'PCS').slice(0, 6), { x: 508, y: rowY + 2, size: 8, font: fontRegular, color: rgb(0.3, 0.3, 0.3) })
      page.drawText(unitP.toFixed(2), { x: 548, y: rowY + 2, size: 8, font: fontMono, color: rgb(0.2, 0.2, 0.2) })
      page.drawText(lineTot.toFixed(2), { x: 618, y: rowY + 2, size: 8, font: fontBold, color: rgb(0.1, 0.1, 0.1) })
      const heatOrRem = it.heat_number ? `HT:${it.heat_number}` : (it.remarks || '-')
      page.drawText(toWinAnsiSafe(heatOrRem).slice(0, 18), { x: 695, y: rowY + 2, size: 7.5, font: fontRegular, color: rgb(0.3, 0.3, 0.3) })
    })

    if (pageIdx === totalPages - 1) {
      const totalBarY = Math.max(66, tableTop - 48 - slice.length * 21)
      page.drawRectangle({
        x: 510,
        y: totalBarY - 6,
        width: width - 545,
        height: 22,
        color: rgb(0.94, 0.96, 0.99),
      })
      page.drawText(`TOTAL PO VALUE: ${currency} ${grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, {
        x: 520,
        y: totalBarY,
        size: 9.5,
        font: fontBold,
        color: rgb(0.06, 0.15, 0.28),
      })
    }

    page.drawText(notes.slice(0, 115), {
      x: 35,
      y: 34,
      size: 8,
      font: fontRegular,
      color: rgb(0.4, 0.4, 0.4),
    })
  }

  return pdfDoc.save()
}

/** Downloads a single supplier Purchase Order as a PDF file. */
export async function downloadSingleSupplierPOPdf(
  items: SourcingLineItem[],
  opts: SupplierPOPdfOptions
): Promise<void> {
  const bytes = await buildSupplierPOPdfBytes(items, opts)
  const safePO = (opts.supplierPONumber || 'PO').replace(/[^A-Za-z0-9_-]/g, '_')
  const safeSupp = (opts.supplierName || 'Supplier').replace(/[^A-Za-z0-9_-]/g, '_')
  const blob = new Blob([bytes as any], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `PO_${safePO}_${safeSupp}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// 4. Supplier Purchase Orders (PO) Package (PDFs bundled into ZIP)
export async function generateSupplierPOZip(data: SourcingWorksheetData): Promise<void> {
  const zip = new JSZip()
  const poGroupsMap = new Map<string, { supplierName: string; poNumber: string; items: SourcingLineItem[] }>()

  data.items.forEach(item => {
    const supp = item.supplier_name?.trim() || item.make?.trim() || 'General Mill Supplier'
    const poNum = (item.supplier_po_number || '').trim() || data.msg_ref || 'PO-SUPP-01'
    const key = `${poNum.toUpperCase()}:::${supp.toUpperCase()}`
    if (!poGroupsMap.has(key)) {
      poGroupsMap.set(key, { supplierName: supp, poNumber: poNum, items: [] })
    }
    poGroupsMap.get(key)!.items.push(item)
  })

  for (const grp of poGroupsMap.values()) {
    const first = grp.items[0]
    const pdfBytes = await buildSupplierPOPdfBytes(grp.items, {
      supplierName: grp.supplierName,
      supplierPONumber: grp.poNumber,
      msgRef: data.msg_ref,
      customerPONumber: data.po_number,
      currency: first?.po_currency || (data.currency === 'USD' ? 'USD' : 'AED'),
      poDate: first?.po_date,
      deliveryDate: first?.po_delivery_date,
      paymentTerms: first?.po_payment_terms,
      deliveryLocation: first?.po_delivery_location,
      notes: first?.po_notes,
    })
    const safePO = grp.poNumber.replace(/[^A-Za-z0-9_-]/g, '_')
    const safeSupplierName = grp.supplierName.replace(/[^A-Za-z0-9]/g, '_')
    zip.file(`PO_${safePO}_${safeSupplierName}.pdf`, pdfBytes)
  }

  const zipContent = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(zipContent)
  const a = document.createElement('a')
  a.href = url
  a.download = `Supplier_PO_Package_${(data.msg_ref || 'PO').replace(/[\s\/\\:]/g, '_')}.zip`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// 5. Persistent Backend + Local Cache Draft Management
const SOURCING_DRAFTS_KEY = 'msg_oilfield_sourcing_drafts_v1'

export function getSourcingDrafts(): SourcingWorksheetData[] {
  try {
    const raw = localStorage.getItem(SOURCING_DRAFTS_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function setSourcingDraftsCache(drafts: SourcingWorksheetData[]): void {
  try {
    localStorage.setItem(SOURCING_DRAFTS_KEY, JSON.stringify((drafts || []).slice(0, 30)))
  } catch {}
}

export function saveSourcingDraft(data: SourcingWorksheetData): SourcingWorksheetData {
  const drafts = getSourcingDrafts()
  const record: SourcingWorksheetData = {
    ...data,
    id: data.id || `DRAFT-${Date.now()}`,
    saved_at: new Date().toISOString(),
  }
  const filtered = drafts.filter(d => d.id !== record.id)
  filtered.unshift(record)
  localStorage.setItem(SOURCING_DRAFTS_KEY, JSON.stringify(filtered.slice(0, 20)))

  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('msg_auth_token') : null
  if (token) {
    fetch('/api/sourcing/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(record),
    }).catch(() => {})
  }
  return record
}

export function deleteSourcingDraft(id: string): void {
  const drafts = getSourcingDrafts().filter(d => d.id !== id)
  localStorage.setItem(SOURCING_DRAFTS_KEY, JSON.stringify(drafts))
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('msg_auth_token') : null
  if (token) {
    fetch(`/api/sourcing/drafts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {})
  }
}

// 6. Autogenerated Sticker Summary Sheet (Excel matching user's exact template)
export async function generateStickerSummaryExcel(data: SourcingWorksheetData): Promise<void> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('SUMMARY SHEET', {
    views: [{ showGridLines: true }]
  })

  const thinSide: ExcelJS.Border = { style: 'thin', color: { argb: 'FF000000' } }
  const thinBorder: Partial<ExcelJS.Borders> = {
    left: thinSide,
    right: thinSide,
    top: thinSide,
    bottom: thinSide,
  }

  const titleFont = { name: 'Calibri', size: 14, bold: true }
  const metaFont = { name: 'Calibri', size: 11, bold: true }
  const hdrFont = { name: 'Calibri', size: 10, bold: true }
  const dataFont = { name: 'Calibri', size: 10 }

  const hdrFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF2F2F2' },
  }

  // 1. Row 1: Merged A1:H1 "SUMMARY SHEET"
  ws.mergeCells('A1:H1')
  const cellA1 = ws.getCell('A1')
  cellA1.value = 'SUMMARY SHEET'
  cellA1.font = titleFont
  cellA1.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 28

  // 2. Metadata Rows 2, 3, 4
  ws.mergeCells('A2:E2')
  const cellA2 = ws.getCell('A2')
  cellA2.value = `Client :${data.client || ''}`
  cellA2.font = metaFont
  cellA2.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(2).height = 20

  ws.mergeCells('A3:E3')
  const cellA3 = ws.getCell('A3')
  cellA3.value = `PO Number: ${data.po_number || ''}`
  cellA3.font = metaFont
  cellA3.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(3).height = 20

  ws.mergeCells('A4:E4')
  const cellA4 = ws.getCell('A4')
  cellA4.value = `MSG Ref:   ${data.msg_ref || ''}`
  cellA4.font = metaFont
  cellA4.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(4).height = 20

  // Merge F2:H4 for Logo
  ws.mergeCells('F2:H4')
  for (let r = 1; r <= 4; r++) {
    for (let c = 1; c <= 8; c++) {
      ws.getRow(r).getCell(c).border = thinBorder
    }
  }

  // Add Logo
  const logoBuf = await fetchLogoBuffer()
  if (logoBuf) {
    try {
      const imgId = wb.addImage({
        buffer: logoBuf,
        extension: 'png',
      })
      ws.addImage(imgId, {
        tl: { col: 5.2, row: 1.15 },
        ext: { width: 155, height: 50 },
      })
    } catch {}
  }

  // 3. Row 5: Column Headers (8 Clean Columns)
  const headers = [
    'Item.CF.Client PO Item No',
    'Item Desc',
    'QuantityOrdered',
    'Unit',
    'Heat Number',
    'Make',
    'Certificate Number',
    'Remarks'
  ]

  ws.getRow(5).height = 26
  headers.forEach((h, idx) => {
    const cell = ws.getRow(5).getCell(idx + 1)
    cell.value = h
    cell.font = hdrFont
    cell.fill = hdrFill
    cell.border = thinBorder
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })

  // 4. Data Rows
  const items = data.items || []
  items.forEach((it, idx) => {
    const rIdx = 6 + idx
    const row = ws.getRow(rIdx)
    row.height = 30

    const rawQty = (it as any).split_qty || it.qty
    const valQty = (typeof rawQty === 'string' && rawQty.toUpperCase().includes('OF'))
      ? rawQty.toUpperCase()
      : (typeof rawQty === 'number' ? rawQty : (parseFloat(String(rawQty).replace(/,/g, '')) || rawQty))

    const rowVals = [
      it.client_po_item_no || String(it.sl_no || idx + 1),
      it.description || '',
      valQty || 0,
      it.uom || 'Ea',
      it.heat_number || '-',
      it.make || '-',
      it.certificate_number || '-',
      it.remarks || ''
    ]

    rowVals.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1)
      cell.value = val
      cell.font = dataFont
      cell.border = thinBorder
      if ([1, 3, 4, 5, 7, 8].includes(cIdx + 1)) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
      }
    })
  })

  // Column Widths (8 columns)
  const colWidths = [16, 52, 16, 10, 18, 24, 22, 22]
  colWidths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w
  })

  const filename = `Summary_Sheet_${(data.po_number || 'BSTSPO').replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`
  await downloadWorkbook(wb, filename)
}

