// 二级页面：原生 Form/List。设置类页面 push（保留 Tab 与返回），详情用 sheet。
import {
  Button, DragGesture, HStack, Image, Picker, ScrollView, Slider, Spacer, Text, TextField, Toggle, VStack, ZStack,
  useEffect, useState, LiveActivity, Widget, RoundedRectangle,
} from "scripting"
import { C, CAPSULE, RR, alpha, companyName, schemeOverride } from "../theme"
import { AvatarView, Field, Icon, IconTile, Row, Section, SubPage, SubPageScroll, Screen, RoundButton } from "./kit"
import { CompanyLogo, PickupRow, pickupCompanyLabel } from "./PickupRow"
import { notify } from "./notify"
import { WidgetBody, type WidgetFamilyKey } from "./widgetViews"
import { buildWidgetVM, widgetSeenAt } from "../widgetData"
import { resetLiveExpiry } from "./live"
import { testSource, pullCookieFromLoon, importCookieHeader } from "../source"
import { isAwaitingPickup, isTransitPkg } from "../utils/model"
import {
  getPickups, getSettings, saveSettings, setPickupStatus, deletePickup, LIVE_EXPIRY_OPTIONS,
  getStationMap, saveStationMapping, removeStationMapping, sourceReady,
  type Pickup,
} from "../store"

type Closer = () => void
type Opener = (kind: string, props?: any) => void

/* ---------------- 头像（小组件左上角） ---------------- */

/** 可选的系统卡通表情（直接用 Apple emoji 渲染，观感与系统头像一致） */
const AVATAR_EMOJIS = [
  "🐱", "🐶", "🐼", "🦊",
  "🐷", "🐙", "🦄", "🐸",
  "🐲", "🧑‍💻", "👩‍🦰", "🧔",
  "👵", "👶", "🧑‍🎤", "🧕",
  "👻", "🤖",
]

const AVATAR_CELL = 46
/** 拖拽起点（同时只会开一个裁剪页，放模块级避开闭包陈旧值） */
let cropBase = { x: 0, y: 0 }

/** 头像裁剪：拖动/缩放选显示区域，保存为方形 PNG。 */
export function AvatarCropSheet({ img, onCancel, onDone }: { img: any; onCancel: () => void; onDone: (cropped: any) => void }) {
  const [zoom, setZoom] = useState(1)
  const [off, setOff] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)

  const W = Device.screen.width - 40
  const CS = Math.min(200, Math.round(W * 0.55))
  const canvasH = 360

  // 1× 时整张图按 fit 铺进画布（能看到剩余部分），但保证至少盖满圆圈
  const baseS = Math.max(
    Math.min(W / img.width, canvasH / img.height),
    Math.max(CS / img.width, CS / img.height),
  )
  const s = baseS * zoom
  const iw = img.width * s
  const ih = img.height * s
  const maxX = Math.max(0, (iw - CS) / 2)
  const maxY = Math.max(0, (ih - CS) / 2)
  const offX = Math.max(-maxX, Math.min(maxX, off.x))
  const offY = Math.max(-maxY, Math.min(maxY, off.y))

  const dragGesture = DragGesture()
    .onChanged((v: any) => {
      if (!dragging) { cropBase = { x: offX, y: offY }; setDragging(true) }
      setOff({ x: cropBase.x + v.translation.width, y: cropBase.y + v.translation.height })
    })
    .onEnded(() => {
      setDragging(false)
      setOff({ x: Math.max(-maxX, Math.min(maxX, off.x)), y: Math.max(-maxY, Math.min(maxY, off.y)) })
    })

  function finish() {
    const size = CS / s
    const cropped = img.croppedTo({
      x: (iw / 2 - offX - CS / 2) / s,
      y: (ih / 2 - offY - CS / 2) / s,
      width: size, height: size,
    })
    if (cropped) onDone(cropped)
  }

  return (
    <SubPage title="编辑头像" onClose={onCancel} standalone save={{ title: "保存", action: finish }}>
      <Section>
        {/* 行背景直接铺黑（缩进到卡片边缘），内层固定尺寸裁切 */}
        <ZStack frame={{ width: W, height: canvasH }} clipShape={RR(0)}
          gesture={dragGesture} contentShape="rect"
          listRowInsets={{ top: 0, leading: 0, bottom: 0, trailing: 0 }}
          listRowBackground={<VStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }} background={"#000000" as any} />}>
          <Image image={img} resizable antialiased interpolation="high"
            frame={{ width: iw, height: ih }} offset={{ x: offX, y: offY }} opacity={0.35} />
          <VStack frame={{ width: CS, height: CS }} clipShape={RR(CS / 2)}>
            <Image image={img} resizable antialiased interpolation="high"
              frame={{ width: iw, height: ih }} offset={{ x: offX, y: offY }} />
          </VStack>
        </ZStack>
      </Section>
      <Section title="调整" footer="圆内拖动也可以移动位置">
        <HStack spacing={12} padding={{ vertical: 8 }} frame={{ maxWidth: "infinity" }}>
          <Text font={14} foregroundStyle={C.text} frame={{ width: 34 }}>缩放</Text>
          <Slider min={1} max={3} step={0.05} value={zoom} onChanged={setZoom} />
        </HStack>
        <HStack spacing={12} padding={{ vertical: 8 }} frame={{ maxWidth: "infinity" }}>
          <Text font={14} foregroundStyle={C.text} frame={{ width: 34 }}>左右</Text>
          <Slider min={-Math.max(1, maxX)} max={Math.max(1, maxX)} step={1}
            value={offX} onChanged={x => setOff({ x, y: offY })} />
        </HStack>
        <HStack spacing={12} padding={{ vertical: 8 }} frame={{ maxWidth: "infinity" }}>
          <Text font={14} foregroundStyle={C.text} frame={{ width: 34 }}>上下</Text>
          <Slider min={-Math.max(1, maxY)} max={Math.max(1, maxY)} step={1}
            value={offY} onChanged={y => setOff({ x: offX, y })} />
        </HStack>
      </Section>
    </SubPage>
  )
}

