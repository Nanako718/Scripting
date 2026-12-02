// 菜鸟驿站 — 数据层
// 数据源是淘宝 Cookie 直连菜鸟接口（见 source.ts / taobao.ts，Cookie 由 Loon 插件自动提取），
// 本地只做状态合并（已取标记、到站时间）与统计，不写任何服务器。
import { Widget } from "scripting"
import { syncLogosToShared } from "./utils/widgetLogos"
import { writeJsonFile, readJsonFile, operationFiles, appendOperation } from "./utils/sharedJson"
import { fetchSourceItems, mergeList, hasLogin, type RawItem } from "./source"

export type PickupStatus = 1 | 2 // 1 未取，2 已取

export interface Pickup {
  uuid: string
  /** 运单号 */
  mailNo: string
  /** 快递公司编号（theme.companyName 映射） */
  companyName: number
  /** 快递公司原名，如「圆通速递」 */
  trackCompany: string
  /** 取件码 */
  code: string
  codes?: string[]
  status: PickupStatus
  /** 驿站名（显示值：接口 station 经字段映射后的名字） */
  courierStationName: string
  /** 接口返回的 station 原值（字段映射的键，界面上只显示映射后的名字） */
  stationRaw?: string
  /** 驿站地址位（卡片右上角兜底） */
  address: string
  phone: string
  notes: string
  smsContent: string
  /** 接口原始状态文案（运输中 / 已揽件 / 待取件 …） */
  rawStatus: string
  /** 最新物流文案（轨迹最新一条，卡片与小组件副行用） */
  trackLatest: string
  /** 预计送达文案（接口 eta），在途卡片右上角原样显示 */
  eta?: string
  codeTime: string // "yyyy-MM-dd HH:mm:ss"
  createdAt: number
  /** 首次进入待取的时间 */
  arrivedAt?: number
  pickedAt?: number
  /** 用户手动点过「已取」：本地标记优先于接口状态 */
  pickedByUser?: boolean
  /** 连续多少次同步没见到；≥2 次视为已取走 */
  missedInSource?: number
  /** 旧数据兼容字段 */
  missedInHa?: number
  type?: "delivery"
  // —— 卡片/模型层兼容字段（接口数据里通常为空）——
  itemTitle?: string
  userTitle?: string
  srcApp?: { id?: string; name?: string }
  closed?: string
  source?: string
  orderId?: string
  trackUpdatedAt?: number
  /** 物流轨迹（新→旧） */
  trackNodes?: { time: string; text: string; status?: string }[]
  lastTrackAt?: number
  etaAt?: number
}

export interface Settings {
  // 外观：固定跟随系统 + iOS 蓝主题，不提供配置项
  // 灵动岛 / 实时活动
  liveActivityEnabled: boolean
  liveStyle: string
  liveExpiryCourier: string
  // 头像（小组件左上角）
  avatarMode?: "none" | "emoji" | "photo"
  avatarEmoji?: string
  avatarPhoto?: string
  /** station 字段映射：接口原名 → 显示名（卡片/小组件/灵动岛统一用映射后的名字） */
  stationMap?: Record<string, string>
  // 小组件
  widgetShowTransit: boolean
  widgetSubtitle: "item" | "track"
}

const K = {
  pickups: "ccn.pickups",
  settings: "ccn.settings",
}

