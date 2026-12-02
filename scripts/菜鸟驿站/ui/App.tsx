// App 根层：原生 TabView（系统液态玻璃）+ 每个 Tab 独立 NavigationStack。
// 二级页面是 push（保留 Tab 栏、左上返回），包裹详情用 sheet。
import { AppEvents, NavigationStack, Script, Tab, TabView, VStack, ZStack, useEffect, useObservable, useState } from "scripting"
import { C } from "../theme"
import { StackScope } from "./kit"
import { PickupTab } from "./PickupTab"
import { ParcelsTab } from "./ParcelsTab"
import { SettingsTab } from "./SettingsTab"
import { RouteHost, PackageDetailPage } from "./sheets"
import { syncPickupActivity } from "./live"
import { ToastHost } from "./toast"
import {
  applyWidgetPicked, getPickups, getSettings, sourceReady, syncFromSource, markWidgetSynced, widgetLastSync,
  type Pickup,
} from "../store"

function exitScript() { Script.exit() }

/** 同步互斥：模块级，避免闭包里的旧 state 让并发同步互相看不见 */
let syncing = false

export type Modal = { kind: string; props?: any }
// 页面路由：栈式。二级页里再 open() 就是压栈（三级页），返回时弹栈回到上一页。
export type Route = { kind: string; props?: any; tab: number; back?: Route | null }