function AvatarCell({ on, onTap, children }: { on: boolean; onTap: () => void; children?: any }) {
  return (
    <VStack frame={{ width: AVATAR_CELL, height: AVATAR_CELL }} contentShape="rect" onTapGesture={onTap}
      background={{ style: on ? C.accent : (C.track as any), shape: RR(AVATAR_CELL / 2) }}
      clipShape={RR(AVATAR_CELL / 2)}>
      {children}
    </VStack>
  )
}

/* ---------------- 淘宝登录（Cookie） ---------------- */

function LoginPage({ close, bump }: { close: Closer; bump: Closer }) {
  const [cookie, setCookie] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState("")
  const logged = sourceReady()

  const doPull = async () => {
    setBusy(true)
    setResult("")
    try {
      const ok = await pullCookieFromLoon()
      setResult(ok
        ? "已从 Loon 获取并保存 Cookie"
        : "没拿到 Cookie：请确认 Loon 已导入插件、开启 MITM，且手机淘宝有登录")
      if (ok) bump()
    } catch (e: any) {
      setResult(`拉取失败：${e?.message ?? String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const doTest = async () => {
    setBusy(true)
    setResult("")
    try {
      const n = await testSource()
      setResult(`连接成功 · 读到 ${n} 个包裹`)
      bump()
    } catch (e: any) {
      setResult(`连接失败：${e?.message ?? String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SubPage title="淘宝登录" onClose={close}
      save={{
        title: "保存",
        disabled: !cookie.trim(),
        action: () => {
          const n = importCookieHeader(cookie)
          if (n > 0) {
            bump()
            close()
          } else {
            setResult("Cookie 格式不对：应是 \"a=b; c=d\" 形式的完整字符串")
          }
        },
      }}>
      <Section title="Cookie" footer={"推荐「从 Loon 拉取」：装好 Loon 插件后 Cookie 全自动更新，不用管登录失效。\n手动粘贴时填抓包得到的完整 Cookie 头（含 unb=、cookie2= 等字段）。"}>
        <TextField title="Cookie 字符串" prompt="unb=…; cookie2=…; lgc=…"
          value={cookie} onChanged={(v: string) => setCookie(v)} />
      </Section>
      <Section title="自动更新" footer="Loon 插件从淘宝 App 流量提取 Cookie；点此拉回最新值（需 Loon 正在运行）。">
        <Row icon="arrow.down.circle" iconBg={C.accent} iconColor={C.white}
          title={busy ? "处理中…" : "从 Loon 拉取 Cookie"}
          tint={busy ? C.secondary : C.text}
          chevron={false} onTap={busy ? undefined : () => void doPull()} />
      </Section>
      <Section title="测试" footer={result || (logged ? "当前已登录。" : "当前未登录。")}>
        <Row icon={busy ? "hourglass" : "bolt.fill"} iconBg={C.accent} iconColor={C.white}
          title={busy ? "测试中…" : "测试连接"}
          tint={busy ? C.secondary : C.text}
          chevron={false} onTap={busy ? undefined : () => void doTest()} />
      </Section>
    </SubPage>
  )
}

/* ---------------- 小组件 ---------------- */

export function WidgetPage({ close, bump }: { close: Closer; bump: Closer }) {
  const [rev, setRev] = useState(0)
  const [family, setFamily] = useState<string>("small")
  const s = getSettings()
  // 预览固定快照：进入页面时读一次，不随数据/设置变化实时重算（头像单独覆盖，见下）
  const [vm] = useState(() => buildWidgetVM())
  void rev
  const box = family === "small" ? { w: 158, h: 158 }
    : family === "medium" ? { w: 338, h: 158 } : { w: 338, h: 354 }

  // —— 头像：选中即落盘，与原版账户页同一套交互 ——
  const [mode, setMode] = useState<"none" | "emoji" | "photo">(s.avatarMode ?? "none")
  const [emoji, setEmoji] = useState(s.avatarEmoji ?? "")
  const [photo, setPhoto] = useState(s.avatarPhoto ?? "")
  const [hint, setHint] = useState("")
  /** 待裁剪的原图（非空时全屏打开裁剪页） */
  const [draft, setDraft] = useState<any>(null)

  async function pickPhoto() {
    setHint("")
    try {
      const res = await Photos.pick({ limit: 1, mode: "default" })
      const img = res && res.length > 0 ? await res[0].uiImage() : null
      if (!img) return
      // 先缩到 1400px：原图太大时拖动每帧都要重解码，会明显卡顿
      const small = img.preparingThumbnail({ width: 1400, height: 1400 }) ?? img
      setDraft(small)
    } catch {
      setHint("相册没能打开，请检查相册权限。")
    }
  }

  async function saveCropped(cropped: any) {
    const thumb = cropped.preparingThumbnail({ width: 400, height: 400 }) ?? cropped
    const data = thumb.toPNGData()
    if (!data) { setHint("图片读取失败，请重新选择。"); setDraft(null); return }
    const path = `${FileManager.documentsDirectory}/avatar-${Date.now()}.png`
    await FileManager.writeAsData(path, data)
    // 换新头像时清掉旧文件，避免目录里堆图
    if (photo && photo !== path) { try { await FileManager.remove(photo) } catch { } }
    setPhoto(path); setMode("photo"); setDraft(null)
    saveSettings({ avatarMode: "photo", avatarEmoji: emoji, avatarPhoto: path })
    bump()
  }

  /** 选完立即落盘，页面不需要保存按钮 */
  function apply(m: "none" | "emoji" | "photo", em: string, ph: string) {
    setMode(m); setEmoji(em); setPhoto(ph)
    saveSettings({ avatarMode: m, avatarEmoji: em, avatarPhoto: ph })
    bump()
  }

  const cells: any[] = [
    <AvatarCell key="none" on={mode === "none"}
      onTap={() => apply("none", emoji, photo)}>
      <Icon name="person.crop.circle.fill" size={28} color={mode === "none" ? C.secondary : C.tertiary} />
    </AvatarCell>,
    <AvatarCell key="photo" on={mode === "photo"} onTap={() => void pickPhoto()}>
      {photo && mode === "photo" ? (
        <Image filePath={photo} resizable antialiased interpolation="high"
          frame={{ width: AVATAR_CELL, height: AVATAR_CELL }} clipShape={RR(AVATAR_CELL / 2)} />
      ) : (
        <Icon name="photo.badge.plus" size={24} color={C.secondary} />
      )}
    </AvatarCell>,
    ...AVATAR_EMOJIS.map(em => (
      <AvatarCell key={em} on={mode === "emoji" && emoji === em}
        onTap={() => apply("emoji", em, photo)}>
        <Text font={Math.round(AVATAR_CELL * 0.5)}>{em}</Text>
      </AvatarCell>
    )),
  ]

  // 预览用的 VM：数据保持进入页面时的快照，头像换成当前选择（改头像即时可见）
  const previewVm = { ...vm, avatar: { mode, emoji, photo } }

  return (
    <VStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
      sheet={{
        isPresented: draft != null,
        onChanged: (v: boolean) => { if (!v) setDraft(null) },
        content: <AvatarCropSheet img={draft} onCancel={() => setDraft(null)}
          onDone={(cropped: any) => void saveCropped(cropped)} />,
      }}>
    <SubPage title="小组件" onClose={close}>
      <Section title="预览" footer="桌面右滑到底 → 编辑 → 添加小组件 → 菜鸟驿站。每次刷新自动从菜鸟接口拉最新数据。">
        <Picker label={<Text>尺寸</Text>} value={family}
          onChanged={(v: string) => setFamily(v)} pickerStyle="segmented" tint={C.secondary}>
          <Text tag="small">小号</Text>
          <Text tag="medium">中号</Text>
          <Text tag="large">大号</Text>
        </Picker>
        <VStack padding={{ vertical: 12 }} frame={{ maxWidth: "infinity", alignment: "center" }}>
          <VStack frame={{ width: box.w, height: box.h }}
            background={{ colors: ["#2C3552", "#4B3B59", "#191B23"], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } } as any}
            overlay={<RoundedRectangle cornerRadius={24} style="continuous"
              stroke={{ shapeStyle: C.separator, strokeStyle: { lineWidth: 1 } }} />}
            clipShape={RR(24)}>
            <WidgetBody vm={previewVm} size={family as WidgetFamilyKey} />
          </VStack>
        </VStack>
      </Section>

      <Section title="头像" footer={hint || "显示在小组件角落。第一个是无头像，第二个从相册选图。"}>
        <HStack spacing={14} padding={{ vertical: 4 }} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <AvatarView a={{ avatarMode: mode, avatarEmoji: emoji, avatarPhoto: photo }} size={46} />
          <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Text font={15} foregroundStyle={C.text}>
              {mode === "none" ? "未设置头像" : mode === "emoji" ? `表情 ${emoji}` : "相册图片"}
            </Text>
            <Text font={12} foregroundStyle={C.secondary}>点下方选项更换，立即生效</Text>
          </VStack>
        </HStack>
        <ScrollView axes="horizontal" scrollIndicator="never">
          <HStack spacing={10} padding={{ vertical: 6, horizontal: 2 }}>
            {cells}
          </HStack>
        </ScrollView>
      </Section>

      <Section title="显示" footer="待取件：第一行取件码，第二行驿站/快递公司。在途：第一行动态，第二行运单号。">
        <Toggle title="包含在途包裹" systemImage="truck.box" value={s.widgetShowTransit !== false}
          onChanged={(v) => { saveSettings({ widgetShowTransit: v }); setRev(r => r + 1) }} />
      </Section>

      <Section footer="小组件和取件页共用同一份数据：这边点圈已取件，取件页同步变成已取；取件页点取件，小组件这条也会立刻消失。">
        <Row icon="checkmark.circle" title="点右侧圆圈标记已取件" chevron={false} />
        <Row icon="barcode" title="有取件码时显示取件码" detail="没取件码落运单号" chevron={false} />
      </Section>
    </SubPage>
    </VStack>
  )
}

/* ---------------- 实时活动 ---------------- */

function LivePage({ close, bump }: { close: Closer; bump: Closer }) {
  const s = getSettings()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [style, setStyle] = useState(s.liveStyle)
  useEffect(() => { void LiveActivity.areActivitiesEnabled().then(setEnabled).catch(() => setEnabled(false)) }, [])
  const styles = ["液态玻璃", "纯白色", "纯黑色"]
  const expiries = LIVE_EXPIRY_OPTIONS
  const expiry = (v: string) => expiries.includes(v) ? v : "24小时"
  return (
    <SubPage title="实时活动" onClose={close}>
      <Section>
        <VStack spacing={10} padding={{ vertical: 16 }} frame={{ maxWidth: "infinity" }}>
          <Icon name={enabled === false ? "xmark.circle.fill" : "checkmark.circle.fill"} size={46} color={enabled === false ? C.red : C.green} />
          <Text font={18} fontWeight="bold" foregroundStyle={C.text}>{enabled === false ? "实时活动未授权" : "实时活动已授权"}</Text>
          <Text font={14} foregroundStyle={C.secondary} multilineTextAlignment="center">菜鸟驿站可以在灵动岛和锁屏显示取件码</Text>
        </VStack>
      </Section>
      <Section title="显示" footer="关闭后会立即结束锁屏和灵动岛上的取件码。">
        <Toggle title="在灵动岛和锁屏显示待取件" value={s.liveActivityEnabled}
          onChanged={(v) => { saveSettings({ liveActivityEnabled: v }); resetLiveExpiry(); bump() }} />
      </Section>
      <Section title="锁屏样式" footer="切换后下一条活动立即生效">
        <Picker label={<Text>样式</Text>} value={style} onChanged={(v: string) => { setStyle(v); saveSettings({ liveStyle: v as any }); bump() }} pickerStyle="menu" tint={C.secondary}>
          {styles.map(x => <Text key={x} tag={x}>{x}</Text>)}
        </Picker>
      </Section>
      <Section title="预览" footer="单条显示完整卡片，多条会压缩成取件码列表。锁屏/灵动岛上的内容随每次同步更新（打开 App 或小组件刷新）。">
        <VStack alignment="leading" spacing={10} padding={{ vertical: 6 }} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font={12} foregroundStyle={C.secondary}>当前样式：{style}</Text>
          <LivePreviewBlock style={style} />
        </VStack>
      </Section>
      <Section title="显示时长" footer="到时不自己消失；下次唤醒（打开 App 或组件刷新）时收起。收起后包裹没变化就不再显示。">
        <Picker label={<HStack spacing={10}><Icon name="shippingbox" size={16} color={C.orange} /><Text>取件码</Text></HStack>}
          value={expiry(s.liveExpiryCourier)} onChanged={(v: string) => { saveSettings({ liveExpiryCourier: v as any }); resetLiveExpiry(); bump() }} pickerStyle="menu" tint={C.secondary}>
          {expiries.map(x => <Text key={x} tag={x}>{x}</Text>)}
        </Picker>
      </Section>
    </SubPage>
  )
}

/** 模拟锁屏 + 待取卡片（设置页预览）。实时活动只显示待取，不涉及在途。 */
export function LivePreviewBlock({ style }: { style: string }) {
  return (
    <VStack spacing={10} padding={14} frame={{ maxWidth: "infinity", alignment: "leading" }}
      background={{ colors: ["#2C3552", "#4B3B59", "#191B23"], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } } as any}
      clipShape={RR(22)}>
      <Text font={10} foregroundStyle="rgba(255,255,255,0.55)">锁屏 / 灵动岛预览</Text>
      <LivePreviewCard style={style} />
    </VStack>
  )
}

function LivePreviewCard({ style }: { style: string }) {
  const white = style === "纯白色"
  const black = style === "纯黑色"
  const fg = (white ? "#111111" : "#FFFFFF") as any
  const dim = (white ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.72)") as any
  const line = (white ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.3)") as any
  // 液态玻璃：真机上是系统材质，这里用半透明白叠在模拟壁纸上。
  // 注意不能用 #RRGGBBAA 八位 hex——该格式在这里不渲染（实测空白），只能用 rgba。
  const glass: any = {
    colors: ["rgba(255,255,255,0.26)", "rgba(255,255,255,0.07)"],
    startPoint: { x: 0.1, y: 0 }, endPoint: { x: 0.9, y: 1 },
  }
  const bg: any = white ? "#FFFFFF" : black ? "#000000" : glass
  return (
    <VStack alignment="leading" spacing={7} padding={{ horizontal: 16, vertical: 14 }}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      background={bg} clipShape={RR(20)}>
      <HStack spacing={10} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <CompanyLogo code={8} size={40} />
        <VStack alignment="leading" spacing={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font={15} fontWeight="semibold" foregroundStyle={fg} lineLimit={1}>
            京东快递（示例驿站）· 3 号柜
          </Text>
          <Text font={12} foregroundStyle={dim} lineLimit={1}>
            京东物流
          </Text>
        </VStack>
      </HStack>
      <HStack spacing={4} frame={{ maxWidth: "infinity" }}>
        {Array.from({ length: 32 }, (_, i) => <VStack key={i} frame={{ width: 4, height: 1 }} background={line} />)}
      </HStack>
      <Text font={28} fontWeight="bold" foregroundStyle={fg} lineLimit={1}>8-2-3605</Text>
    </VStack>
  )
}

/* ---------------- 包裹详情 ---------------- */

/** 从列表点进来：运单号 / 取件码 / 驿站 / 状态，支持复制与标记 */
export function PackageDetailPage({ pkg, standalone, close, onChanged }: {
  pkg: Pickup
  standalone?: boolean
  close: Closer
  onChanged?: () => void
}) {
  // 识别提示带上公司名/运单号：提示里只有驿站名（映射后叫「菜鸟驿站」）会把图标带偏成菜鸟
  const hint = `${pkg.address} ${pkg.courierStationName} ${pkg.trackCompany ?? ""} ${pkg.mailNo ?? ""}`
  const label = pickupCompanyLabel(pkg.companyName, hint)
  const codeText = (pkg.code ?? "").trim()
  const pending = pkg.status === 1 && !pkg.pickedByUser
  return (
    <Screen margin={20} exitAction={close} exitTop={standalone ? 52 : 4}>
      <ScrollView navigationTitle="" navigationBarTitleDisplayMode="inline" scrollIndicator="never"
        toolbarVisibility={{ visibility: "hidden", bars: ["navigationBar"] }}>
        <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
          padding={{ top: 60, bottom: 40 }}>

          <HStack spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <CompanyLogo code={pkg.companyName} hint={hint} size={56} />
            <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
              <Text font={20} fontWeight="bold" foregroundStyle={C.text} lineLimit={1}>{label}</Text>
              <HStack spacing={6}>
                <VStack frame={{ width: 7, height: 7 }} padding={{ top: 5 }}
                  background={{ style: pending ? C.green : C.tertiary, shape: RR(4) }} />
                <Text font={13} foregroundStyle={C.secondary}>
                  {pkg.rawStatus || (pending ? "待取" : "已取")}
                </Text>
              </HStack>
            </VStack>
          </HStack>

          {(pkg.itemTitle ?? "").trim() ? (
            <Text font={15} foregroundStyle={C.text} lineLimit={2} textSelection
              padding={{ top: 12 }}>{(pkg.itemTitle ?? "").trim()}</Text>
          ) : null}

          {/* 取件码卡片：没有取件码就不占这块；码本身可长按选中复制 */}
          {codeText ? (
            <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 22 }}>
              <VStack spacing={8} alignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}
                padding={{ horizontal: 18, vertical: 18 }}
                background={{ style: C.card, shape: RR(22) }}>
                <Text font={13} foregroundStyle={C.secondary}>取件码</Text>
                <Text font={40} fontWeight="bold" foregroundStyle={C.text} lineLimit={1}
                  minScaleFactor={0.6} textSelection>
                  {codeText}
                </Text>
              </VStack>
            </VStack>
          ) : null}

          <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 14 }}>
            <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
              background={{ style: C.card, shape: RR(22) }} clipShape={RR(22)}>
              <InfoRow label="驿站" value={pkg.courierStationName || "—"} />
              <InfoSep />
              <InfoRow label="运单号" value={pkg.mailNo || "—"} />
              <InfoSep />
              <InfoRow label="快递公司" value={pkg.trackCompany || companyName(pkg.companyName)} />
              <InfoSep />
              <InfoRow label="状态" value={pkg.rawStatus || "—"} />
              {(pkg.eta ?? "").trim() ? <InfoSep /> : null}
              {(pkg.eta ?? "").trim() ? <InfoRow label="预计送达" value={(pkg.eta ?? "").trim()} /> : null}
            </VStack>
          </VStack>

          {Array.isArray(pkg.trackNodes) && pkg.trackNodes.length > 0 ? (
            <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 14 }}>
              <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
                background={{ style: C.card, shape: RR(22) }} clipShape={RR(22)}>
                <HStack frame={{ maxWidth: "infinity" }} padding={{ horizontal: 16, top: 14, bottom: 4 }}>
                  <Text font={13} foregroundStyle={C.secondary}>物流轨迹</Text>
                </HStack>
                {(pkg.trackNodes ?? []).map((n, i) => (
                  <VStack key={i} spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}>
                    <VStack spacing={3} alignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}
                      padding={{ horizontal: 16, vertical: 9 }}>
                      <Text font={12} foregroundStyle={C.tertiary}>
                        {n.status ? `${trackTimeText(n.time)} · ${n.status}` : trackTimeText(n.time)}
                      </Text>
                      <Text font={14} foregroundStyle={C.text}>{n.text}</Text>
                    </VStack>
                    {i < (pkg.trackNodes ?? []).length - 1 ? <InfoSep /> : null}
                  </VStack>
                ))}
                <VStack frame={{ height: 8 }} />
              </VStack>
            </VStack>
          ) : null}

          <VStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ top: 22 }}>
            {pkg.mailNo ? (
              <Button title="复制运单号" buttonStyle="bordered" frame={{ maxWidth: "infinity" }}
                action={() => {
                  void Pasteboard.setString(pkg.mailNo).catch(() => { })
                  notify("运单号已复制")
                }} />
            ) : null}
            <Button title={pending ? "标记已取" : "恢复待取"} buttonStyle="bordered" frame={{ maxWidth: "infinity" }}
              tint={pending ? C.accent as any : C.orange as any}
              action={() => {
                setPickupStatus(pkg.uuid, pending ? 2 : 1)
                onChanged?.()
                close()
              }} />
          </VStack>
        </VStack>
      </ScrollView>
    </Screen>
  )
}

