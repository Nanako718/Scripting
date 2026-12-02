// 包裹页 —— 搜索 + 全部/在途/待取/已取筛选 + 列表；右下悬浮刷新。
import { Button, HStack, Picker, ScrollView, Text, TextField, VStack, useState } from "scripting"
import { C, CAPSULE, companyName } from "../theme"
import { FloatingActions, Icon, BigTitle, Screen } from "./kit"
import { PickupRow } from "./PickupRow"
import { deletePickup, getPickups, setPickupStatus, type Pickup } from "../store"
import { isAwaitingPickup, isTransitPkg, cardTitleOf } from "../utils/model"

export function ParcelsTab({ revision, onEdit, onExit, onChanged, onRefresh }: {
  revision: number
  onEdit: (p: Pickup) => void
  onExit: () => void
  onChanged: () => void
  onRefresh: () => void
}) {
  void revision
  // 筛选记忆：跨启动保存在 Storage
  type Filter = "all" | "transit" | "pending" | "done"
  const savedFilter = (Storage.get<string>("ccn.parcelsFilter") as Filter) || "all"
  const [filter, setFilter] = useState<Filter>(savedFilter)
  const applyFilter = (f: Filter) => { setFilter(f); try { Storage.set("ccn.parcelsFilter", f) } catch { } }
  const [query, setQuery] = useState("")
  const [searchOpen, setSearchOpen] = useState(false)
  const showSearch = searchOpen || !!query
  const animate = (fn: () => void) => fn()
  const all = getPickups().filter(p => (p.type ?? "delivery") === "delivery")
  const q = query.trim().toLowerCase()
  const matches = (p: Pickup) => {
    if (!q) return true
    const hay = [p.code, ...(p.codes ?? []), p.mailNo, companyName(p.companyName), p.trackCompany,
      p.address, p.courierStationName, p.stationRaw, p.rawStatus, p.trackLatest, cardTitleOf(p, ""),
      p.itemTitle, p.userTitle, p.notes].filter(Boolean).join(" ")
    return hay.toLowerCase().includes(q)
  }
  const found = all.filter(matches)
  const counts = {
    all: found.length,
    transit: found.filter(p => isTransitPkg(p)).length,
    pending: found.filter(p => isAwaitingPickup(p)).length,
    done: found.filter(p => p.status === 2 || p.pickedByUser).length,
  }
  const list = found.filter(p => {
    if (filter === "transit" && !isTransitPkg(p)) return false
    if (filter === "pending" && !isAwaitingPickup(p)) return false
    if (filter === "done" && p.status !== 2 && !p.pickedByUser) return false
    return true
  }).sort((a, b) => (a.status === 2 ? 1 : 0) - (b.status === 2 ? 1 : 0) || b.createdAt - a.createdAt)

  // 系统原生分段控件：每段标签固定宽度，数字变化不引起段宽横跳
  const SEGS: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "全部", count: counts.all },
    { key: "transit", label: "在途", count: counts.transit },
    { key: "pending", label: "待取", count: counts.pending },
    { key: "done", label: "已取", count: counts.done },
  ]
  const filterBar = (
    <VStack alignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 10 }}>
      <Picker title="筛选" value={filter as string} onChanged={(v: string) => applyFilter(v as Filter)}
        pickerStyle="segmented">
        {SEGS.map(s => (
          <Text key={s.key} tag={s.key} font={14} monospacedDigit
            contentTransition="numericText"
            animation={{ animation: Animation.snappy({ duration: 0.32 }), value: s.count }}
          >{`${s.label} ${s.count}`}</Text>
        ))}
      </Picker>
    </VStack>
  )

  const searchBar = (
    <HStack spacing={8} frame={{ maxWidth: "infinity" }}
      padding={{ horizontal: 16, vertical: 13 }}
      background={{ style: C.searchField, shape: CAPSULE }}>
      <Icon name="magnifyingglass" size={18} color={C.text} />
      <TextField title="搜索运单号、取件码或驿站" value={query}
        onChanged={(v: string) => { setQuery(v); if (v) setSearchOpen(true) }} />
      <Button action={() => { setQuery(""); setSearchOpen(false) }}>
        <Icon name="xmark.circle.fill" size={16} color={C.tertiary} />
      </Button>
    </HStack>
  )

  return (
    <Screen margin={20} exitAction={onExit} actions={<FloatingActions items={[{ symbol: "arrow.clockwise", action: onRefresh }]} />}>
      <ScrollView navigationTitle="" navigationBarTitleDisplayMode="inline" scrollIndicator="never"
        toolbarVisibility={{ visibility: "hidden", bars: ["navigationBar"] }}
        scrollDismissesKeyboard="interactively"
        onScrollPhaseChange={(_old, phase, context) => {
          // 只在顶部继续下拉、且松手后展开；普通纵向滚动和卡片横滑不拦截。
          if (phase !== "tracking" && phase !== "interacting") {
            const g: any = context.geometry
            const top = Number(g.contentOffset?.y ?? 0) + Number(g.contentInsets?.top ?? 0)
            if (top < -64) setSearchOpen(true)
          }
        }}>
        <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
          padding={{ top: 4 }}>
          <BigTitle title="包裹" />
          <Text font={15} foregroundStyle={C.secondary}>{`${counts.pending} 件待取 · ${counts.all} 个包裹`}</Text>
        {showSearch ? <VStack padding={{ top: 12 }}>{searchBar}</VStack> : null}
        {filterBar}
        <VStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top: 16, bottom: 170 }}>
          {list.length === 0 ? (
            <VStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 60 }}>
              <Icon name="shippingbox" size={44} color={C.tertiary} />
              <Text font={17} foregroundStyle={C.secondary}>{q ? "没有匹配的包裹" : "暂无包裹"}</Text>
              {!q ? <Text font={13} foregroundStyle={C.tertiary} multilineTextAlignment="center">在设置里登录淘宝 Cookie 后自动同步</Text> : null}
            </VStack>
          ) : list.map(p => (
            <PickupRow key={p.uuid} item={p} onTap={() => onEdit(p)}
              swipe={[
                {
                  title: p.status === 1 ? "已取" : "待取",
                  tint: p.status === 1 ? C.accent : C.orange,
                  action: () => animate(() => { setPickupStatus(p.uuid, p.status === 1 ? 2 : 1); onChanged() }),
                },
                { title: "删除", destructive: true, action: () => animate(() => { deletePickup(p.uuid); onChanged() }) },
              ]} />
          ))}
        </VStack>
        </VStack>
      </ScrollView>
    </Screen>
  )
}
