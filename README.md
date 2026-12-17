# Siri → DeepSeek（自用版）

自己写的单文件脚本，没有第三方代码在手机上跑。只做一件事：小火箭把 Siri 发给千问的请求截下来，改问 DeepSeek，再按千问的格式把答案还给 Siri。

- `siri-deepseek.js`：脚本本体，约 300 行。支持 Siri 对话、写作工具「撰写」和视觉智能三个入口，追问时带上前文（只存本机，保留 1 小时）。服务商可在设置页切换 DeepSeek（国内直连）或 Gemini（要走节点）。Siri 对话默认联网：DeepSeek 用自带搜索（仅 deepseek-flash），Gemini 用 Google 搜索。不支持画图。
- `siri-deepseek.sgmodule`：小火箭模块。只解密两个千问域名，不碰千问的图片域名。
- `test/harness.js`：在电脑上模拟小火箭和假的 DeepSeek 跑脚本，用法是 `node test/harness.js siri-deepseek.js chat|followup|compose|vision`。

## 密钥放在哪
脚本里不写密钥。密钥存在小火箭本地（`$persistentStore`），在设置页里填。所以脚本文件可以放在公开的地方。

## 装到手机上
1. 模块地址：`https://raw.githubusercontent.com/quyao718/siri-deepseek/main/siri-deepseek.sgmodule`
2. 小火箭 → 配置 → 模块 → 右上角加号，导入模块。
3. 打开 HTTPS 解密：生成证书并安装，然后在「关于本机 → 证书信任设置」里打开信任开关。
4. 小火箭连接后，用 Safari 打开 `https://oauth2-open.qianwen.com/siri-ds/`，填 DeepSeek Key，点「测试连接」看到 pong 再保存。
5. 对 Siri 说「问千问……」试一下。

## 没验证过的地方
目前只在电脑上的模拟环境测过。千问的请求和返回格式是照着 siri-llm 1.7.0 的源码整理出来的，还没在真 iPhone 上跑过。