/** 「2026-11-26 17:24:21」→「11-26 17:24」；解析不了原样返回 */
function trackTimeText(time?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(time ?? ""))
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : String(time ?? "")
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}
      padding={{ horizontal: 16, vertical: 12 }}>
      <Text font={15} foregroundStyle={C.secondary} frame={{ width: 70, alignment: "leading" }}>{label}</Text>
      <Text font={15} foregroundStyle={C.text} lineLimit={2} textSelection
        frame={{ maxWidth: "infinity", alignment: "leading" }}>{value}</Text>
    </HStack>
  )
}

function InfoSep() {
  return (
    <HStack frame={{ maxWidth: "infinity" }} padding={{ leading: 16 }}>
      <VStack frame={{ maxWidth: "infinity", height: 1 }} background={C.separator} />
    </HStack>
  )
}

/* ---------------- station 字段映射 ---------------- */

/** 原名 → 显示名的映射管理：卡片、小组件、灵动岛只显示映射后的名字 */
function StationMapPage({ close, bump }: { close: Closer; bump: Closer }) {
  const [raw, setRaw] = useState("")
  const [display, setDisplay] = useState("")
  const [, setTick] = useState(0)
  const map = getStationMap()
  const keys = Object.keys(map).sort()
  // 当前数据里出现过的 station 原值（排除已映射的），点一下填入上方
  const known = [...new Set(getPickups()
    .map(p => (p.stationRaw ?? "").trim())
    .filter(Boolean))].sort()
  const pendingRaw = known.filter(k => !(k in map))

  const add = () => {
    const k = raw.trim()
    const v = display.trim()
    if (!k || !v) return
    saveStationMapping(k, v)
    setRaw("")
    setDisplay("")
    setTick(t => t + 1)
    bump()
  }
  const remove = (k: string) => {
    void Dialog.confirm({
      title: "删除映射",
      message: `删除「${k} → ${map[k]}」后，界面上恢复显示原名「${k}」。`,
      confirmLabel: "删除",
      cancelLabel: "取消",
    }).catch(() => false).then(ok => {
      if (!ok) return
      removeStationMapping(k)
      setTick(t => t + 1)
      bump()
    })
  }

  return (
    <SubPage title="字段映射" onClose={close}>
      <Section title="驿站名（station）" footer="把接口返回的 station 原值映射成显示名。保存后立即生效：卡片、小组件、灵动岛都只显示映射后的名字。">
        <TextField title="原名称" prompt="例：某某代收点" value={raw}
          onChanged={(v: string) => setRaw(v)} />
        <TextField title="显示名称" prompt="例：菜鸟驿站" value={display}
          onChanged={(v: string) => setDisplay(v)} />
        <Row icon="plus.circle.fill" iconBg={C.accent} iconColor={C.white}
          title="添加映射"
          tint={raw.trim() && display.trim() ? C.text : C.tertiary}
          chevron={false} onTap={raw.trim() && display.trim() ? add : undefined} />
      </Section>

      <Section title="已映射" footer={keys.length ? "点右侧垃圾桶删除一条映射。" : undefined}>
        {keys.length === 0 ? (
          <Row icon="tray" title="还没有映射" chevron={false} />
        ) : keys.map(k => (
          <HStack key={k} spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}
            padding={{ vertical: 4 }}>
            <IconTile name="arrow.left.arrow.right" size={33} radius={10} bg={C.track} fg={C.text} />
            <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
              <Text font={15} foregroundStyle={C.text} lineLimit={1}>{map[k]}</Text>
              <Text font={12} foregroundStyle={C.secondary} lineLimit={1}>{`原名：${k}`}</Text>
            </VStack>
            <Button action={() => remove(k)} buttonStyle="plain">
              <Icon name="trash" size={16} color={C.red} />
            </Button>
          </HStack>
        ))}
      </Section>

      <Section title="数据里的驿站名" footer="还没映射的原名，点一下自动填入上方「原名称」。">
        {pendingRaw.length === 0 ? (
          <Row icon="checkmark.circle" title="都已映射" chevron={false} />
        ) : pendingRaw.map(k => (
          <Row key={k} icon="mappin.circle.fill" iconBg={C.orange} iconColor={C.white} title={k}
            chevron={false} onTap={() => setRaw(k)} />
        ))}
      </Section>
    </SubPage>
  )
}

