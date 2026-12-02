// 设置页 —— 与包裹助手同一版式：自定义卡片 + 彩色图标块。
// 这里是数据源配置的主入口：淘宝登录 Cookie（Loon 自动提取 / 手动粘贴）。
import { HStack, ScrollView, Text, VStack, useState } from "scripting"
import { C, RR } from "../theme"
import { BigTitle, Icon, IconTile, Screen } from "./kit"
import { clearPickedHistory, pickedInList, pickedPackages, sourceReady } from "../store"
import { cookieCount } from "../source"

const ORANGE = "#F0A03C" as any
const BLUE = "#2F7BF6" as any
const CYAN = "#35C7E8" as any
const GRAY = "#8E8E93" as any
const GREEN = "#34A853" as any
const GAP = 26

export function SettingsTab({ revision, onOpen, onExit, onChanged }: {
  revision: number; onOpen: (p: string) => void; onExit: () => void; onChanged?: () => void
}) {
  void revision
  const ready = sourceReady()
  const sub = ready
    ? `已登录 · ${cookieCount()} 项 Cookie，点此管理`
    : "未登录：点此从 Loon 拉取或粘贴 Cookie"
  // 缓存清理后强制重渲染
  const [, setTick] = useState(0)

  return (
    <Screen margin={20} exitAction={onExit}>
      <ScrollView navigationTitle="" navigationBarTitleDisplayMode="inline" scrollIndicator="never"
        toolbarVisibility={{ visibility: "hidden", bars: ["navigationBar"] }}>
        <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
          padding={{ top: 4, bottom: 40 }}>

          <BigTitle title="设置" />

          {/* 数据源入口：点这张卡管理淘宝登录 Cookie */}
          <Card>
            <VStack frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: C.card, shape: RR(0) }}
              onTapGesture={() => onOpen("login")} contentShape="rect">
              <HStack spacing={12} padding={{ horizontal: 16, vertical: 14 }} frame={{ maxWidth: "infinity", alignment: "leading" }}>
                <IconTile name="key.fill" size={56} radius={16} bg={ready ? GREEN : ORANGE} fg={C.white} />
                <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
                  <Text font={17} fontWeight="medium" foregroundStyle={C.text}>淘宝登录（Cookie）</Text>
                  <Text font={12} foregroundStyle={C.secondary}>{sub}</Text>
                </VStack>
                <Icon name="chevron.right" size={13} color={C.tertiary} />
              </HStack>
            </VStack>
          </Card>

          <Card top={GAP}>
            <NavRow icon="arrow.left.arrow.right" color={GREEN} title="字段映射" onTap={() => onOpen("stationMap")} />
            <Sep />
            <NavRow icon="widget.small" color={CYAN} title="小组件" onTap={() => onOpen("widget")} />
            <Sep />
            <NavRow icon="rectangle.portrait" color={BLUE} title="实时活动（灵动岛）" onTap={() => onOpen("live")}
              child={<LiveIslandGlyph />} />
          </Card>

          <Card top={GAP}>
            <NavRow icon="trash.fill" color={GRAY} title="清除已取历史"
              value={pickedInList() > 0 ? `${pickedInList()} 件` : "已清空"}
              onTap={() => {
                const n = pickedInList()
                const stat = pickedPackages()
                if (n <= 0 && stat <= 0) {
                  void Dialog.alert({ title: "清除已取历史", message: "没有可清理的内容。", buttonLabel: "好" }).catch(() => { })
                  return
                }
                void Dialog.confirm({
                  title: "清除已取历史",
                  message: n > 0
                    ? `将删除全部 ${n} 条已取记录，并把「累计取件」清零。待取与在途的包裹不受影响。`
                    : `列表里没有已取记录，但「累计取件」还记着 ${stat}，将把它清零。`,
                  confirmLabel: "清理",
                  cancelLabel: "取消",
                }).catch(() => false).then(ok => {
                  if (!ok) return
                  const removed = clearPickedHistory()
                  setTick(t => t + 1)
                  onChanged?.()
                  try {
                    Dialog.alert({
                      title: "已清理",
                      message: removed > 0
                        ? `删除了 ${removed} 条已取记录，「累计取件」已清零。`
                        : "「累计取件」已清零。",
                      buttonLabel: "好",
                    })
                  } catch { }
                })
              }} />
          </Card>

          <VStack spacing={4} frame={{ maxWidth: "infinity" }} padding={{ top: 28 }}>
            <Text font={12} foregroundStyle={C.tertiary}>菜鸟驿站 · 淘宝 Cookie 直连菜鸟接口</Text>
          </VStack>
        </VStack>
      </ScrollView>
    </Screen>
  )
}

function Card({ children, top = 0 }: { children: any; top?: number }) {
  return (
    <VStack frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ top }}>
      <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }}
        background={{ style: C.card, shape: RR(22) }} clipShape={RR(22)}>
        {children}
      </VStack>
    </VStack>
  )
}

function Sep() {
  return (
    <VStack spacing={0} frame={{ maxWidth: "infinity" }} padding={{ leading: 58 }}>
      <VStack frame={{ maxWidth: "infinity", height: 1 }} background={C.separator} />
    </VStack>
  )
}

function NavRow({ icon, color, title, value, onTap, child }: {
  icon: string; color: any; title: string; value?: string; onTap: () => void; child?: any
}) {
  return (
    <VStack frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: C.card, shape: RR(0) }}
      onTapGesture={onTap} contentShape="rect">
      <HStack spacing={12} frame={{ maxWidth: "infinity", height: 48, alignment: "leading" }} padding={{ horizontal: 16 }}>
        {child ? (
          <VStack frame={{ width: 30, height: 30 }} background={{ style: color, shape: RR(9) }}>{child}</VStack>
        ) : (
          <IconTile name={icon} bg={color} fg={C.white} size={30} radius={9} />
        )}
        <Text font={15} foregroundStyle={C.text} frame={{ maxWidth: "infinity", alignment: "leading" }}>{title}</Text>
        {value ? <Text font={14} foregroundStyle={C.secondary}>{value}</Text> : null}
        <Icon name="chevron.right" size={12} color={C.tertiary} />
      </HStack>
    </VStack>
  )
}

function LiveIslandGlyph() {
  return <Icon name="iphone.gen3" size={17} color={C.white} />
}
