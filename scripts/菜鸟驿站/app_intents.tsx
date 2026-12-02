// 小组件的交互意图：点圆圈把包裹标记为已取件。
// 注意：intent 必须注册在 app_intents.tsx（专用入口）桌面扩展才会发现它；
// widget.tsx 里注册的 intent 点击不会触发。
import { AppIntentManager, AppIntentProtocol } from "scripting"
import { writeJsonFile, readJsonFile, appendOperation } from "./utils/sharedJson"

export const WidgetMarkPickedIntent = AppIntentManager.register({
  name: "WidgetMarkPicked",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: { uuid: string }) => {
    if (!uuid) return
    const T0 = Date.now()
    const log = (msg: string) => {
      try {
        const pf = `${FileManager.appGroupDocumentsDirectory}/ccn/intent.log`
        const prev = FileManager.existsSync(pf) ? FileManager.readAsStringSync(pf) : ""
        const line = `${new Date().toISOString()} ${uuid} ${msg}\n`
        FileManager.writeAsStringSync(pf, (line + prev).split("\n").slice(0, 40).join("\n"))
      } catch { }
    }
    log("start")
    // 取件标记册（以物流单号为键）：点过「已取」就记账——
    // 哪怕接口还报待取件、哪怕本地列表还没有这条，都显示已取。
    try {
      const mf = `${FileManager.appGroupDocumentsDirectory}/ccn/pickedMarks.json`
      const marks = readJsonFile<Record<string, number>>(mf, {})
      marks[uuid] = Date.now()
      writeJsonFile(mf, marks)
    } catch { }
    // 共享快照：桌面组件下一次重建直接按已取出图
    try {
      const file = `${FileManager.appGroupDocumentsDirectory}/ccn/widget.json`
      if (FileManager.existsSync(file)) {
        const snap = JSON.parse(FileManager.readAsStringSync(file) || "{}")
        if (Array.isArray(snap.pickups)) {
          snap.pickups = snap.pickups.map((p: any) =>
            p.uuid === uuid ? { ...p, status: 2, pickedByUser: true, pickedAt: Date.now() } : p)
          snap.at = Date.now()
          snap.lastSync = Date.now()
          // 本次是本地操作触发的重建：5 分钟内不跑联网同步
          snap.quietUntil = Date.now() + 5 * 60 * 1000
          writeJsonFile(file, snap)
        }
      }
    } catch { }
    // 操作事件单文件：App 启动/回前台时消费（store.applyWidgetPicked）
    try {
      const dir = `${FileManager.appGroupDocumentsDirectory}/ccn/ops/picked`
      if (!FileManager.existsSync(dir)) FileManager.createDirectorySync(dir, true)
      appendOperation(dir, { uuid, at: Date.now() })
    } catch { }
    // intent 执行完系统会自己刷新组件；手动 reloadAll 会卡住按压动画（实测），不再手动刷。
    log(`done ${Date.now() - T0}ms`)
  },
})