/* ---------------- 所有包裹（简洁模式入口） ---------------- */

function AllPickupsPage({ close, bump, openSheet, revision }: { close: Closer; bump: Closer; openSheet: Opener; revision: number }) {
  void revision
  const [rev, setRev] = useState(0)
  type Filter = "all" | "transit" | "pending" | "done"
  const savedFilter = (Storage.get<string>("ccn.parcelsFilter") as Filter) || "all"
  const [filter, setFilter] = useState<Filter>(savedFilter)
  const applyFilter = (f: Filter) => { setFilter(f); try { Storage.set("ccn.parcelsFilter", f) } catch { } }
  const [query, setQuery] = useState("")
  const animate = (fn: () => void) => { try { void withAnimation(fn) } catch { fn() } }
  const all = getPickups().filter(p => (p.type ?? "delivery") === "delivery")
  const counts = {
    all: all.length,
    transit: all.filter(p => isTransitPkg(p)).length,
    pending: all.filter(p => isAwaitingPickup(p)).length,
    done: all.filter(p => p.status === 2).length,
  }
  const q = query.trim().toLowerCase()
  const list = all.filter(p => {
    if (filter === "transit" && !isTransitPkg(p)) return false
    if (filter === "pending" && !isAwaitingPickup(p)) return false
    if (filter === "done" && p.status !== 2) return false
    if (!q) return true
    const hay = `${p.code} ${p.mailNo} ${companyName(p.companyName)} ${p.courierStationName} ${p.rawStatus}`
    return hay.toLowerCase().includes(q)
  }).sort((a, b) => (a.status === 2 ? 1 : 0) - (b.status === 2 ? 1 : 0) || b.createdAt - a.createdAt)

  return (
    <SubPageScroll title="所有包裹" onClose={close}
      searchable={{
        placement: "navigationBarDrawerAutomaticDisplay",
        prompt: "搜索取件码、快递公司或驿站",
        value: query,
        onChanged: setQuery,
      }}>
      <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
        padding={{ horizontal: 16, top: 8, bottom: 40 }}>
        <Picker title="筛选" value={filter} onChanged={(v: string) => applyFilter(v as Filter)} pickerStyle="segmented"
          frame={{ maxWidth: "infinity", height: 48 }}>
          <Text tag="all" font={17}>全部 {counts.all}</Text>
          <Text tag="transit" font={17}>在途 {counts.transit}</Text>
          <Text tag="pending" font={17}>待取 {counts.pending}</Text>
          <Text tag="done" font={17}>已取 {counts.done}</Text>
        </Picker>

        <VStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 16 }}>
          {list.length === 0 ? (
            <VStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 60 }}>
              <Icon name="magnifyingglass" size={36} color={C.tertiary} />
              <Text font={17} foregroundStyle={C.secondary}>{q ? "没有匹配的包裹" : "暂无包裹"}</Text>
            </VStack>
          ) : list.map(p => (
            <PickupRow key={p.uuid} item={p} onTap={() => openSheet("detail", { uuid: p.uuid })}
              swipe={[
                {
                  title: p.status === 1 ? "已取" : "待取",
                  tint: p.status === 1 ? C.accent : C.orange,
                  action: () => animate(() => { setPickupStatus(p.uuid, p.status === 1 ? 2 : 1); bump(); setRev(rev + 1) }),
                },
                { title: "删除", destructive: true, action: () => animate(() => { deletePickup(p.uuid); bump(); setRev(rev + 1) }) },
              ]} />
          ))}
        </VStack>
      </VStack>
    </SubPageScroll>
  )
}

/* ---------------- 路由 ---------------- */

export function RouteHost({ route, close, bump, open, openSheet, revision }: {
  route: { kind: string; props?: any }
  close: Closer
  bump: Closer
  open: Opener
  openSheet?: Opener
  revision: number
}) {
  void open
  const k = route.kind
  const p = route.props ?? {}
  if (k === "login") return <LoginPage close={close} bump={bump} />
  if (k === "widget") return <WidgetPage close={close} bump={bump} />
  if (k === "live") return <LivePage close={close} bump={bump} />
  if (k === "stationMap") return <StationMapPage close={close} bump={bump} />
  if (k === "all") return <AllPickupsPage close={close} bump={bump} openSheet={openSheet ?? (() => { })} revision={revision} />
  if (k === "detail") {
    const pkg = getPickups().find(x => x.uuid === p.uuid)
    return pkg
      ? <PackageDetailPage pkg={pkg} close={close} onChanged={bump} />
      : <VStack />
  }
  return <VStack />
}
