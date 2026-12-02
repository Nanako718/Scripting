// 小组件数据层：只读取本机存储（同步在 App / 组件入口触发）
import { getPickups, getSettings, widgetLastSync, type Pickup } from "./store"
import { isAwaitingPickup, isTransitPkg } from "./utils/model"

export { widgetLastSync, markWidgetSynced } from "./store"

/** 小组件在桌面上真正渲染过的时间：用来判断用户到底有没有添加小组件 */
export const WIDGET_SEEN_KEY = "ccn.widget.seen"
export const WIDGET_SEEN_TTL = 2 * 24 * 3600 * 1000

export function widgetSeenAt(): number {
  const legacy = Number(Storage.get<number>(WIDGET_SEEN_KEY) ?? 0) || 0
  let rendered = 0
  try {
    rendered = Number(String(Storage.get<string>("ccn.widget.render", { shared: true }) || "").split("|")[0]) || 0
  } catch { }
  const v = Math.max(legacy, rendered)
  if (!isFinite(v)) return 0
  return Date.now() - v <= WIDGET_SEEN_TTL ? v : 0
}

export interface WidgetAvatar {
  mode: "none" | "emoji" | "photo"
  emoji?: string
  photo?: string
}

export function widgetAvatar(): WidgetAvatar {
  const s = getSettings()
  return { mode: s.avatarMode ?? "none", emoji: s.avatarEmoji, photo: s.avatarPhoto }
}

export interface WidgetPack {
  uuid: string
  /** 卡片主码：有取件码就是取件码，否则是运单号 */
  code: string
  companyName: number
  company: string
  station: string
  itemTitle: string
  /** 最新一条轨迹文案 */
  latest: string
  /** 更新时间（用于排序与「x 分钟前」） */
  updatedAt: number
  mailNo?: string
  eta?: string
  codes?: string[]
  source?: string
}

/** 待取包裹：按最近更新排序（与取件页同一口径） */
export function widgetPacks(limit = 8): { list: WidgetPack[]; total: number } {
  return collect(p => isAwaitingPickup(p), limit)
}

/** 在途包裹：已发出、还没到站可取 */
export function widgetTransit(limit = 6): { list: WidgetPack[]; total: number } {
  return collect(p => isTransitPkg(p), limit)
}

function collect(keep: (p: any) => boolean, limit: number): { list: WidgetPack[]; total: number } {
  const hit = getPickups().filter(keep)
  const sorted = [...hit].sort(
    (a, b) => (b.trackUpdatedAt ?? b.arrivedAt ?? b.createdAt) - (a.trackUpdatedAt ?? a.arrivedAt ?? a.createdAt),
  )
  const list = sorted.slice(0, limit).map(toPack)
  return { list, total: hit.length }
}

function toPack(p: any): WidgetPack {
  // 与桌面组件同一口径：在途行主行是紧凑状态行「运输中 · 预计明天送达」（无预计只显示状态）；
  // 驿站名走分组小标题，副行保持纯商品名
  const eta = String(p?.eta ?? "").trim()
  const rawStatus = String(p?.rawStatus ?? "").trim()
  const transitLike = isTransitPkg(p)
  const compact = [rawStatus, eta].filter(Boolean).join(" · ")
  return {
    uuid: p.uuid,
    code: p.code || p.mailNo || "",
    companyName: p.companyName,
    company: p.trackCompany || "",
    station: p.courierStationName || p.address || "",
    itemTitle: p.itemTitle || "",
    latest: transitLike && compact ? compact : (p.trackLatest || p.rawStatus || ""),
    updatedAt: p.trackUpdatedAt ?? p.arrivedAt ?? p.createdAt,
    mailNo: p.mailNo,
    eta: p.eta,
    codes: p.codes,
    source: p.source,
  }
}

export interface WidgetVM {
  /** 待取件 */
  pending: WidgetPack[]
  pendingTotal: number
  /** 在途（已发出、还没到站） */
  transit: WidgetPack[]
  transitTotal: number
  lastSync: number
  avatar: WidgetAvatar
  /** 是否显示在途包裹 */
  showTransit: boolean
  /** 第二行优先显示商品名还是物流动态 */
  subtitle: "item" | "track"
}

/** 给小组件渲染用的一份快照 */
export function buildWidgetVM(): WidgetVM {
  const s = getSettings()
  const showTransit = s.widgetShowTransit !== false
  const pending = widgetPacks(10)
  const transit = showTransit ? widgetTransit(6) : { list: [] as WidgetPack[], total: 0 }
  return {
    pending: pending.list,
    pendingTotal: pending.total,
    transit: transit.list,
    transitTotal: transit.total,
    lastSync: widgetLastSync(),
    avatar: widgetAvatar(),
    showTransit,
    subtitle: s.widgetSubtitle === "track" ? "track" : "item",
  }
}
