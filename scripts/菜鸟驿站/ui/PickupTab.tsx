// 取件主页 —— 与包裹助手同一版式：大标题 + 待取·累计取件 / 驿站卡片 / 右下刷新。
// 数据来自菜鸟接口，按 station 字段分组。
import { HStack, ScrollView, Spacer, Text, VStack, useState } from "scripting"
import { C, RR } from "../theme"
import { BigTitle, FloatingActions, Icon, Screen, StatCard, type FloatingItem } from "./kit"
import { CompanyLogo, pickupCompanyLabel } from "./PickupRow"
import { AppBrandMark, PlatformMark } from "./platformMark"
import { sourceOf, cardTitleOf, isAwaitingPickup } from "../utils/model"
import { getPickups, pickedPackages, setPickupStatus, type Pickup } from "../store"

const hoursAgo = (ts: number) => Math.max(0, Math.floor((Date.now() - ts) / 3600000))
/** 卡片上要显示的取件码：没有或用运单号充数时返回空（由界面显示占位） */
const shownCode = (p: Pickup) => {
  const c = (p.code ?? "").trim()
  const no = (p.mailNo ?? "").replace(/[\s-]/g, "").toLowerCase()
  if (!c) return ""
  if (no && c.replace(/[\s-]/g, "").toLowerCase() === no) return ""
  return c
}
const arrivalText = (ts?: number) => {
  if (!ts) return ""
  const h = hoursAgo(ts)
  if (h < 1) return "刚送到"
  return h > 99 ? `已到站 ${Math.floor(h / 24)} 天` : `已到站 ${h} 小时`
}

/** 按驿站名分组；没有驿站信息的落「其他驿站」 */
function stationOf(p: Pickup): string {
  return (p.courierStationName ?? "").trim() || "其他驿站"
}

/** 两列一排，避免一个驿站占满整行 */
function pairRows<T>(arr: T[]): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < arr.length; i += 2) rows.push(arr.slice(i, i + 2))
  return rows
}

