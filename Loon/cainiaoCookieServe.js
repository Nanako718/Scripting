// 菜鸟驿站 Cookie 返回（Loon http-request 脚本，合成响应，不出网）
// 被脚本的 PULL_URL（https://acs.m.taobao.com/__cainiao_cookie_pull__）命中时，
// 把暂存的 Cookie 作为 JSON 响应直接返回给脚本。
const KEY = "cainiao_tb_cookie"

const cookie = String($persistentStore.read(KEY) || "").trim()
$done({
  response: {
    status: cookie ? 200 : 404,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ cookie, at: Date.now() }),
  },
})
