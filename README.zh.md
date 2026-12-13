# Token酱

[English](README.md) · [Русский](README.ru.md) · [Español](README.es.md) · [日本語](README.ja.md) · 中文

<p align="center">
  <img src="docs/token-chan.gif" width="560" alt="Token酱：用终端字符格画出来的、会动的粉色猫娘">
</p>
<p align="center"><sub>由插件自己的代码逐帧绘制，和终端里显示的一样。</sub></p>

一个 Claude Code 插件：住在提示符上方的可爱猫娘，帮你少花 token。会话变重、或者提示缓存凉了，她会告诉你；在 Claude Code 不会自己压缩的地方，她会在缓存过期之前压缩对话，并用图表告诉你压缩省下了多少。

她用终端自己的字符格画出来，而且会动。**她会说五种语言：默认英语，还有俄语、西班牙语、日语和中文。** 要切换到中文，输入 `/token-chan lang zh`。也可以用菜单：打开“≡ Menu”→“☼ Settings”，再按“Language: EN”这一行，直到显示 `ZH`（输入 `/token-chan lang en` 换回英语）。她会跨会话记住你的选择。

## 安装

在 Claude Code 会话的提示符里输入：

```
/plugin install token-chan --marketplace Zeddo/token-chan
```

询问是否添加插件市场时回答 `y`，然后选择安装位置：在所有项目中为你自己安装，或者只装在一个项目里。在 shell 里也可以一行完成：

```
claude plugin install token-chan --marketplace Zeddo/token-chan
```

需要：

- **Claude Code 2.1.275 或更高版本。**
- **Python 3**，只用于按天的统计和图表里的花费线。其他功能都不需要它。
- **使用日语或中文时，需要带 CJK 字符的终端字体。** 大多数系统已经自带；她会按终端的实际绘制，把这些字符算作两格宽。

**她的画法。** 她会根据终端选择怎么画自己：在 WezTerm、Windows Terminal、Alacritty、kitty、Ghostty 和 foot 里用每格六个点（sextant 字符）；在 Windows 经典控制台、Tabby、VS Code 和她不认识的终端里用半块。如果看到的是方框而不是女孩，输入 `/token-chan blocks`；`/token-chan fine` 指定用点，`/token-chan auto` 把选择交还给她。在字符格比 WezTerm 矮的终端（Windows Terminal、Alacritty）里，她会多占一两行，保持自己的比例。

