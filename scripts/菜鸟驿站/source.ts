// 数据源：淘宝 Cookie 直连菜鸟 MTOP（无 HA、无服务器）。
// 合并逻辑（已取标记/到站时间/轨迹保留）与原 ha.ts 口径一致，App 与小组件共用。
import { companyCode } from "./theme"
import { normalizePickupCode } from "./utils/codes"
import { arrivedAtOf } from "./utils/arrive"
import {
  mtopCall, mtopData, mtopOk, mtopRet,
  pullCookieFromLoon, importCookieHeader, cookieCount, clearTbCookies,
  tbHasLogin,
} from "./taobao"

export { pullCookieFromLoon, importCookieHeader, cookieCount, clearTbCookies, tbHasLogin }

/** 轨迹节点：logistics 数组的元素（新→旧），status 在部分节点上才有 */
export interface TrackNode {
  status?: string
  time?: string
  text?: string
}

/** 汇给合并层的包裹原始项 */
export interface RawItem {
  mail_no?: string
  title?: string
  company?: string
  status?: string
  station?: string | null
  pickup_code?: string | null
  eta?: string | null
  logistics?: TrackNode[] | null
}

export function hasLogin(): boolean {
  return tbHasLogin()
}

const API_LIST = "mtop.cainiao.lpc.packageservice.queryPdsPackageDataList"
const API_COUNT = "mtop.cainiao.lpc.packageservice.user.package.count.query"
const API_PID = "mtop.cainiao.logisticsdetail.packages.pid.orderCode.mailNo.get"
const NEED_DYN = "{'needFindTemporality':true,'needAppointment':true}"
const DONE_STATUS = new Set(["SIGN", "CANCEL", "REJECT", "RETURN", "LOST"])
const CODE_PLACEHOLDER = new Set(["needsms", "need_sms", "-1", "0", "", "null", "none"])

function s(o: any, ...keys: string[]): string {
  if (!o || typeof o !== "object") return ""
  for (const k of keys) {
    const v = o[k]
    if (typeof v === "string" && v.trim()) return v.trim()
    if (typeof v === "number" && Number.isFinite(v) && v !== 0) return String(v)
  }
  return ""
}

/** 取件码：authCode 占位（needSms 之类）不算真码 */
function pickupCodeOf(pkg: any): string {
  const st = pkg?.packageStation || {}
  const feat = pkg?.feature || {}
  let code = s(st, "authCode", "auth_code")
  if (CODE_PLACEHOLDER.has(code.toLowerCase())) {
    const alt = s(st, "showPickupCode", "show_pickup_code", "pickUpCode", "pickupCode")
    code = alt && alt.toLowerCase() !== "true" && alt.toLowerCase() !== "false"
      ? alt
      : s(feat, "stationOrderPickUpCode", "station_order_pick_up_code")
  }
  return CODE_PLACEHOLDER.has(code.toLowerCase()) ? "" : normalizePickupCode(code)
}

function titleOf(pkg: any): string {
  const feat = pkg?.feature || {}
  const items: any[] = Array.isArray(pkg?.packageItem) ? pkg.packageItem
    : (Array.isArray(pkg?.guoguoBizPackInfoList) && Array.isArray(pkg?.guoguoBizPackInfoList?.[0]?.packageItem)
      ? pkg.guoguoBizPackInfoList[0].packageItem : [])
  const first = items[0] || {}
  for (const cand of [
    s(feat, "recommendPackageTitle", "recommend_package_title"),
    s(pkg, "userRemark"),
    s(first, "itemTitle", "item_title"),
  ]) {
    if (cand && cand !== "null") return cand
  }
  const mailNo = s(pkg, "mailNo", "mail_no")
  return mailNo ? `包裹 ${mailNo.slice(-4)}` : "包裹"
}

/** 时间统一成毫秒：秒/毫秒时间戳或 "2026-11-14 10:22:33" */
function toMs(v: any): number | undefined {
  if (v == null) return undefined
  if (typeof v === "number") return v > 1e12 ? v : v > 1e9 ? v * 1000 : undefined
  const str = String(v).trim()
  if (!str) return undefined
  if (/^\d{13}$/.test(str)) return Number(str)
  if (/^\d{10}$/.test(str)) return Number(str) * 1000
  const m = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}))?/)
  if (!m) return undefined
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)).getTime()
}

function timeOf(p: any): number | undefined {
  for (const k of [
    "statusUpdateTime", "gmtModified", "lastUpdateTime", "arriveTime",
    "sendTime", "orderCreateTime", "createTime", "gmtCreate", "consignDate",
  ]) {
    const t = toMs(p?.[k])
    if (t) return t
  }
  return undefined
}

