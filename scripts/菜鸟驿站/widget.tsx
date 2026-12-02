// 桌面小组件入口：先出图（读共享快照），再联网（一次数据源请求），最多 3 秒。
// 版式不在这里：ui/widgetLayout.tsx 是唯一实现（与 App / 设置页预览同一份）。
import { HStack, Image, Script, Spacer, Text, VStack, Widget } from "scripting"
import { WIDGET_VERSION } from "./widgetVersion"
import { isAwaitingPickup, isTransitPkg } from "./utils/model"
import { WidgetBody, TXT_C, SUB_C } from "./ui/widgetLayout"
import type { CardSize } from "./ui/parcelCard"
import { operationFiles, readJsonFile, writeJsonFile } from "./utils/sharedJson"
import { fetchSourceItems, mergeList, hasLogin } from "./source"

// 模块加载完成即落一条引导日志；没有 perf 新行时用它区分“没唤醒”和“初始化失败”。
try {
  const dir = `${FileManager.appGroupDocumentsDirectory}/ccn`
  if (!FileManager.existsSync(dir)) FileManager.createDirectorySync(dir, true)
  FileManager.writeAsStringSync(`${dir}/widgetBoot.txt`, `${Date.now()}|${WIDGET_VERSION}`)
} catch { }

const SHARED = `${FileManager.appGroupDocumentsDirectory}/ccn`
const SNAP = `${SHARED}/widget.json`

/** 组件下一次重建的间隔：默认 10 分钟 */
function widgetReloadMs(): number {
  try {
    const snap: any = readJsonFile<any>(SNAP, {})
    const m = Number(snap?.settings?.refreshWidgetMin)
    return Math.max(5, Number.isFinite(m) && m > 0 ? m : 10) * 60_000
  } catch { return 10 * 60_000 }
}

function WidgetView({ snapshot }: { snapshot: any }) {
  const all: any[] = Array.isArray(snapshot.pickups) ? snapshot.pickups : []
  const st: any = snapshot.settings || {}
  const active = all.filter(p => (p.status ?? 1) < 2 && !p.pickedByUser && !p.closed)
  const sortBy = (l: any[]) => [...l].sort((a, b) =>
    (b.trackUpdatedAt ?? b.arrivedAt ?? b.createdAt ?? 0) - (a.trackUpdatedAt ?? a.arrivedAt ?? a.createdAt ?? 0))
  const pending = sortBy(active.filter(p => isAwaitingPickup(p)))
  const transit = (st.widgetShowTransit === false ? [] : sortBy(active.filter(p => isTransitPkg(p))))
  // 行内容加工（只影响小组件展示，不动数据）：
  //  在途行主行 = 紧凑状态行「运输中 · 预计明天送达」，没有预计就只显示「运输中」；
  //  驿站名走分组小标题（WidgetBody 里按 courierStationName 分组），副行保持纯商品名。
  const decorate = (p: any) => {
    const eta = String(p?.eta ?? "").trim()
    const rawStatus = String(p?.rawStatus ?? "").trim()
    const compact = [rawStatus, eta].filter(Boolean).join(" · ")
    return compact ? { ...p, trackLatest: compact } : p
  }
  const pendingRows = pending.map(decorate)
  const transitRows = transit.map(decorate)

  const family = Widget.family
  const size: CardSize = family === "systemLarge" || family === "systemExtraLarge" || family === "systemExtraLargePortrait"
    ? "large" : family === "systemMedium" ? "medium" : "small"
  const lastSync = (snapshot as any).lastSync || 0

  // 头像：从快照 settings 读。照片头像由 App 同步到共享目录（扩展读不到 App 私有相册文件）
  const avatarEmoji: string = st.avatarMode === "emoji" ? String(st.avatarEmoji || "") : ""
  const avatarFile = st.avatarMode === "photo"
    ? `${FileManager.appGroupDocumentsDirectory}/ccn/avatar.png`
    : ""

  return <WidgetBody
    pending={pendingRows}
    transit={transitRows}
    lastSync={lastSync}
    avatarEmoji={avatarEmoji}
    avatarFile={avatarFile}
    size={size}
  />
}

