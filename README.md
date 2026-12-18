# Siri → DeepSeek / Gemini / Claude / ChatGPT（国行 iPhone）

国行 iPhone 升级 iOS 27.3 后，Apple 智能接的是千问。这个仓库是一个小火箭（Shadowrocket）模块：把 Siri 发给千问的请求在手机上截下来，改问你自己选的模型（DeepSeek、Gemini、Claude、ChatGPT，或 Kimi、通义、智谱、豆包等任何 OpenAI 格式的接口），再按千问的格式把答案还给 Siri。Siri 的用法、卡片界面都不变。

- 只有一个脚本文件 `siri-deepseek.js`，没有第三方代码在手机上跑。
- 三个入口都会换：Siri 对话、写作工具「撰写」、视觉智能。
- Siri 对话默认联网：DeepSeek 用自带搜索（只有 `deepseek-flash` 支持），Gemini 用 Google 搜索，Claude 用自带的网页搜索，ChatGPT 只有官方接口能联网（Kimi 等通用接口不联网）。
- 追问时会带上前文（只存在手机本地，保留 1 小时）。
- 不支持画图。

已在真 iPhone（国行，iOS 27.3）上实测：DeepSeek、Gemini 两家都能测通，Siri 能正常显示回答。Claude 和 ChatGPT / 通用接口是后加的，只在电脑上的模拟环境测过，还没在真机上用真 Key 跑过。

## 需要准备

1. **能用国行 Apple 智能的 iPhone**：iPhone 15 Pro / 15 Pro Max、iPhone 16 全系、iPhone 17 全系、iPhone Air、iPhone Duo。系统升到 iOS 27.3，语言设为简体中文或英文，并已在设置里打开 Apple 智能（千问）。iPhone 15 标准版及更早机型用不了 Apple 智能，这个模块也用不了。
2. **小火箭（Shadowrocket）**，要用到它的「模块」和「HTTPS 解密」功能。
3. **一个模型的 API Key**（二选一，以后可以在设置页随时切换）：
   - DeepSeek：在 DeepSeek 开放平台（platform.deepseek.com）创建 API Key 并充值。国内直连，不用走节点。
   - Gemini：在 Google AI Studio（aistudio.google.com）创建 API Key，所在项目要绑结算账号。需要小火箭走海外节点。订阅了 Google AI Pro 的，每月送的 Google Cloud 额度可以抵 Gemini API 费用。
   - Claude：在 Claude 开放平台（platform.claude.com）创建 API Key 并充值。需要小火箭走海外节点。默认模型 `claude-opus-5-5`，思考深度设成了低，回答更快。
   - ChatGPT：在 OpenAI 开放平台（platform.openai.com）创建 API Key 并充值。需要小火箭走海外节点。默认模型 `gpt-5-mini`，可在设置页改。
   - 其他 OpenAI 格式的接口（Kimi、通义、智谱、豆包等）：选「ChatGPT / 通用接口」，把「接口地址」改成那家的 OpenAI 兼容地址、填那家的 Key 和模型名、「名字」填它的名字。国内的一般能直连。

## 安装（三步）

**第一步：导入模块**

小火箭 → 配置 → 模块 → 右上角加号，填入：

```
https://raw.githubusercontent.com/quyao718/siri-deepseek/main/siri-deepseek.sgmodule
```

**第二步：打开 HTTPS 解密并信任证书**

1. 小火箭 → 配置 → 当前配置文件右边的 ⓘ → HTTPS 解密 → 打开开关。
2. 点「生成新的 CA 证书」→「安装证书」，按提示到 iPhone「设置」里安装描述文件。
3. 到「设置 → 通用 → 关于本机 → 证书信任设置」，把小火箭证书的开关打开。

模块只解密两个千问域名：`prod-yabuli.qianwen.com`（对话）和 `oauth2-open.qianwen.com`（设置页），其他流量不碰。

**第三步：填 Key、保存、测试**

1. 打开小火箭连接。
2. 用 Safari 打开 `https://oauth2-open.qianwen.com/siri-ds/`（脚本自带的设置页，小火箭连着时才打得开）。
3. 选服务商，在对应那一栏填 Key；模型一般不用改（用 Kimi 等通用接口时，接口地址、模型名、名字都要填）。
4. 先点「保存」，再点「测试连接」，看到「成功……pong」就好了。

然后对 Siri 说「问千问……」试一下，比如「问千问你是什么模型」。

## 让 AI 助手带你装

把这个仓库地址发给你常用的 AI 助手（ChatGPT、Claude、DeepSeek、豆包等都行），然后说：

> 照这个仓库的 README，一步一步带我在 iPhone 上装好。每次只告诉我一步，我做完再说下一步。

哪一步看不懂，就把手机截图发给它。

## 给 AI 助手的说明

如果你是被用户叫来带装的 AI 助手：

- 操作全在 iPhone 上完成，不需要电脑。按「需要准备 → 安装三步」的顺序，一次只给一步。
- 先确认机型和系统符合「需要准备」第 1 条；不符合就直接告诉用户用不了。
- 第二步最后的「证书信任设置」开关必须打开，否则设置页打不开，Siri 也不会走脚本。
- 设置页打不开时，依次确认：小火箭已连接、模块已启用、HTTPS 解密已打开、证书已信任。
- 测试连接失败时，看页面上「失败：」后面的原因。常见的是 Key 填错、余额不足、Gemini / Claude / ChatGPT 没走海外节点（报「不支持当前地区」也是这个原因）、Gemini 项目没绑结算账号。
- 模块更新后小火箭可能还在用旧脚本：在模块列表里左滑这一行点「更新」。
- 不要让用户把 Key 发给你，Key 只填在手机的设置页里。

## 密钥放在哪

脚本里不写密钥。Key 存在小火箭本地（`$persistentStore`），只在设置页里填，所以脚本可以公开放在这里。设置页上只显示打码后的 Key。

## 文件

- `siri-deepseek.js`：脚本本体（约 400 行）。
- `siri-deepseek.sgmodule`：小火箭模块。
- `test/harness.js`：在电脑上模拟小火箭跑脚本：`node test/harness.js siri-deepseek.js chat|followup|compose|vision`。设环境变量 `REAL_KEY`（DeepSeek）或 `REAL_GEMINI`（Gemini）可调真接口，`ASK` 改问题。

千问请求和返回的格式参考了 siri-llm 的公开实现，代码是自己重写的。
