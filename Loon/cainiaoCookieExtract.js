// 菜鸟驿站 Cookie 提取（Loon http-request 脚本）
// 从淘宝 App 流量的请求头里提取 Cookie 暂存；脚本端通过 cainiaoCookieServe.js 拉取。
// 只在 Cookie 含登录标记（unb=）且与上次不同时才更新，避免无意义写入。
const KEY = "cainiao_tb_cookie"

try {
  const headers = $request.headers || {}
  const cookie = String(headers["Cookie"] || headers["cookie"] || "").trim()
  if (cookie && cookie.includes("unb=")) {
    const last = $persistentStore.read(KEY) || ""
    if (last !== cookie) {
      $persistentStore.write(cookie, KEY)
      console.log(`[菜鸟驿站] Cookie 已更新（${cookie.length} 字符）`)
    }
  }
} catch (e) {
  console.log(`[菜鸟驿站] 提取失败: ${e}`)
}
$done({})