/** 浅扫「预计…送达」原话（列表数据兜底；详情有 TEMPORALITY_SERVICE 优先） */
function etaInText(text: string): string | undefined {
  const t = (text || "").replace(/\s+/g, " ").trim()
  if (!t || !t.includes("预计")) return undefined
  const m = t.match(/预计[^。；\n]{0,26}?(?:送达|到达|派送)/)
  if (!m || /^预计(?:送达|到达|派送)/.test(m[0])) return undefined
  return m[0].replace(/\s*[，,、]\s*$/, "")
}

function etaInObject(obj: any, depth = 2): string | undefined {
  const seen = new Set<any>()
  const walk = (v: any, d: number): string | undefined => {
    if (v == null || d < 0) return undefined
    if (typeof v === "string") return etaInText(v)
    if (typeof v !== "object") return undefined
    if (seen.has(v)) return undefined
    seen.add(v)
    const vals: any[] = Array.isArray(v) ? v.slice(0, 20) : Object.values(v).slice(0, 30)
    for (const x of vals) {
      const hit = walk(x, d - 1)
      if (hit) return hit
    }
    return undefined
  }
  return walk(obj, depth)
}

/** 物流详情里的预计送达（TEMPORALITY_SERVICE.desc） */
function etaOfDetail(detail: any): string | undefined {
  const services = detail?.extPackageAttr?.TEMPORALITY_SERVICE
  if (Array.isArray(services)) {
    for (const svc of services) {
      const d = s(svc, "desc")
      if (d) return d
    }
  }
  return etaInObject(detail, 3)
}

/** 全部轨迹节点（新→旧） */
function trackOfDetail(detail: any): TrackNode[] {
  let nodes: any[] = []
  for (const key of ["detailList", "traceList", "transitList"]) {
    const lst = detail?.[key]
    if (Array.isArray(lst) && lst.length) { nodes = lst; break }
  }
  const out: { ms: number; node: TrackNode }[] = []
  for (const nd of nodes) {
    if (!nd || typeof nd !== "object") continue
    const time = s(nd, "ocurrTimeStr", "occurTimeStr", "gmtCreate", "statusTime", "time")
    const text = s(nd, "standerdDesc", "desc", "content", "action", "statusDesc")
    const status = s(nd, "statusDesc", "status") || undefined
    if (!time && !text) continue
    out.push({ ms: toMs(time) || toMs(nd?.gmtCreate) || 0, node: { status, time: time || undefined, text: text || undefined } })
  }
  out.sort((a, b) => b.ms - a.ms)
  return out.map(x => x.node)
}

export type SourceItem = RawItem

/** 拉取全部快递信息（进行中的包裹自动补 eta 与全量物流轨迹）。未登录/无响应抛错。 */
export async function fetchSourceItems(opts?: {
  deadlineMs?: number
  enrich?: boolean
  maxPages?: number
}): Promise<RawItem[]> {
  if (!tbHasLogin()) throw new Error("未登录：请先在设置里导入淘宝 Cookie")
  const deadline = Date.now() + (opts?.deadlineMs ?? 12000)
  const enrich = opts?.enrich !== false
  const maxPages = opts?.maxPages ?? 20

  const out: RawItem[] = []
  for (let page = 1; page <= maxPages; page++) {
    const j = await mtopCall(API_LIST, {
      pageSize: 50, currentPage: page,
      needTemporality: false, needDynInfo: NEED_DYN,
    })
    if (!j || !mtopOk(j)) {
      if (out.length) break
      const ret = mtopRet(j)
      throw new Error(ret ? `菜鸟接口返回 ${ret}` : "菜鸟接口无响应")
    }
    const d = mtopData(j) || {}
    const list: any[] = Array.isArray(d.packages) ? d.packages : []
    for (const p of list) {
      if (!p || typeof p !== "object") continue
      const st = p.packageStation || {}
      const biz = Array.isArray(p.guoguoBizPackInfoList) ? (p.guoguoBizPackInfoList[0] || {}) : {}
      const mailNo = s(p, "mailNo", "mail_no")
      const rawStatus = s(p, "logisticsStatusDesc", "statusDesc", "logisticsStatus", "status")
      const codeStatus = s(p, "logisticsStatus", "status", "packageStatus").toUpperCase()
      out.push({
        mail_no: mailNo || s(p, "orderCode") || s(biz, "orderCode"),
        title: titleOf(p),
        company: s(p, "partnerName", "cpName", "cp_name", "companyName") || s(p, "partnerCode", "cpCode", "cp_code"),
        status: rawStatus,
        station: s(st, "stationName", "pointName", "point_name", "name") || null,
        pickup_code: pickupCodeOf(p) || null,
        eta: etaInObject(p) ?? null,
        logistics: null,
        // 内部字段：决定要不要补详情
        ...({ __done: DONE_STATUS.has(codeStatus) || !mailNo } as any),
      })
    }
    const total = parseInt(String(d.totalPage ?? "1"), 10) || 1
    if (page >= total || list.length === 0) break
    if (Date.now() > deadline) break
  }

  if (enrich) {
    for (const it of out) {
      if ((it as any).__done || !it.mail_no) continue
      if (Date.now() > deadline) break
      try {
        const j = await mtopCall(API_PID, { mailNo: it.mail_no })
        if (!j || !mtopOk(j)) continue
        const d = mtopData(j) || {}
        const arr = d.result
        const detail = Array.isArray(arr) && arr[0] && typeof arr[0] === "object" ? arr[0] : d
        it.eta = etaOfDetail(detail) ?? it.eta
        const nodes = trackOfDetail(detail)
        if (nodes.length) it.logistics = nodes
      } catch { }
    }
  }

  // 兜底：没轨迹的给一条最新物流文案（列表接口自带），卡片不至于空白
  for (const it of out) delete (it as any).__done
  return out
}