export default function App({ initialTab, forceDark, pickupUuid }: { initialTab?: number; forceDark?: boolean; pickupUuid?: string } = {}) {
  const params = (Script.queryParameters ?? {}) as Record<string, any>
  // 外观固定跟随系统；forceDark 仅用于调试预览
  if (forceDark != null) (globalThis as any).__ccForceDark = forceDark
  const [tab, setTab] = useState(() => {
    if (initialTab != null && isFinite(initialTab) && initialTab >= 0 && initialTab <= 2) return initialTab
    const t = Number(params.tab)
    return isFinite(t) && t >= 0 && t <= 2 ? t : 0
  })
  const [revision, setRevision] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const scheme: "dark" | "light" | undefined = forceDark != null ? (forceDark ? "dark" : "light") : undefined
  ;(globalThis as any).__ccScheme = scheme

  // 从小组件某一行点进来（URL 带 uuid）直接打开那条详情
  const entryUuid = pickupUuid ? String(pickupUuid) : (params.uuid ? String(params.uuid) : "")
  const entryAct = String(params.act ?? "")
  const [route, setRoute] = useState<Route>(() => {
    if (entryAct !== "pick" && entryUuid && getPickups().some(p => p.uuid === entryUuid)) {
      return { kind: "detail", props: { uuid: entryUuid }, tab: 0 }
    }
    return { kind: "none", tab: 0 }
  })
  const [sheet, setSheet] = useState<Modal>({ kind: "none" })
  const [sheetNonce, setSheetNonce] = useState(0)
  const [_, setSchemeTick] = useState(0)

  /** 从数据源同步一次；成功后记同步时间并触发重绘 */
  const refresh = async (manual = false) => {
    if (syncing) return
    // 自动刷新最短间隔 30 秒：启动预同步 / 定时器 / revision 触发都汇到这里，靠节流去重
    if (!manual && Date.now() - (widgetLastSync() || 0) < 30_000) return
    if (!sourceReady()) {
      if (manual) { /* 设置页里看提示 */ }
      return
    }
    syncing = true
    setRefreshing(true)
    try {
      await syncFromSource()
      markWidgetSynced()
    } catch {
      if (manual) {
        try { Dialog.alert({ title: "同步失败", message: "无法获取包裹数据，请检查淘宝 Cookie 是否有效（设置 → 淘宝登录）。", buttonLabel: "好" }) } catch { }
      }
    } finally {
      syncing = false
      setRefreshing(false)
      setRevision(r => r + 1)
    }
  }

  useEffect(() => {
    // 桌面小组件点圈的操作先合进列表
    applyWidgetPicked()
    // 小组件带 uuid 进来时已经在初始 route 里推了详情，这里只处理 act=pick
    if (entryAct === "pick" && entryUuid && getPickups().some(p => p.uuid === entryUuid)) {
      setRevision(r => r + 1)
    }
    // 启动即同步
    void refresh()
    // 挂在前台时每 5 分钟自动同步一次：不用手动点同步，开着就有新数据
    const timer = setInterval(() => { void refresh() }, 5 * 60_000)
    // 回前台：合组件操作 + 同步一次
    let offResume: (() => void) | undefined
    try {
      offResume = Script.onResume((e: any) => {
        applyWidgetPicked()
        const q: Record<string, any> = (e && e.queryParameters) || {}
        const nUuid = (() => {
          try {
            const v = (Script as any).notificationInfo?.userInfo?.uuid
            return typeof v === "string" ? v : ""
          } catch { return "" }
        })()
        const u = q.uuid ? String(q.uuid) : (nUuid || "")
        if (q.act === "pick" && u) {
          setRevision(r => r + 1)
          return
        }
        if (u && getPickups().some(p => p.uuid === u)) {
          setRoute({ kind: "detail", props: { uuid: u }, tab: 0 })
        }
        void refresh()
        setRevision(r => r + 1)
      })
    } catch { }
    let offScheme: (() => void) | undefined
    try {
      const off = (AppEvents as any).colorScheme?.addListener?.(() => setSchemeTick(n => n + 1))
      offScheme = typeof off === "function" ? off : undefined
    } catch { }
    return () => {
      try { clearInterval(timer as any) } catch { }
      try { offResume?.() } catch { }
      try { offScheme?.() } catch { }
    }
  }, [])

  const bump = () => {
    setRevision(r => r + 1)
  }
  // index.tsx 的定时器 / 回前台同步完成后用它触发重绘
  ;(globalThis as any).__cnBump = bump

  // 数据变更后同步灵动岛
  useEffect(() => { syncPickupActivity() }, [revision])
  // 每次 revision 变化（含挂载）自动同步一次：不依赖空 deps 的 effect，
  // 节流保证不会因 bump 循环而反复拉网
  useEffect(() => { void refresh() }, [revision])

  const closeSheet = () => setSheet({ kind: "none" })
  const openSheet = (kind: string, props?: any) => { setSheetNonce(n => n + 1); setSheet({ kind, props }) }
  const closeRoute = () => setRoute(r => {
    const back = r.back
    return back ? { ...back, tab: r.tab } : { ...r, kind: "none" }
  })
  const open = (kind: string, props?: any) => setRoute(cur => ({ kind, props, tab, back: cur.kind !== "none" ? cur : null }))
  const sel = useObservable<number>(tab)
  useEffect(() => sel.subscribe((v: number) => {
    setTab(v)
    setRoute({ kind: "none", tab: v })
  }), [])

  const pickupPage = (
    <PickupTab revision={revision}
      onEdit={(p: Pickup) => { setSheetNonce(n => n + 1); setSheet({ kind: "detail", props: { uuid: p.uuid } }) }}
      onExit={exitScript}
      onChanged={bump}
      onRefresh={() => void refresh(true)}
      refreshing={refreshing} />
  )
  const editPickup = (p: Pickup) => {
    setSheetNonce(n => n + 1)
    setSheet({ kind: "detail", props: { uuid: p.uuid } })
  }
  const parcelsPage = (
    <ParcelsTab revision={revision}
      onEdit={editPickup}
      onExit={exitScript}
      onChanged={bump}
      onRefresh={() => void refresh(true)} />
  )
  const settingsPage = <SettingsTab revision={revision} onOpen={(p: string) => open(p)} onExit={exitScript} onChanged={bump} />

  function stack(index: number, content: any) {
    const presented = route.kind !== "none" && route.tab === index
    return (
      <NavigationStack toolbarBackgroundVisibility={{ visibility: "hidden", bars: ["navigationBar"] }}>
        <VStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
          background={C.bg}
          toolbarBackground={{ style: C.bg, bars: ["tabBar"] }}
          navigationDestination={{
            isPresented: presented,
            onChanged: (v: boolean) => { if (!v && route.tab === index) closeRoute() },
            content: (
              <StackScope>
                <RouteHost route={route} close={closeRoute} bump={bump} revision={revision}
                  open={open} openSheet={openSheet} />
              </StackScope>
            ),
          }}>
          {content}
        </VStack>
      </NavigationStack>
    )
  }

  return (
    <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
      <VStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }} background={C.bg} ignoresSafeArea />
      <VStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
      background={C.bg}
      preferredColorScheme={scheme}
      sheet={{
        isPresented: sheet.kind !== "none",
        onChanged: v => { if (!v) closeSheet() },
        content: (
          <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
          {sheet.kind === "detail"
          ? (() => {
              const pkg = getPickups().find(x => x.uuid === sheet.props?.uuid)
              return pkg
                ? <PackageDetailPage key={`pd-${sheetNonce}`} pkg={pkg} standalone close={closeSheet} onChanged={bump} />
                : <VStack />
            })()
          : <VStack />}
          <ToastHost />
          </ZStack>
        ),
      }}>
      <TabView selection={sel} tabBarMinimizeBehavior="never" tint={C.accent as any}
        background={C.bg}
        toolbarBackground={{ style: C.bg, bars: ["tabBar"] }}>
        <Tab title="取件" systemImage="shippingbox" value={0}>{stack(0, pickupPage)}</Tab>
        <Tab title="包裹" systemImage="archivebox" value={1}>{stack(1, parcelsPage)}</Tab>
        <Tab title="设置" systemImage="gearshape" value={2}>{stack(2, settingsPage)}</Tab>
      </TabView>
      </VStack>
      <ToastHost />
    </ZStack>
  )
}