export function PickupTab({ revision, onEdit, onExit, onChanged, onRefresh, refreshing }: {
  revision: number
  onEdit: (p: Pickup) => void
  onExit: () => void
  onChanged: () => void
  onRefresh: () => void
  refreshing: boolean
}) {
  void revision
  const [statMode, setStatMode] = useState<"total" | "month">("total")
  const [stationLayout, setStationLayoutState] = useState<"grid" | "list">(() =>
    Storage.get<string>("ccn.stationLayout") === "list" ? "list" : "grid")
  const toggleStationLayout = () => {
    const next = stationLayout === "grid" ? "list" : "grid"
    setStationLayoutState(next)
    try { Storage.set("ccn.stationLayout", next) } catch { }
  }
  const animate = (fn: () => void) => { try { void withAnimation(fn) } catch { fn() } }

  const all = getPickups().filter(p => (p.type ?? "delivery") === "delivery")
  // 待取 = 真的能去取的（有取件码/已到站）；运输中、已揽件的不进这一页
  const pending = all.filter(p => p.status === 1 && isAwaitingPickup(p))
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const pickedList = all.filter(p => p.status === 2 || p.pickedByUser)
  const thisMonth = pickedList.filter(p => Number(p.pickedAt ?? p.arrivedAt ?? p.createdAt ?? 0) >= monthStart).length

  // 按驿站分组
  const groups = new Map<string, Pickup[]>()
  for (const p of pending) {
    const key = stationOf(p)
    const arr = groups.get(key) ?? []
    arr.push(p)
    groups.set(key, arr)
  }
  const stationGroups = [...groups.entries()].sort((a, b) => (a[0] === "其他驿站" ? 1 : 0) - (b[0] === "其他驿站" ? 1 : 0))

  // 悬浮按钮：刷新（数据全来自接口）
  const actions: FloatingItem[] = [{ symbol: "arrow.clockwise", action: onRefresh }]

  return (
    <Screen margin={20} exitAction={onExit} actions={<FloatingActions items={actions} />}>
      <ScrollView navigationTitle="" navigationBarTitleDisplayMode="inline" scrollIndicator="never"
        toolbarVisibility={{ visibility: "hidden", bars: ["navigationBar"] }}>
        <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
          padding={{ top: 4, bottom: 170 }}>

          <BigTitle title="取件" />

          <HStack spacing={12} frame={{ maxWidth: "infinity" }}>
            <StatCard icon="shippingbox.fill" label="待取" value={String(pending.length)} iconColor={C.orange} />
            <StatCard icon="shippingbox.fill"
              label={statMode === "total" ? "累计取件" : "本月取件"}
              value={String(statMode === "total" ? pickedPackages() : thisMonth)}
              iconColor={C.green} trailingIcon="arrow.left.arrow.right"
              onTap={() => setStatMode(m => (m === "total" ? "month" : "total"))} />
          </HStack>

          {stationGroups.map(([name, items]) => (
            <VStack key={name} spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 26 }}>
              <HStack spacing={6} frame={{ maxWidth: "infinity" }} padding={{ bottom: 12 }}>
                <Text font={22} fontWeight="bold" foregroundStyle={C.text} lineLimit={1} minScaleFactor={0.7}
                  layoutPriority={1} contentShape="rect">{name}</Text>
                <Text font={16} foregroundStyle={C.tertiary} layoutPriority={1}>{`(${items.length})`}</Text>
                <Spacer />
                <VStack frame={{ width: 32, height: 32, alignment: "center" }} contentShape="rect"
                  onTapGesture={() => animate(toggleStationLayout)}>
                  <Icon name={stationLayout === "grid" ? "list.bullet" : "square.grid.2x2"}
                    size={17} color={C.tertiary} />
                </VStack>
              </HStack>
              {stationLayout === "grid" ? pairRows(items).map((pair, i) => (
                <HStack key={i} spacing={10} alignment="top" frame={{ maxWidth: "infinity", alignment: "top" }}
                  padding={{ bottom: 10 }}>
                  {pair.map(p => <StationCard key={p.uuid} item={p} onTap={() => onEdit(p)}
                    onCheck={() => animate(() => { setPickupStatus(p.uuid, 2); onChanged() })} />)}
                  {pair.length === 1 ? <VStack frame={{ maxWidth: "infinity" }} /> : null}
                </HStack>
              )) : items.map(p => (
                <StationLongCard key={p.uuid} item={p} onTap={() => onEdit(p)}
                  onCheck={() => animate(() => { setPickupStatus(p.uuid, 2); onChanged() })} />
              ))}
            </VStack>
          ))}

          {stationGroups.length === 0 ? (
            <VStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 60 }}>
              <Icon name="shippingbox" size={44} color={C.tertiary} />
              <Text font={17} foregroundStyle={C.secondary}>暂无待取件</Text>
              <Text font={13} foregroundStyle={C.tertiary} multilineTextAlignment="center">
                {refreshing ? "正在同步快递信息…" : "包裹到站后会显示在这里"}
              </Text>
            </VStack>
          ) : null}

        </VStack>
      </ScrollView>
    </Screen>
  )
}