**关于终端。** 已在 Windows 上的 WezTerm、Windows Terminal、Alacritty、经典控制台、Tabby 和 VS Code 里测试过。其他终端还没有测试：如果她在你的终端里显示不对，请附上截图和终端名称[提交 issue](https://github.com/Zeddo/token-chan/issues)。需求和 bug 也请提交到那里。

### 更新

新版本会在 GitHub 这里发布。像这样的第三方插件市场默认不会自动更新。

**想让她自动更新**，只需开启一次自动更新：在会话里输入 `/plugin`，打开 **Marketplaces** 标签页，选中 `token-chan`，打开 auto-update。之后新版本会在你于会话中发出第一条消息后大约十分钟内到达，执行 `/reload-plugins` 或下次启动 Claude Code 后生效（[Keep plugins updated](https://code.claude.com/docs/en/plugins/install.md#keep-plugins-updated)）。

**手动更新**：在 shell 里：

```
claude plugin marketplace update token-chan
claude plugin update token-chan@token-chan
```

然后重启 Claude Code。

## 怎么用

有话要说时她会自己出来，几秒后一边大声数着最后几秒，一边收起。随时输入 `/token-chan` 都能叫她出来，听下一条小贴士。

她的消息下面有一排按钮。**点击按钮，或在空的输入框里输入按钮对应的数字。** 按钮下方的提示会说明现在哪些数字可用。

- **1 永远是“≡ 菜单”，2 永远是“× 隐藏”**，任何语言都一样。消息本身提供的按钮排在后面：“⇣ 压缩”、“♡ 代理”（创建一个代理）、“小贴士 →”（下一条小贴士）、“就要这样，嘘”（这个会话就是要长，别再提醒了）。

### 菜单

“≡ 菜单”会在她消息的位置、她的画像旁边打开菜单：

```
── ♡ 菜单 › 设置 ───────────────
  ≡ 统计 ▸
▶ ☼ 设置 ▾
  │ 皮肤: neko  ◀
  │ 尺寸: 完整
  │ 滚动: ↓
  │ 提醒: 普通
  │ 语言: ZH
  │ 缓存: 压缩
  × 隐藏
↑ ↓ 选择 · Enter 打开 · Esc 返回
```

- **最上面那条线显示你在哪里**，例如 `── ♡ 菜单 › 统计 › 30 天`。
- **“◀”标出你所在的位置。** 输入框为空时，↑ 和 ↓ 移动它，Enter 打开分支或按下这一行，Esc 或 ← 往上一级：从叶子回到它的分支，再从那里回到她的消息。Claude 回答时，Esc 仍归 Claude Code，用来停止回答；← 照样往上一级。你也可以点进她的那一栏（或按 ctrl+x tab），用同样的键在里面走。
- **每一行都是按钮**：在终端、桌面应用和 VS Code 里都能点。提示行里的“↑”、“↓”、“Enter 打开”和“Esc 返回”也是按钮。在桌面应用、VS Code 和手机上，菜单下面有一个“← 返回”按钮。
- **只有你所在的分支是展开的**，所以菜单大约和她的画像一样高。比这更长的分支会滚动：列表边上的“↑”或“↓”表示还有更多。
- **统计**（会话、7、14 或 30 天、♡ 节省）在菜单的位置打开，上面显示路径。“← 返回”（数字 1）、Esc 或 ← 回到菜单里你原来的位置。如果后面没有她的消息（你是用命令打开统计的），离开菜单时她也会关掉。
- `/token-chan menu` 立即打开菜单，`/token-chan settings` 打开停在设置上的菜单。

```
♡ 菜单
├ ≡ 统计
│ ├ 会话 · 7 · 14 · 30 天
│ └ ♡ 节省（图表）
├ ☼ 设置
│ └ 皮肤 · 尺寸 · 滚动 · 提醒 · 语言 · 缓存
└ × 隐藏
```

### 设置

每个设置都是“☼ 设置”里的一行；每按一次（Enter 或点击）就在菜单里直接切换到下一个值，并跨会话记住。“◀”停在“提醒”或“缓存”上时，旁边会说明这个值的意思。

| 行 | 改变什么 |
| --- | --- |
| “皮肤” | 颜色：`neko` 粉白、`term` 绿色荧光、`sakura` 夜蓝、`cyber` 霓虹、`theme` 跟随你的 Claude Code 主题 |
| “尺寸” | 完整的画像，或 `mini`：她在几行文字旁从边缘探出头来 |
| “滚动” | 消息逐行显示（↓），或连成一行滚动（→） |
| “提醒” | 会话多大时开始提醒：严格 100k、普通 150k、宽松 250k token |
| “语言” | 依次切换：英语（`EN`）、俄语（`RU`，“Язык”）、西班牙语（`ES`，“Idioma”）、日语（`JA`，“言語”）、中文（`ZH`，“语言”） |
| “缓存” | 你不在时：“压缩”对话（默认），或用她的 ping 给缓存“保温”，每次 ping 都要花一点钱 |

她已经说过的话保持原样；菜单立即切换，她的下一条消息会用新语言。

## 她能做什么

- **会话太重。** 上下文达到 150k token 时（见“提醒”），她会告诉你，每 45 分钟最多一次，并提议为例行工作创建一个代理。
- **缓存凉了。** 停顿时间超过提示缓存的寿命、且上下文中有 80k token 或更多时，她会告诉你下一条消息要花多少钱，并建议用 `/compact` 或开一个新会话。
- **每日小贴士。** 每天一次，六条小贴士轮流出现：任务之间用 `/clear`、`/compact`、停顿与缓存、子代理、更便宜的模型、代理和机器人。
- **对模型说一句。** 从 100k token 起，也会提醒 Claude 节省上下文：把繁重的阅读交给子代理，绝不整个读取大文件。
- **缓存凉之前压缩。** 你离开一段 100k token 或更多的对话，一小时的提示缓存快要过期；一旦过期，下一条消息就要为整段对话重新付费。对话较长时，Claude Code 会在你不在时自己压缩（它的 idle compaction：默认开启，从 200k token 起，或从 `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` 指定的值起），这时她就交给它；如果到缓存过期前一分钟它还没压缩，她就自己压缩。在它不会压缩的地方（idle compaction 或自动压缩已关闭，对话介于她的 100k 和它的阈值之间，或者是不获取 feature flags 的 2.1.314 之前的 Claude Code：`DISABLE_TELEMETRY`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`、Bedrock、Vertex 等），她会在缓存过期前三分钟、趁读取还便宜时，自己压缩对话。你回来时她会告诉你是谁压缩的，并附上压缩前后的大小。Claude 正在回答、代理正在工作、或有问题在等你回答时，她不会压缩；每次停顿只压缩一次，绝不会两边都压缩；五分钟的缓存从不压缩。只关掉她在本次会话中的压缩：`/token-chan nocompact`；Claude Code 的压缩有自己的开关：`/config` 里的“Idle compaction”。
- **改为给缓存保温（默认关闭）。** 在设置里选“缓存: 保温”，或用 `/token-chan warm`，她就会在你不在时不让缓存变凉：在缓存过期前 12 分钟，她以自己的名义向对话发一个简短的 ping，请求只回答一个词。这是对对话的真实请求：它按便宜的价格从缓存读取对话，缓存再续一个小时。最多连续三次（大约三个小时）；之后就像上面那样压缩对话。Claude 正在回答、代理正在工作、或有问题在等你回答时，她不会发 ping。每次 ping 都要花钱或占用套餐额度（从缓存读取对话：在 Opus 5.5 上 150k token 大约 $0.03），并在对话里多出一轮简短的问答。你回来时她会告诉你发了几次 ping、花了多少，以及重新写入整段对话要花多少；“♡ 节省”会算进差额，你没来得及回来的 ping 则算作纯花费。关闭：`/token-chan nowarm`。
- **“⇣ 压缩”按钮**，出现在会话太重和缓存凉了的提醒上。Claude 回答时按下，会在回答结束后立即压缩。
- **每份摘要都保留什么。** 无论谁来压缩（你的 `/compact`、到达阈值时或你不在时的 Claude Code、还是她自己），摘要都会被要求保留：你的决定及原因、文件路径、未完成的任务和下一步、你要求记住或避免的事、确切的数字和命令。Claude Code 提前写好的摘要也一样。你写在 `/compact` 后面的话最优先。
- **压缩省下了多少。** “≡ 菜单” → 统计 → “♡ 节省”（或 `/token-chan saved`）：缓存凉之前的压缩在本次会话、今天、7 天、30 天和全部时间里省下的美元和 token。算进去的有她的压缩（包括“⇣ 压缩”按钮）、你不在时 Claude Code 的压缩，以及扣除花费后她的 ping。会话统计和按天统计里也有一行“节省”。这是按 API 价格（`tools/prices.json`，已对照 Anthropic 的价格表）的估算，不是账单。
- **对应的图表。** 在那张表上方，用盲文点画出最近 30 天累计的折线图：灰色是不压缩时你会花的钱，她的颜色是你实际花的钱；两条线之间的点阵就是压缩省下的。在手机上不显示。
- **猫耳模式。** 压缩之后，她会露出肉垫踩踩。

## 命令

| 命令 | 作用 |
| --- | --- |
| `/token-chan` | 下一条小贴士 |
| `/token-chan menu` | 立即打开她的菜单 |
| `/token-chan settings` | 打开停在设置上的菜单 |
| `/token-chan stats` | 本次会话的统计 |
| `/token-chan days 30` | 最近几天的统计，来自会话日志 |
| `/token-chan saved` | 压缩省下了多少（她的和你不在时 Claude Code 的） |
| `/token-chan chart`、`/token-chan chart 14` | 30 天或指定天数（2 到 365）的节省图表 |
| `/token-chan nocompact`、`/token-chan autocompact` | 在本次会话中停止或恢复她在缓存凉之前的压缩 |
| `/token-chan warm`、`/token-chan nowarm` | 你不在时，用她的 ping 给缓存保温（每次都要花一点钱），或者像以前一样压缩（默认）；跨会话记住 |
| `/token-chan limit 200 100` | 会话从 200k token 起提醒太重，缓存从 100k 起提醒凉了 |
| `/token-chan lang zh`、`lang ja`、`lang ru`、`lang es`、`lang en` | 她的语言，跨会话记住；只输入 `/token-chan lang` 会告诉你她现在说哪种语言 |
| `/token-chan neko`、`term`、`sakura`、`cyber`、`theme` | 皮肤 |
| `/token-chan mini`、`/token-chan full` | 尺寸 |
| `/token-chan fine`、`/token-chan blocks`、`/token-chan auto` | 绘制方式：每格六个点、半块，或按终端自动选（默认） |
| `/token-chan hide` | 隐藏她 |
| `/token-chan big`、`/token-chan stale` | 两种提醒的示例 |
| `/token-chan tour` | 用虚构的数字依次展示她的每个阶段 |
| `/token-chan nyan` | 猫耳模式 |
| `/token-chan photo` | 检查终端能否显示真正的图片 |

## 隐私

她不向任何地方发送任何东西：没有账号、没有邮箱、没有统计分析。会话的数据来自 Claude Code 本身。按天的数据来自你自己电脑上的会话日志，由 `tools/scan.py` 读取，保存在插件文件夹内的 `data/` 里。她的设置和节省记录保存在 Claude Code 的本地存储中。

## 测试

```
claude plugin test token-chan
```

- `tests/compact.test.ts` 在模拟时钟上运行压缩：不用真的等一个小时。它检查：Claude Code 的 idle compaction 会动手的地方她交给它，到过期前一分钟它还没压缩时她自己压缩；不会动手的地方（已关闭、低于阈值，或没有 feature flags 的旧版 Claude Code）她自己压缩；两边绝不会都压缩；Claude Code 的 idle compaction 也带上她的清单并算进“♡ 节省”；各模型的价格；以及她的 ping：默认关闭，每个缓存周期一次、最多连续三次，有人忙时从不发送，花费和节省都如实计算。
- `tests/chart.test.ts` 检查盲文图表，并在每种界面上把它画在“♡ 节省”上方。
- `tests/navigation.test.ts` 走一遍她的菜单：她消息上的数字、菜单在上次离开的地方打开、↑ ↓ Enter 和 Esc（测试工具按不了键，所以用提示行的按钮）、手风琴式展开、就地切换的设置、打开统计再返回时光标不变、带“↑”/“↓”标记的窗口、窄窗口和迷你尺寸、桌面和手机上的点击、`menu` 和 `settings` 命令，以及旧版本的页面、光标和地图设置会被忽略。
- `tests/i18n.test.ts` 检查她的五种语言：默认英语、用命令和按钮切换、五种语言的每个词，以及每条译文都放得下她的显示宽度；日语和中文会在 80 列和 160 列下绘制，走过她的消息、菜单、统计和设置，检查没有内容超出窗口。
- `tests/width.test.ts` 检查文字宽度的计算：日文和中文字符占两格，没有任何字符被切成两半，她的图标（×、☼ 和菜单的 ▶ ▸ ▾）各占一格。
- `tests/terminal.test.ts` 检查她如何从环境变量认出终端、在每种终端里选哪种画法、你自己的选择优先而 `auto` 把选择交还给她，在较矮的字符格里她保持比例、不超出窗口，以及她的菜单和她的画像一样高。

三个较早的测试文件（compact、chart、navigation）用俄语运行，因为它们最初是用俄语写的。

## 致谢

颜色波浪来自 [rainbow-spinner](https://github.com/Wizard1209/rainbow-spinner)：同样是在一圈颜色中逐步切换，这里换成了粉彩的粉色和白色。

## 许可证

MIT