async function run() {
  const T0 = Date.now()
  // 数据源：主脚本共享快照 ccn/widget.json；桌面 AppIntent 点圈的操作文件叠在上面。
  let snap: any = readJsonFile<any>(SNAP, {})
  if (!Array.isArray(snap.pickups)) snap.pickups = []
  if (!snap.settings || typeof snap.settings !== "object") snap.settings = {}

  // AppIntent 点圈写的「已取」操作：快照里已写一份，再把共享操作文件叠一次（双保险）
  try {
    const dir = `${SHARED}/ops/picked`
    for (const file of operationFiles(dir)) {
      const op = readJsonFile<{ uuid?: string }>(file, {})
      if (!op.uuid) continue
      snap.pickups = snap.pickups.map((p: any) =>
        p?.uuid === op.uuid ? { ...p, status: 2, pickedByUser: true, pickedAt: Date.now() } : p)
    }
  } catch { }
  // 取件标记册兜底：运单号在册的一律画成已取（哪怕快照/接口还是待取件）
  try {
    const marks = readJsonFile<Record<string, number>>(`${SHARED}/pickedMarks.json`, {})
    const keys = Object.keys(marks)
    if (keys.length > 0) {
      snap.pickups = snap.pickups.map((p: any) => {
        const key = String(p?.mailNo ?? p?.uuid ?? "").trim()
        const at = key ? Number(marks[key] ?? 0) : 0
        return at > 0 && !(p.status === 2 && p.pickedByUser)
          ? { ...p, status: 2, pickedByUser: true, pickedAt: p.pickedAt ?? at }
          : p
      })
    }
  } catch { }

  // quietUntil：刚刚在组件上点过圈，这次重建只出图，不跑联网。
  const quiet = Number((snap as any).quietUntil || 0) > Date.now()
  try { Storage.set("ccn.widget.render", `${Date.now()}|n=${(snap.pickups || []).length}`, { shared: true }) } catch { }
  try {
    const pf = `${SHARED}/perf.log`
    const prev = FileManager.existsSync(pf) ? FileManager.readAsStringSync(pf) : ""
    const line = `${new Date().toISOString()} ${Date.now() - T0}ms quiet=${quiet ? 1 : 0} n=${(snap.pickups || []).length}\n`
    FileManager.writeAsStringSync(pf, (line + prev).split("\n").slice(0, 40).join("\n"))
  } catch { }

  // SGCC 同款时序：先取数、再出图——每次重建都是最新数据。
  // 2.5 秒拿不到就用缓存快照出图（不让联网拖死组件），下一次重建再试。
  if (!quiet) {
    try {
      await new Promise<void>((resolve, reject) => {
        const t = (setTimeout as any)(() => reject(new Error("取数超时")), 2500)
        backgroundSync(snap).then(() => { clearTimeout(t); resolve() }, e => { clearTimeout(t); reject(e) })
      })
    } catch { }
  }

  const present = (view: any) => Widget.present(view, {
    reloadPolicy: { policy: "after", date: new Date(Date.now() + widgetReloadMs()) },
  })
  try { present(<WidgetView snapshot={snap as any} />) }
  catch {
    present(<VStack widgetURL={Script.createRunURLScheme(Script.name)} padding={14} frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
      <Text font={14} fontWeight="semibold" foregroundStyle={TXT_C}>菜鸟驿站</Text>
      <Spacer />
      <Text font={11} foregroundStyle={SUB_C}>打开 App 查看包裹</Text>
    </VStack>)
  }

  try {
    const pf = `${SHARED}/widgetPresent.log`
    FileManager.writeAsStringSync(pf, `${new Date().toISOString()} ${WIDGET_VERSION} presented\n`)
  } catch { }

  // 官方要求组件结束调用 exit。
  try { Script.exit() } catch { }
}

/** 一次数据源请求 + 合并：就地更新 snap.pickups（出图直接用）并落快照 */
async function backgroundSync(snap: any) {
  if (!hasLogin()) return
  // 小组件预算紧：只拉列表不补详情，轨迹/预计送达沿用上次的
  const items = await fetchSourceItems({ deadlineMs: 2500, enrich: false })
  const stationMap = snap.settings?.stationMap
  // 取件标记册：运单号在册的一律按已取合并（与 App 同一口径）
  const marks = readJsonFile<Record<string, number>>(`${SHARED}/pickedMarks.json`, {})
  const merged = mergeList(Array.isArray(snap.pickups) ? snap.pickups : [], items, Date.now(), stationMap, marks)
  snap.pickups = merged
  snap.lastSync = Date.now()
  writeJsonFile(SNAP, {
    at: Date.now(),
    lastSync: Date.now(),
    pickups: merged,
    settings: snap.settings,
  })
}

run().catch(() => {
  try {
    Widget.present(<VStack widgetURL={Script.createRunURLScheme(Script.name)} padding={14}>
      <Text font={13} foregroundStyle={TXT_C}>菜鸟驿站</Text>
      <Text font={10} foregroundStyle={SUB_C}>打开 App 查看包裹</Text>
    </VStack>, { reloadPolicy: { policy: "after", date: new Date(Date.now() + widgetReloadMs()) } })
  } catch { }
  try { Script.exit() } catch { }
})
