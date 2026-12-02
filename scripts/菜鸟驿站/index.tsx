// 菜鸟驿站入口：自适应深/浅色，数据来自淘宝 Cookie 直连菜鸟接口（Loon 自动提取 Cookie）。
// 时序与 SGCC 同款：先取数、再开界面——打开就是最新数据，不需要手动点刷新。
import { Navigation, Script } from "scripting"
import App from "./ui/App"
import { applyWidgetPicked, sourceReady, syncFromSource, markWidgetSynced } from "./store"

/** 点通知进来时，包裹 uuid 在 Script.notificationInfo.userInfo 里（不是 queryParameters） */
function notifUuid(): string | undefined {
  try {
    const ui: any = (Script as any).notificationInfo?.userInfo
    const u = ui?.uuid
    return typeof u === "string" && u ? u : undefined
  } catch { return undefined }
}

/** 同步一次；失败静默（本地缓存兜底，界面上还能手动刷） */
async function tick(): Promise<void> {
  try {
    if (sourceReady()) {
      await syncFromSource(5000)
      markWidgetSynced()
    }
  } catch { }
  // 通知界面重绘（App 挂载时注册 __cnBump）
  try { (globalThis as any).__cnBump?.() } catch { }
}

async function run() {
  try {
    // 小组件上点的「已取」先合进列表，再进界面
    applyWidgetPicked()
    // 打开界面前先同步（SGCC 同款）：进 App 就是新数据
    await tick()

    // 界面开着期间：回前台同步一次、每 5 分钟自动同步一次——都挂在 run() 上，
    // 不依赖组件 useEffect 的时序
    try { Script.onResume(() => { void tick() }) } catch { }
    const timer = setInterval(() => { void tick() }, 5 * 60_000)

    // 外观固定：跟随系统深浅色 + iOS 蓝主题（theme.ts 的 accent 已内置，无需注入）
    const qp: any = Script.queryParameters ?? {}
    const entryUuid = notifUuid() ?? (typeof qp.uuid === "string" ? qp.uuid : undefined)
    await Navigation.present({
      element: <App pickupUuid={entryUuid} />,
      modalPresentationStyle: "fullScreen",
    })
    try { clearInterval(timer as any) } catch { }
  } catch (e) {
    try { Storage.set("ccn_last_error", String(e)) } catch { }
  } finally {
    // 右上角 X 已直接调用 Script.exit()；present 被关闭时这里兜底，避免实例泄漏
    Script.exit()
  }
}

void run()