export function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === "x" ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function nowText(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/* ---------------- 包裹 ---------------- */

export function getPickups(): Pickup[] {
  const v = Storage.get<Pickup[]>(K.pickups)
  if (!Array.isArray(v)) return []
  return v.map(p => ({ ...p, type: p.type ?? "delivery" }))
}

export function savePickups(list: Pickup[]) {
  // 累计口径：导入数只增不减；已取数只统计“从未取变成已取”的那一次
  try {
    const prevList = Storage.get<Pickup[]>(K.pickups) ?? []
    const prev = new Map(prevList.map(p => [p.uuid, p]))
    let added = 0
    let picked = 0
    const isPicked = (p: any) => p.status === 2 || p.pickedByUser === true
    for (const p of list) {
      const old = prev.get(p.uuid)
      if (!old) added += 1
      if (isPicked(p) && !(old && isPicked(old))) picked += 1
    }
    if (added > 0) Storage.set(IMPORTED_KEY, importedPackages() + added)
    if (picked > 0) Storage.set(PICKED_KEY, pickedPackages() + picked)
  } catch { }
  Storage.set(K.pickups, list)
  writeWidgetSnapshot()
  syncWidget()
}

/** 累计导入过的包裹数：删除/清历史都不减，只有“清除缓存”会重置为当前剩余数 */
const IMPORTED_KEY = "ccn.stat.imported"
const PICKED_KEY = "ccn.stat.picked"
export function importedPackages(): number {
  const n = Number(Storage.get<number>(IMPORTED_KEY) ?? 0)
  const cur = getPickups().length
  return Math.max(Number.isFinite(n) ? n : 0, cur)
}
export function pickedPackages(): number {
  const n = Number(Storage.get<number>(PICKED_KEY) ?? 0)
  const cur = getPickups().filter(p => p.status === 2 || p.pickedByUser).length
  return Math.max(Number.isFinite(n) ? n : 0, cur)
}
export function resetImportedPackages(to = 0) {
  Storage.set(IMPORTED_KEY, Math.max(0, Math.floor(to)))
}
export function resetPickedPackages(to = 0) {
  Storage.set(PICKED_KEY, Math.max(0, Math.floor(to)))
}

export function updatePickup(uuid: string, patch: Partial<Pickup>) {
  savePickups(getPickups().map((p) => (p.uuid === uuid ? { ...p, ...patch } : p)))
}

export function deletePickup(uuid: string) {
  const gone = getPickups().find((p) => p.uuid === uuid)
  // 删记录连带撤销取件标记，否则同步回来会按标记又显示成已取
  clearPickedNo(markKeyOf(gone, uuid))
  savePickups(getPickups().filter((p) => p.uuid !== uuid))
}

/* ---------------- 取件标记册（以物流单号为键） ----------------
 * 快递取没取以小组件/用户点的「已取」为准：点一次就按运单号记账，
 * 哪怕接口还报「待取件」也显示已取。标记存在共享文件里，
 * App 与小组件扩展两个进程都读得到，也不依赖本地列表里有没有这条。
 */

export function getPickedMarks(): Record<string, number> {
  return readJsonFile<Record<string, number>>(MARKS_FILE, {})
}

/** 记一笔「已取」：key 用物流单号 */
export function markPickedNo(mailNo: string, at = Date.now()) {
  const k = (mailNo ?? "").trim()
  if (!k) return
  try {
    const marks = getPickedMarks()
    marks[k] = at
    writeJsonFile(MARKS_FILE, marks)
  } catch { }
}

/** 撤销「已取」（恢复待取 / 删除记录时调用） */
export function clearPickedNo(mailNo: string) {
  const k = (mailNo ?? "").trim()
  if (!k) return
  try {
    const marks = getPickedMarks()
    if (!(k in marks)) return
    delete marks[k]
    writeJsonFile(MARKS_FILE, marks)
  } catch { }
}

/** 包裹对应的记账键：运单号优先 */
function markKeyOf(p: { mailNo?: string; uuid?: string } | undefined, fallback = ""): string {
  return String(p?.mailNo ?? p?.uuid ?? fallback ?? "").trim()
}

export function setPickupStatus(uuid: string, status: PickupStatus) {
  const item = getPickups().find(p => p.uuid === uuid)
  const key = markKeyOf(item, uuid)
  if (status === 2) markPickedNo(key)
  else clearPickedNo(key)
  updatePickup(uuid, status === 2
    ? { status, pickedByUser: true, pickedAt: Date.now() }
    : { status, pickedByUser: false, pickedAt: undefined })
  syncWidget()
}

/** 桌面小组件点圈的「已取」：和 App 内点圈同一套标记 */
export function markPicked(uuid: string) {
  setPickupStatus(uuid, 2)
}

/* ---------------- 数据源 → 包裹状态 ---------------- */

export { stageOf, type ArrivalState } from "./source"

/** 披数据源拉下来的原始列表合并进本地（纯合并逻辑在 source.mergeList，小组件扩展共用）。 */
export function applySourceItems(items: RawItem[]): number {
  const next = mergeList(getPickups(), items, Date.now(), getStationMap(), getPickedMarks())
  savePickups(next as Pickup[])
  return items.length
}

/** 拉一次数据源并落库。失败抛出（列表保持不变）。 */
export async function syncFromSource(timeoutMs = 8000): Promise<number> {
  const items = await fetchSourceItems({ deadlineMs: timeoutMs, enrich: true })
  applySourceItems(items)
  return items.length
}

export function sourceReady(): boolean {
  return hasLogin()
}

/* ---------------- 共享快照（桌面小组件） ---------------- */

const SHARED_DIR = `${FileManager.appGroupDocumentsDirectory}/ccn`
const SHARED_WIDGET = `${SHARED_DIR}/widget.json`
/** 取件标记册（运单号 → 标记时间），App 与小组件扩展共读写 */
const MARKS_FILE = `${SHARED_DIR}/pickedMarks.json`

export function writeWidgetSnapshot() {
  try {
    if (!FileManager.existsSync(SHARED_DIR)) FileManager.createDirectorySync(SHARED_DIR, true)
    syncLogosToShared()
    const settings = Storage.get<Partial<Settings>>(K.settings) ?? null
    writeJsonFile(SHARED_WIDGET, {
      at: Date.now(),
      lastSync: Storage.get<number>(SYNC_KEY) ?? null,
      pickups: getPickups(),
      settings,
    })
    syncWidgetAvatar(settings)
  } catch { }
}

/** 头像存在 App 私有目录，小组件访问不到，另存一张 128px 小图到共享目录 */
function syncWidgetAvatar(s: Partial<Settings> | null) {
  try {
    if (!s || s.avatarMode !== "photo" || !s.avatarPhoto) return
    const dst = `${SHARED_DIR}/avatar.png`
    if (Storage.get<string>("ccn.widget.avatarSrc") === s.avatarPhoto && FileManager.existsSync(dst)) return
    if (!FileManager.existsSync(s.avatarPhoto)) return
    const img = UIImage.fromFile(s.avatarPhoto)
    if (!img) return
    const thumb = img.preparingThumbnail({ width: 128, height: 128 }) ?? img
    const data = thumb.toPNGData()
    if (!data) return
    FileManager.writeAsDataSync(dst, data)
    Storage.set("ccn.widget.avatarSrc", s.avatarPhoto)
  } catch { }
}

const SYNC_KEY = "ccn.widget.lastSync"
export function widgetLastSync(): number {
  const v = Storage.get<number>(SYNC_KEY)
  return typeof v === "number" ? v : 0
}
export function markWidgetSynced(at = Date.now()) {
  try { Storage.set(SYNC_KEY, at) } catch { }
}

const SHARED_PICKED = `${SHARED_DIR}/ops/picked`

/** 消费小组件上点的「已取」：先把运单号记进标记册（条目在不在都算数），再合进列表。 */
export function applyWidgetPicked(): number {
  try {
    const pending = operationFiles(SHARED_PICKED)
    if (pending.length === 0) return 0
    const ops: Record<string, number> = {}
    for (const file of pending) {
      const op = readJsonFile<{ uuid?: string; at?: number }>(file, {})
      if (op.uuid) ops[op.uuid] = Number(op.at) || Date.now()
    }
    const ids = Object.keys(ops)
    if (ids.length === 0) {
      for (const file of pending) try { FileManager.removeSync(file) } catch { }
      return 0
    }
    // 记账先行：本地列表还没有这条也不丢标记，之后同步进来照样显示已取
    for (const id of ids) markPickedNo(id, ops[id])
    const marked = new Set(ids)
    let n = 0
    const next = getPickups().map(p => {
      const key = markKeyOf(p, p.uuid)
      if ((marked.has(p.uuid) || marked.has(key)) && !(p.status === 2 && p.pickedByUser)) {
        n++
        return { ...p, status: 2 as const, pickedByUser: true, pickedAt: ops[p.uuid] ?? ops[key] ?? Date.now() }
      }
      return p
    })
    if (n > 0) savePickups(next)
    for (const file of pending) try { FileManager.removeSync(file) } catch { }
    return n
  } catch { return 0 }
}

/** 组件侧写「已取」操作（app_intents / 组件扩展用，与 App 内点圈同效） */
export function appendPickedOp(uuid: string, at = Date.now()) {
  try {
    const dir = SHARED_PICKED
    if (!FileManager.existsSync(dir)) FileManager.createDirectorySync(dir, true)
    appendOperation(dir, { uuid, at })
  } catch { }
}

/** 任何增删改都让桌面小组件重画一次（合并到 600ms） */
let widgetSyncTimer: ReturnType<typeof setTimeout> | null = null
function syncWidget(delay = 600) {
  if (widgetSyncTimer) return
  widgetSyncTimer = setTimeout(() => {
    widgetSyncTimer = null
    try { Widget.reloadAll() } catch { }
  }, delay)
}

/* ---------------- 设置 ---------------- */

const DEFAULT_SETTINGS: Settings = {
  liveActivityEnabled: true,
  liveStyle: "液态玻璃",
  liveExpiryCourier: "24小时",
  avatarMode: "none",
  avatarEmoji: "",
  avatarPhoto: "",
  stationMap: {},
  widgetShowTransit: true,
  widgetSubtitle: "item",
}

export const LIVE_EXPIRY_OPTIONS = ["24小时", "12小时", "8小时", "4小时", "2小时", "1小时", "30分钟", "15分钟", "10分钟", "永不"]

export function getSettings(): Settings {
  const v = Storage.get<Partial<Settings>>(K.settings)
  const merged = { ...DEFAULT_SETTINGS, ...(v ?? {}) }
  if (!LIVE_EXPIRY_OPTIONS.includes(merged.liveExpiryCourier)) merged.liveExpiryCourier = "24小时"
  return merged
}

export function saveSettings(patch: Partial<Settings>) {
  Storage.set(K.settings, { ...getSettings(), ...patch })
  writeWidgetSnapshot()
  // 头像或小组件选项一变就重画小组件，避免桌面上还是旧头像
  if (patch.avatarMode !== undefined || patch.avatarEmoji !== undefined || patch.avatarPhoto !== undefined
    || patch.widgetShowTransit !== undefined || patch.widgetSubtitle !== undefined) {
    syncWidget(100)
  }
}

/* ---------------- station 字段映射 ---------------- */

export function getStationMap(): Record<string, string> {
  const m = getSettings().stationMap
  return m && typeof m === "object" ? { ...m } : {}
}

/** 重放映射：改映射后立刻让现有列表换名，不等下次同步 */
function reapplyStationMap() {
  const map = getStationMap()
  const next = getPickups().map(p => {
    const raw = (p.stationRaw ?? p.courierStationName ?? "").trim()
    const display = map[raw] ?? raw
    return { ...p, stationRaw: raw || undefined, courierStationName: display, address: display }
  })
  savePickups(next)
}

/** 新增/覆盖一条映射：原名 → 显示名 */
export function saveStationMapping(raw: string, display: string) {
  const k = (raw ?? "").trim()
  const v = (display ?? "").trim()
  if (!k || !v) return
  const map = getStationMap()
  map[k] = v
  saveSettings({ stationMap: map })
  reapplyStationMap()
}

/** 删除一条映射：恢复显示原名 */
export function removeStationMapping(raw: string) {
  const k = (raw ?? "").trim()
  if (!k) return
  const map = getStationMap()
  if (!(k in map)) return
  delete map[k]
  saveSettings({ stationMap: map })
  reapplyStationMap()
}

/* ---------------- 清理 ---------------- */

/** 列表里当前的已取条数（清除按钮的角标用它，清完立即变 0） */
export function pickedInList(): number {
  return getPickups().filter(p => p.status === 2 || p.pickedByUser).length
}

/** 清除全部已取记录（不管多久以前），并把「累计取件」清零。返回清除条数。 */
export function clearPickedHistory(): number {
  const list = getPickups()
  const keep = list.filter(p => !(p.status === 2 || p.pickedByUser))
  const removed = list.length - keep.length
  Storage.set(K.pickups, keep)
  // 连带清掉这些运单号的取件标记：不清的话下次同步又会被标记拉回「已取」
  for (const p of list) {
    if (p.status === 2 || p.pickedByUser) clearPickedNo(markKeyOf(p, p.uuid))
  }
  // 「累计取件」直接清零（含只剩计数没有记录的遗留情况）；
  // 「累计快件」按剩余重算，没有可见入口也一并对齐。
  Storage.set(PICKED_KEY, 0)
  Storage.set(IMPORTED_KEY, keep.length)
  writeWidgetSnapshot()
  syncWidget(100)
  return removed
}