/** 登录自检 + 读取包裹数，供设置页测试连接 */
export async function testSource(): Promise<number> {
  if (!tbHasLogin()) throw new Error("未登录：请先导入淘宝 Cookie")
  const j = await mtopCall(API_COUNT, { appName: "GUOGUO" })
  if (!j || !mtopOk(j)) throw new Error(`登录自检失败：${mtopRet(j) || "无响应"}`)
  const items = await fetchSourceItems({ enrich: false, deadlineMs: 8000 })
  return items.length
}

/* ---------------- 状态/合并（与原 ha.ts 同口径） ---------------- */

const PICKED_TXT = /已领取|已取出|已取件|用户已取|已签收|已取$/
const ARRIVED_TXT = /待取件|待取$|已到站|已到达|已投递|已暂存|已存放|已放入|已代收|请及时取|请及时领取|凭取件码|待领取|已妥收|快递柜|驿站|代收点/

export type ArrivalState = "picked" | "arrived" | "transit"

export function stageOf(raw: string): ArrivalState {
  const t = (raw || "").trim()
  if (!t) return "transit"
  if (PICKED_TXT.test(t)) return "picked"
  if (ARRIVED_TXT.test(t)) return "arrived"
  return "transit"
}

/** station 字段映射：原名 → 显示名。没配映射/映射为空就用原名（精确匹配，不做递归链）。 */
export function mapStation(name: string, map?: Record<string, string> | null): string {
  const t = (name ?? "").trim()
  if (!t || !map) return t
  const v = map[t]
  return typeof v === "string" && v.trim() ? v.trim() : t
}

/** 运单号前缀 → 快递公司编号（公司名缺失/认不出时的兜底） */
export function companyFromMailNo(mailNo: string): number {
  const n = String(mailNo ?? "").trim().toUpperCase()
  if (!n) return 0
  if (n.startsWith("JD")) return 8
  if (n.startsWith("SF")) return 2
  if (n.startsWith("YT")) return 3
  if (n.startsWith("JT")) return 6
  if (n.startsWith("ZTO")) return 1
  if (n.startsWith("STO")) return 5
  if (n.startsWith("DBL")) return 9
  if (n.startsWith("EMS")) return 7
  return 0
}

/**
 * 纯函数：把原始列表合并进既有包裹数组，返回新数组。
 *  - 同运单号保留本地的到站/取件时间与用户标记
 *  - 用户点过「已取」的优先于数据源状态；取件标记册是唯一裁决
 *  - 连续两次同步都没见到的包裹视为已取走，但保留在列表里做历史
 */