/** 驿站卡片：两列紧凑布局，只保留 logo / 状态 / 取件码 / 快递公司 */
function StationCard({ item, onTap, onCheck }: { item: Pickup; onTap: () => void; onCheck: () => void }) {
  const hint = `${item.address} ${item.courierStationName} ${item.smsContent} ${item.trackCompany}`
  const label = pickupCompanyLabel(item.companyName, hint)
  const pending = item.status === 1
  const codeText = shownCode(item)
  const stateText = pending ? "待取" : "已取"
  return (
    <VStack spacing={7} alignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}
      padding={{ horizontal: 12, vertical: 11 }}
      background={{ style: C.card, shape: RR(20) }}
      onTapGesture={onTap} contentShape="rect">
      <HStack spacing={6} frame={{ maxWidth: "infinity" }}>
        <CompanyLogo code={item.companyName} hint={hint} size={32} />
        <HStack frame={{ maxWidth: "infinity" }} />
        <HStack spacing={4}>
          <VStack frame={{ width: 7, height: 7 }}
            background={{ style: pending ? C.green : C.tertiary, shape: RR(4) }} />
          <Text font={13} foregroundStyle={pending ? C.text : C.secondary}>{stateText}</Text>
        </HStack>
        <VStack frame={{ width: 26, height: 26, alignment: "center" }} contentShape="rect" onTapGesture={onCheck}>
          <VStack frame={{ width: 18, height: 18, alignment: "center" }}
            background={{ style: C.separator, shape: RR(9) }}>
            <VStack frame={{ width: 14, height: 14 }} background={{ style: C.card, shape: RR(7) }} />
          </VStack>
        </VStack>
      </HStack>
      <Text font={codeText ? 20 : 15} fontWeight="bold" lineLimit={1} minScaleFactor={0.65}
        foregroundStyle={codeText ? C.text : C.tertiary}>
        {codeText || "暂无取件码"}
      </Text>
      <HStack spacing={6} frame={{ maxWidth: "infinity" }}>
        <AppBrandMark app={item.srcApp} size={12} />
        <PlatformMark source={sourceOf(item)} size={12} />
        <Text font={12} foregroundStyle={C.secondary} lineLimit={1}
          frame={{ maxWidth: "infinity", alignment: "leading" }}>{cardTitleOf(item, label)}</Text>
        {pending ? (
          <Text font={11} lineLimit={1} minScaleFactor={0.7} layoutPriority={1}
            foregroundStyle={hoursAgo(item.createdAt) >= 24 ? C.orange : C.secondary}>
            {arrivalText(item.arrivedAt ?? item.createdAt)}
          </Text>
        ) : null}
      </HStack>
    </VStack>
  )
}

/** 长条驿站卡片：切到列表模式时显示地址与到站天数 */
function StationLongCard({ item, onTap, onCheck }: { item: Pickup; onTap: () => void; onCheck: () => void }) {
  const hint = `${item.address} ${item.courierStationName} ${item.smsContent} ${item.trackCompany}`
  const label = pickupCompanyLabel(item.companyName, hint)
  const pending = item.status === 1
  const codeText = shownCode(item)
  const stateText = pending ? "待取" : "已取"
  const subtitle = cardTitleOf(item, label)
  return (
    <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ bottom: 10 }}
      onTapGesture={onTap} contentShape="rect">
      <HStack spacing={12} frame={{ maxWidth: "infinity" }} padding={{ horizontal: 12, vertical: 12 }}
        background={{ style: C.card, shape: RR(22) }}>
        <CompanyLogo code={item.companyName} hint={hint} size={48} />
        <VStack spacing={3} alignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font={codeText ? 20 : 15} fontWeight="bold" lineLimit={1} minScaleFactor={0.7}
            foregroundStyle={codeText ? C.text : C.tertiary}>
            {codeText || "暂无取件码"}
          </Text>
          <HStack spacing={5} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <AppBrandMark app={item.srcApp} size={12} />
            <PlatformMark source={sourceOf(item)} size={12} />
            <Text font={13} foregroundStyle={C.secondary} lineLimit={1}>{subtitle}</Text>
          </HStack>
          {pending ? (
            <Text font={13} lineLimit={1}
              foregroundStyle={hoursAgo(item.createdAt) >= 24 ? C.orange : C.secondary}>
              {arrivalText(item.arrivedAt ?? item.createdAt)}
            </Text>
          ) : null}
        </VStack>
        <HStack spacing={7}>
          <HStack spacing={4}>
            <VStack frame={{ width: 7, height: 7 }}
              background={{ style: pending ? C.green : C.tertiary, shape: RR(4) }} />
            <Text font={14} foregroundStyle={pending ? C.text : C.secondary}>{stateText}</Text>
          </HStack>
          <VStack frame={{ width: 28, height: 28, alignment: "center" }} contentShape="rect" onTapGesture={onCheck}>
            <VStack frame={{ width: 20, height: 20, alignment: "center" }} background={{ style: C.separator, shape: RR(10) }}>
              <VStack frame={{ width: 16, height: 16 }} background={{ style: C.card, shape: RR(8) }} />
            </VStack>
          </VStack>
        </HStack>
      </HStack>
    </VStack>
  )
}