export function mergeList(prev: any[], items: RawItem[], now = Date.now(), stationMap?: Record<string, string> | null, pickedMarks?: Record<string, number> | null): any[] {
  const norm = (v: any) => String(v ?? "").replace(/[\s-]/g, "").toLowerCase()
  const codeKeyOf = (v: any) => norm(v)
  const prevBy = new Map<string, any>()
  for (const p of prev) {
    if (p && p.uuid != null) prevBy.set(String(p.uuid), p)
  }
  const seen = new Set<string>()
  const next: any[] = []

  const effMarks: Record<string, number> = {}
  if (pickedMarks) {
    for (const k of Object.keys(pickedMarks)) {
      const at = Number(pickedMarks[k]) || 0
      if (at > 0) effMarks[k] = at
    }
    for (const p of prev) {
      const key = String(p?.mailNo ?? p?.uuid ?? "").trim()
      if (p?.pickedByUser && key && !(key in effMarks)) effMarks[key] = Number(p?.pickedAt) || now
    }
  }

  const rid = (mailNo: string) => mailNo || `gen-${now}-${Math.random().toString(36).slice(2, 8)}`

  for (const it of items) {
    const mailNo = String(it?.mail_no ?? "").trim()
    const uuid = rid(mailNo)
    if (seen.has(uuid)) continue
    seen.add(uuid)

    const company = String(it?.company ?? "").trim()
    const code = normalizePickupCode(it?.pickup_code)
    const stationRaw = String(it?.station ?? "").trim()
    const station = mapStation(stationRaw, stationMap)
    const rawStatus = String(it?.status ?? "").trim()
    const stage = stageOf(rawStatus)
    const title = String(it?.title ?? "").trim()
    const eta = String(it?.eta ?? "").trim()
    // 轨迹（数据源里新→旧）：最新一条文案给卡片/组件用，整条链进详情页时间线
    const trackNodes = (Array.isArray(it?.logistics) ? it.logistics : [])
      .map(n => ({
        time: String(n?.time ?? "").trim(),
        text: String(n?.text ?? "").trim(),
        status: String(n?.status ?? "").trim() || undefined,
      }))
      .filter(n => n.time || n.text)

    const old = prevBy.get(uuid)
    const trackLatest = trackNodes[0]?.text || old?.trackLatest || rawStatus

    const markedAt = Number(effMarks[mailNo] ?? effMarks[uuid] ?? 0) || 0
    const pickedByUser = pickedMarks ? markedAt > 0 : old?.pickedByUser === true
    const status: 1 | 2 = stage === "picked" || pickedByUser ? 2 : 1
    // 到站时间优先取真实轨迹节点（「已暂存至…驿站」那条），没有才退回首次见到的时间
    const arrivedAt = stage === "arrived"
      ? (arrivedAtOf(trackNodes) ?? old?.arrivedAt ?? now)
      : old?.arrivedAt
    const pickedAt = status === 2
      ? (old?.pickedAt ?? (markedAt || undefined) ?? (stage === "picked" ? now : undefined))
      : undefined

    // 取件码合并：保留顺序去重，主码在前
    let codes: string[] | undefined = old?.codes
    if (code) {
      const outCodes: string[] = []
      for (const c of [...(old?.codes ?? []), code]) {
        const k = codeKeyOf(c)
        if (!k || outCodes.some(x => codeKeyOf(x) === k)) continue
        outCodes.push(c)
      }
      codes = outCodes.slice(0, 3)
    }

    next.push({
      uuid,
      mailNo,
      companyName: companyFromMailNo(mailNo) || companyCode(company),
      trackCompany: company,
      code,
      codes,
      status,
      courierStationName: station,
      address: station,
      stationRaw: stationRaw || undefined,
      phone: old?.phone ?? "",
      notes: old?.notes ?? "",
      smsContent: old?.smsContent ?? "",
      rawStatus,
      trackLatest,
      itemTitle: title || old?.itemTitle || "",
      eta: eta || undefined,
      trackNodes: trackNodes.length > 0 ? trackNodes : old?.trackNodes,
      codeTime: old?.codeTime ?? fmtTime(now),
      createdAt: old?.createdAt ?? now,
      arrivedAt,
      pickedAt,
      pickedByUser,
      missedInSource: 0,
      type: "delivery",
    })
  }

  // 这一轮没见到的：连续第 2 次缺席才判已取（防一次空响应把整列表打成已取）
  for (const old of prev) {
    if (!old || seen.has(String(old.uuid))) continue
    const missed = Number(old.missedInSource ?? old.missedInHa ?? 0) + 1
    if (missed >= 2 && old.status === 1 && !old.pickedByUser) {
      next.push({ ...old, status: 2, pickedAt: old.pickedAt ?? now, missedInSource: missed })
    } else {
      next.push({ ...old, missedInSource: missed })
    }
  }

  // 取件标记册裁决：运单号在册的一律已取（小组件/用户点的为准）
  if (pickedMarks) {
    for (const p of next) {
      const key = String(p?.mailNo ?? p?.uuid ?? "").trim()
      const at = Number(key ? effMarks[key] : 0) || 0
      p.pickedByUser = at > 0
      if (at > 0) {
        p.status = 2
        p.pickedAt = p.pickedAt ?? at
      }
    }
  }
  // 图标公司兜底纠正：运单号前缀说了算
  for (const p of next) {
    const byNo = companyFromMailNo(String(p?.mailNo ?? ""))
    if (byNo) p.companyName = byNo
    else if (!p.companyName) p.companyName = companyCode(String(p?.trackCompany ?? ""))
  }
  return next
}

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
