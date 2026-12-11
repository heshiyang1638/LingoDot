# 译点 LingoDot

**点一下，网页说你的语言。** 一个 Chrome / Edge 网页翻译扩展：默认把整页交给本地大模型，也可以切换在线大模型 API、微软 / Google / MyMemory 免费源，或用 DeepL API。

本地模式和在线大模型都走 OpenAI 兼容接口：本地可以用 LM Studio、llama.cpp server、Ollama、vLLM；在线可以填 DeepSeek、OpenAI、Moonshot、硅基流动等服务的 API 地址、模型和 Key。网页文本只发往你填写的地址；切到免费翻译源或 DeepL 时，文本会发往对应的翻译服务商。扩展本身没有中转服务器，也没有统计和埋点。

## 截图

### 英文网页 → 中文（本地模型）

真实页面：[MDN Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API)。译文由本机 `hy-mt3-1.8b` 生成。

**翻译前**

![翻译前](docs/screenshots/site-before.png)

**翻译中：首屏已中文化，悬浮球显示进度**

![翻译中](docs/screenshots/site-after.png)

> 截图停在 73% 是为了展示悬浮球的进度环；实际会继续翻到 100%。

### 设置页：本地和在线源可以随时切换

![设置页：在线翻译源](docs/screenshots/options-online.png)

选「微软翻译（免费）」后，本地/在线模型字段会自动隐藏；切到「在线大模型」才会出现 API 地址、模型和 Key 输入框。设置页顶部的快捷预设仍然可用。

本地模式设置页：

![设置页：本地模型](docs/screenshots/options.png)

### 设置页：在线大模型

![设置页：在线大模型](docs/screenshots/options-online-model.png)

在线大模型需要 API 地址、模型 id 和 API Key；地址和 Key 都只保存在本机，首次连接新域名时浏览器会请求访问权限。

### 同一篇中文文章 → 四种语言

源页面：[MDN Fetch API（中文）](https://developer.mozilla.org/zh-CN/docs/Web/API/Fetch_API/Using_Fetch)。下面五张图都是真实浏览器渲染，不是拼图；译文由本机 `hy-mt3-1.8b` 生成。

**中文原文**

<p align="center">
  <img src="docs/screenshots/lang-zh-before.png" width="78%" alt="中文原文">
</p>

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/lang-ja-after.png" width="100%" alt="中文翻译成日语"><br><sub>日本語（日语）</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/lang-ko-after.png" width="100%" alt="中文翻译成韩语"><br><sub>한국어（韩语）</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/lang-en-after.png" width="100%" alt="中文翻译成英语"><br><sub>English（英语）</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/lang-fr-after.png" width="100%" alt="中文翻译成法语"><br><sub>Français（法语）</sub></td>
  </tr>
</table>

## 功能

- **整页翻译**：自动提取可视区域文本，边翻译边写回页面，右下角显示进度，可随时停止。
- **悬浮球**：页面右侧一个可拖动的小球，点一下翻译、再点还原；翻译中显示百分比进度，位置会记住，右键直接打开设置。
- **一键还原**：所有译文可完整还原成原文，不刷新页面。
- **快捷操作**：`Alt+T` 翻译 / 还原切换，`Alt+R` 还原原文。
- **划词翻译**：选中文字后右键「翻译选中文字」，在页面上弹出译文卡片，可复制；按住卡片标题栏可以拖到不挡视线的地方，译文返回后不会跳回原位。
- **动态内容**：页面滚动加载、切换选项产生的新文本会自动补翻。
- **多个翻译源**：本地 OpenAI 兼容服务（默认）、在线大模型 API、微软翻译免费、Google 翻译免费、MyMemory 免费、DeepL API。
- **在线大模型**：填 API 地址、模型和 Key 即可调用 DeepSeek、OpenAI、Moonshot、硅基流动等兼容 OpenAI 的在线服务；和本地模型一样支持整页、划词、缓存和参数调节。
- **两条模型路线**：本地模型和在线大模型都走 OpenAI 兼容的 `/v1/chat/completions`；免费在线翻译源和 DeepL 走各自固定端点。
- **更多目标语言**：除简繁中文、英、日、韩、德、法、西、俄外，新增葡萄牙语、意大利语、荷兰语、波兰语、土耳其语、越南语、泰语、印尼语、阿拉伯语和印地语。
- **快捷预设**：设置页内置「质量优先 7B / 速度优先 1.8B」两套 LM Studio 示例参数，一键切换；也可以把当前配置存成自己的预设。
- **持久缓存**：译文按「翻译源 + 地址 + 模型 + 目标语言 + 页面标题/站点 + 原文」存在本机 IndexedDB，同一页第二次打开约 0.5 秒完成；30 天自动过期，可手动清除。
- **断点友好**：同页面重复文字命中缓存，不重复消耗 token 或在线额度。

## 安装

1. 下载或克隆本仓库，确认目录里有 `manifest.json`。
2. 地址栏打开 `chrome://extensions/`（Edge 是 `edge://extensions/`）。
3. 右上角打开「开发者模式」。
4. 点「加载已解压的扩展程序」，选择本项目目录。
5. 建议点击工具栏拼图图标，把「译点 LingoDot」固定出来。

扩展本身**不需要 Python**。Python 只用于可选的 Playwright 回归测试和 README 截图脚本，见文末。运行环境为 Chrome 105+ / Edge 105+（Manifest V3）。

## 翻译源

设置页的「翻译源」卡片里可以切换翻译源。切换后会保存到扩展的本地存储，下次打开继续使用。

| 翻译源 | 需要 Key | 请求地址 | 适合场景 | 说明 |
| --- | --- | --- | --- | --- |
| **本地模型**（默认） | 否 | 自己填，默认 `http://127.0.0.1:1234/v1` | 隐私敏感、长文、离线 | LM Studio / llama.cpp / Ollama / vLLM 等 OpenAI 兼容服务 |
| **在线大模型** | 是 | 自己填，例如 `https://api.deepseek.com/v1` | 质量更高、不想占本机显存 | 任意 OpenAI 兼容的 `/v1/chat/completions`，需要 API 地址、模型和 Key |
| **微软翻译（免费）** | 否 | `https://edge.microsoft.com/translate/translatetext` | 日常网页、快速备用 | Edge 的免费翻译端点，支持批量；非正式公开 API，可能变更 |
| **Google 翻译（免费）** | 否 | `https://clients5.google.com/translate_a/t` | 日常网页、快速备用 | 非官方接口，可能限流；批量能力较好 |
| **MyMemory（免费）** | 否 | `https://api.mymemory.translated.net/get` | 短句、轻量使用 | 匿名额度约每天 5000 字符，单次请求有长度限制 |
| **DeepL API** | 是 | `https://api-free.deepl.com/v2/translate` 或 `https://api.deepl.com/v2/translate` | 对译文质量要求高 | 免费 Key 通常以 `:fx` 结尾，扩展会自动选免费域名 |

几个实际使用上的提醒：

- 免费端点不是官方承诺长期可用的 API，服务商随时可能改参数或限流。遇到突然报错，先切回本地/在线大模型或换一个在线源。
- DeepL 免费 Key 和付费 Key 的域名不同。扩展根据 Key 是否以 `:fx` 结尾自动选择；不要把 Key 截图发到公开 Issue。
- 在线模型和在线翻译源只发送待翻译的文本片段，不会发送截图、HTML 或整页源码；但文本会离开本机，敏感页面请用本地模型。
- 免费在线源不需要模型 id；本地和在线大模型需要模型 id，可以在设置页点「获取模型」或手动填写。

## 本地模型与在线大模型

核心只依赖两个 OpenAI 兼容接口：

- `GET /v1/models`：获取模型 id，填到设置页或点「获取已加载模型」。
- `POST /v1/chat/completions`：批量翻译。

| 后端 | 默认接口地址 | 启动方式（示例） | 模型 id 从哪里来 |
| --- | --- | --- | --- |
| **LM Studio** | `http://127.0.0.1:1234/v1` | 图形界面加载模型，打开 Developer → Local Server | 加载的模型名，或 `/v1/models` |
| **llama.cpp server** | `http://127.0.0.1:8080/v1` | `llama-server -m model.gguf -c 8192 -np 4 --port 8080 --alias my-model` | `--alias`，或 `/v1/models` |
| **Ollama** | `http://127.0.0.1:11434/v1` | `ollama serve`；先 `ollama pull qwen2.5:7b` | 模型名，例如 `qwen2.5:7b` |
| **vLLM** | `http://127.0.0.1:8000/v1` | `vllm serve Qwen/Qwen2.5-7B-Instruct --port 8000` | `/v1/models` 返回的 id |

几个容易踩的点：

- 接口地址填到 `/v1` 即可，程序会自动补全；不要填到 `/chat/completions`。
- 模型 id 必须和后端返回的完全一致，包括大小写、量化后缀和冒号标签。
- 扩展默认已声明本机 `1234`、`11434`、`8080`、`8000` 四个常用端口；填其他端口时，保存会弹窗请求该地址的访问权限，允许即可。
- Ollama 如果返回 `403` 或 CORS 相关错误，先设置 `OLLAMA_ORIGINS` 允许扩展来源再重启服务。临时排查可以设为 `*`，长期建议只放行自己的扩展 origin。
- llama.cpp 默认只监听 `127.0.0.1`；要给局域网其他机器用，需要加 `--host 0.0.0.0`，并放行防火墙端口。

### 在线大模型

在线大模型和本地模型共用同一套请求格式，区别只是接口地址、模型 id 和 `Authorization: Bearer <API Key>`：

| 服务商（示例） | API 地址 | 模型 id 示例 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 硅基流动 | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct` |

以 DeepSeek 为例：设置页翻译源选「在线大模型」→ API 地址填 `https://api.deepseek.com/v1` → 模型填 `deepseek-chat` → 填入 API Key → 点「测试连接与翻译」。首次连接新域名时，浏览器会弹出访问权限请求，允许即可。具体模型 id 和额度以服务商控制台为准。

## 快速开始

### 本地模型（LM Studio 演示）

1. 在 LM Studio 里加载翻译模型：质量优先用 `hy-mt3-7b`，速度优先用 `hy-mt3-1.8b`。
2. **加载参数（8GB 显存尤其关键）**：
   - `hy-mt3-7b`：Context Length `8192`，Parallel `4`。
   - `hy-mt3-1.8b`：Context Length `16384`，Parallel `8`（再高收益很小）。
   - 两者都要 GPU Offload 拉到最大、Flash Attention 打开。
   - 不要给 7B 用 20k 以上上下文：权重约 5.15GB，20k 上下文加 4 路并行会把 8GB 显存吃到 7.8GB，Windows 显卡驱动开始换页，解码速度会从 40+ token/s 掉到 4~11 token/s。
3. 命令行等价写法：
   - `lms load hy-mt3-7b -c 8192 --parallel 4 --gpu max`
   - `lms load hy-mt3-1.8b -c 16384 --parallel 8 --gpu max`
4. 左侧 Developer → Local Server，确认已启动，端口 `1234`。
5. 浏览器访问 `http://127.0.0.1:1234/v1/models` 能看到模型列表即可。
6. 打开扩展设置页，翻译源保持「本地模型」，接口地址填 `http://127.0.0.1:1234/v1`，点「获取已加载模型」，选中模型，点「测试连接与翻译」。

扩展使用扩展级 host 权限直接请求本地接口，**不需要**在 LM Studio 里额外开启 CORS。

### 在线大模型（以 DeepSeek 为例）

1. 打开设置页 →「翻译源」→ 选择「在线大模型（OpenAI 兼容 API）」。
2. API 地址填 `https://api.deepseek.com/v1`，模型填 `deepseek-chat`，粘贴 API Key。
3. 点「获取在线模型」可以尝试拉取模型列表；如果服务商不提供 `/v1/models`，直接手填模型 id 也可以。
4. 点「测试连接与翻译」，第一次会请求该域名的访问权限，允许后看到三条中文示例即通。
5. 保存后打开网页翻译；在线大模型和本地模型一样支持整页、划词和缓存。

### 免费在线源（以微软翻译为例）

1. 打开扩展设置页 →「翻译源」→ 选择「微软翻译（免费）」。
2. 本地和在线模型字段都会隐藏；直接点「测试连接与翻译」，看到三条中文示例即通。
3. 保存后打开任意英文网页，点扩展图标 →「翻译此页」，或按 `Alt+T`。

DeepL 需要先在设置页填入 API Key，再点测试或保存。免费 Key 以 `:fx` 结尾时，扩展会请求 `api-free.deepl.com`；其他 Key 请求 `api.deepl.com`。DeepL 不支持全部新增语言，遇到不支持的目标语言会直接提示换源。

## 使用

- 打开任意网页 → 点扩展图标 →「翻译此页」；或直接按 `Alt+T`。
- 也可以点页面右侧的悬浮球：第一次点开始翻译，第二次点还原；按住可以拖到顺手的位置，右键打开设置。
- 想回退：再按一次 `Alt+T`，或在弹窗点「还原原文」。
- 划词翻译：选中文字 → 右键 →「翻译选中文字」；卡片标题栏可以拖动。

## 设置项

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 翻译源 | 本地模型 | 本地模型 / 在线大模型 / 微软免费 / Google 免费 / MyMemory / DeepL API |
| 在线模型 API 地址 | `https://api.openai.com/v1` | 仅在线大模型显示；任意兼容 OpenAI 的 `/v1` 地址 |
| 在线模型 id | 空 | 仅在线大模型显示；例如 `deepseek-chat`、`gpt-4o-mini` |
| 在线模型 API Key / Secret | 空 | 仅在线大模型显示；只保存在本机扩展存储 |
| DeepL API Key | 空 | 仅 DeepL 时显示；只保存在本机扩展存储 |
| 接口地址 | `http://127.0.0.1:1234/v1` | 仅本地模型显示；任意 OpenAI 兼容服务的 `/v1` 地址 |
| 模型 | `hy-mt3-7b` | 仅本地模型显示；必须和后端 `/v1/models` 返回的 id 一致 |
| 目标语言 | 简体中文 | 支持简繁中文、英、日、韩、德、法、西、俄、葡萄牙、意大利、荷兰、波兰、土耳其、越南、泰、印尼、阿拉伯、印地语 |
| 每批文本段数 | 30 | 本地/在线大模型控制单次请求合并多少段；越大越快，单次等待更久 |
| 每批字符上限 | 1500 | 控制单次请求长度，长段落会独占一批 |
| 并发请求数 | 4 | 本地模型要和后端的并行槽位一致；在线大模型和免费源会限制到安全并发 |
| 温度 | 0.1 | 翻译建议 0~0.2 |
| 超时时间 | 180 秒 | 本地模型冷启动较慢时留足；在线模型通常用不到这么久 |
| 标记已翻译内容 | 关 | 译文底部加淡色标注 |
| 打开网页后自动翻译 | 关 | 会翻译所有网站，谨慎开启 |
| 显示页面悬浮球 | 开 | 关掉后只能用弹窗或快捷键发起翻译 |

设置页里的「测试连接与翻译」会按当前翻译源验证链路：本地/在线大模型打印模型列表和三条示例译文；免费在线源直接请求所选服务；DeepL 缺 Key 时会明确提示。

## 快捷预设

设置页顶部的「快捷预设」内置两套 LM Studio 参数：

- **质量优先**：`hy-mt3-7b` / 8k 上下文 / LM Studio 4 并行 / 插件并发 4。
- **速度优先**：`hy-mt3-1.8b` / 16k 上下文 / LM Studio 8 并行 / 插件并发 8。

选中后点「应用并保存」，会立即写入翻译源、模型、批次和并发设置。也可以把当前配置存成自己的预设；自定义预设会保存翻译源、本地/在线模型、语言、批次、并发、温度和超时，**不会保存接口地址、API Key 或 DeepL Key**。

> 这两套内置预设写死了 `hy-mt3-*` 模型名，并且会把翻译源切回本地模型，适合 LM Studio 演示。用 Ollama、llama.cpp 或 vLLM 时，请先按自己的模型名保存一份自定义预设，避免点预设时把模型 id 覆盖掉。

## 译文缓存

- **位置**：扩展自己的 IndexedDB，数据库名 `lmt-cache`。Windows Chrome 对应目录是 `C:\Users\<用户名>\AppData\Local\Google\Chrome\User Data\Default\IndexedDB\chrome-extension_<扩展ID>_0.indexeddb.leveldb`；卸载扩展或清除扩展数据会一起删掉。
- **内容**：只存原文、译文、翻译源、接口地址、模型名、目标语言、页面标题/站点和时间戳，不存截图、HTML、请求日志或 API Key。
- **隔离**：缓存 key 包含翻译源、接口地址和模型。同一个页面先用本地模型、再切在线大模型或微软翻译，会分别缓存，不会把本地译文当成在线结果返回。
- **大小**：301 段、文本较长的测试页约 0.8MB（301 条约 2.8KB/条）；普通页面通常更小。
- **清理**：30 天自动过期；最多 2 万条，超过后按最旧删除到 1.8 万条；设置页「清除译文缓存」可立即清空。

## 实现要点（为什么快、为什么不容易串段）

### 本地模型

1. **批量合并**：把一屏内的几十条短文本合并成一次请求，用单独一行的 `@@@` 分隔。7B 模型单条约 2.2 秒，30 条一次约 10 秒，吞吐提升 4~5 倍。
2. **段数校验**：返回后按 `@@@` 切分，段数与输入不一致就先重试一次（温度降到 0），仍不一致就折半递归翻译，最差退化成单条，保证不会把译文错位贴到别的节点上。
3. **两级缓存**：页面内用内存缓存去重；跨页面用 IndexedDB 持久缓存，key 是「翻译源 + 接口地址 + 模型 + 目标语言 + 页面标题/站点 + 原文」，只把没命中的段发给模型。命中时整页约 0.5 秒，缓存 30 天过期，设置页可一键清除。
4. **视口优先**：先翻译屏幕内可见内容，再处理下方页面，首屏见效快。
5. **文本节点级替换**：只改 `nodeValue`，保留原有空白缩进和行内链接，不破坏页面结构；原文存在 `WeakMap` 里，还原是精确回写。
6. **过滤规则**：跳过脚本、样式、输入框、代码块、纯数字/价格/符号、已经是目标语言的节点，减少无效 token。

### 在线大模型

- 和本地模型共用同一套 `@@@` 批量协议、段数校验、折半重试和缓存逻辑。
- 请求时在 `Authorization: Bearer <API Key>` 里带 Key；API Key 不写入缓存，也不写入自定义预设。
- 「获取在线模型」会带同一个 Key 请求 `GET /v1/models`；服务商不支持这个接口时，手动填写模型 id 即可。
- 在线 API 的限流和计费由服务商控制，插件默认把在线模型并发压到 4 路，避免整页翻译一次打太多请求。

### 免费在线源 / DeepL

- 微软：按最多 50 段 / 45000 字符分批，POST JSON 字符串数组。
- Google：按最多 15 段 / 编码后约 6000 字符分批，一次带多个 `q`。
- MyMemory：每段按 450 字节切块，使用 `Autodetect|<目标语言>`，内部最多 2 个并发，避免触发匿名额度限制。
- DeepL：按最多 50 段 / 40000 字符分批，表单提交，开启 `preserve_formatting=1`，Key 通过 `Authorization: DeepL-Auth-Key` 请求头发送。
- 在线错误会带上服务商名称和 HTTP 状态，方便判断是 Key、额度还是网络问题。

## 常见问题

**弹窗显示「未连接本地模型服务」**

当前翻译源是本地模型，但服务没启动、端口填错，或模型没加载。先在浏览器直接打开你填的 `.../v1/models` 验证；LM Studio 默认 `http://127.0.0.1:1234/v1`，Ollama 默认 `http://127.0.0.1:11434/v1`，llama.cpp 默认 `http://127.0.0.1:8080/v1`。如果切到了在线源，弹窗会显示在线源状态，不会请求本地服务。

**切到免费在线源后没有模型可选**

这是正常的：微软 / Google / MyMemory 免费源和 DeepL 不需要模型，也不需要在 LM Studio 里加载任何东西。需要模型时，把翻译源切回「本地模型」或「在线大模型」。

**在线大模型提示 401 / 403 或「未配置 API Key」**

先确认 Key 没有复制错、没有多余空格，模型 id 和 API 地址匹配同一个服务商。401 通常是 Key 无效，403 可能是 Key 权限、额度或模型未开通；404 多数是 API 地址少了或多了 `/v1`。不要把 Key 发到公开 Issue。

**在线大模型很慢或报 429**

在线 API 按服务商额度限流。把设置页「并发请求数」降到 2，减少每批段数，或换成延迟更低的服务商；不要把本地 LM Studio 的 8 并发直接套到在线 API 上。

**免费在线源突然报错、很慢或译文变短**

微软 / Google / MyMemory 的免费端点不是正式公开 API，可能限流、改参数或临时不可用。先切到另一个免费源，或切回本地/在线大模型；不要把重要任务完全依赖单一免费源。

**DeepL 提示未配置 Key / 403**

先在设置页填 DeepL API Key。免费 Key 通常以 `:fx` 结尾，扩展会自动用 `api-free.deepl.com`；如果填的是付费 Key，则走 `api.deepl.com`。仍然 403 时，检查 Key 是否复制完整、额度是否用完。

**换了端口后保存失败 / 请求被拒绝**

Chrome 扩展需要显式授权目标地址。设置页点「应用并保存」或「测试连接与翻译」时允许弹窗即可；如果之前点过拒绝，到 `chrome://extensions/` → 本扩展 →「详细信息」→「网站访问权限」里补上，或换回已声明的常用端口。

**Ollama 返回 403 / CORS 错误**

设置 `OLLAMA_ORIGINS` 允许扩展来源后重启 `ollama serve`。临时排查可以这样启动（PowerShell）：

```powershell
$env:OLLAMA_ORIGINS="*"
ollama serve
```

长期建议只放行自己的扩展 origin，而不是长期用 `*`。扩展本身已经带了 host 权限，这不是插件侧的跨域问题。

**模型 id 对不上**

点「获取已加载模型」用下拉列表里的 id，不要手写简称。llama.cpp 用 `--alias` 指定短名字最稳；Ollama 的 id 可能带 `:7b` 之类的标签。

**翻译到一半出现红条 / 角标变成 `!`**

多数是模型响应超时、后端被打断，或在线的免费源被限流。按 `Alt+T` 还原后重试即可；已翻部分会保留在页面上。

**扩展装了但页面没反应**

安装前就打开的页面需要刷新一次（弹窗会自动尝试注入，但个别站点会拦）。刷新后按 `Alt+T`。

**译文出现串段、句子跑偏**

本地模式把「每批文本段数」调到 12~15，「每批字符上限」调到 800 再试；也可以把温度降到 0。在线源出现整段异常时，先换源确认是接口问题还是页面结构问题。

**扩展页出现 `No tab with id`**

这是标签页已经关闭、后台还在给它更新角标导致的异步错误，不是翻译本身失败。1.2.1 已加了对 `chrome.action` Promise 的兜底；如果旧页面还留着这条记录，点「错误」→「清除全部」，重新加载扩展并刷新网页即可。

**多语言论坛 / 评论区，有些语言没翻？**

扩展是按文本节点逐段翻译的，同一页可以混排英语、日语、韩语、俄语、阿拉伯语、泰语、印地语等；目标语言选中文时，所有外语都会统一译成中文，已经是中文的评论会原样保留。

刚修正了一个判定问题：目标中文时，纯韩文、俄文、阿拉伯文、泰文、印地文因为不含拉丁字母，之前会被误判成「已经是中文」而跳过；现在只有汉字占比高、且不含假名/谚文的文本才会跳过。纯符号、纯数字、链接、代码和图片里烘焙的文字仍然不翻，这是有意的。

长评论区如果仍有局部漏翻，把「每批文本段数」降到 8~12、「每批字符上限」降到 800；1.8B 处理多语言混排比 7B 更容易漏段，7B 更稳。模型偶尔不按 `@@@` 返回时，扩展会自动降低温度重试，再不行就折半分批；仍然失败的批次会保留原文，不会写入乱码。

**速度慢**

先查 LM Studio 的加载参数，不是先换模型。实测 8GB 显存笔记本、同一个 301 段测试页：

| 模型与参数 | 整页耗时 | 显存 |
| --- | --- | --- |
| 7B Q4_K_M，8k 上下文，4 并行，插件并发 4 | 65.8 秒 | 约 7.4GB |
| 1.8B，16k 上下文，4 并行，插件并发 4 | 29.3 秒 | 约 6.1GB |
| 1.8B，16k 上下文，8 并行，插件并发 8 | **22.3 秒** | 约 5.3GB |
| 1.8B，16k 上下文，12 并行 | 22.3 秒（无提升） | 约 5.2GB |
| 1.8B，8k 上下文，8 并行，插件并发 8 | 22.2 秒（无提升） | 约 4.5GB |
| 1.8B，8k 上下文，8 并行，38 段一批 | 25.3 秒（更慢） | 约 4.5GB |
| 1.8B，8k 上下文，8 并行，20 段一批 | 22.2 秒 | 约 4.5GB |
| 1.8B，16k 上下文，8 并行，命中持久缓存 | **0.5 秒** | 约 4.5GB |

1.8B 的批次大小试了 20、30、38、40 段：30 段最稳，38/40 段一批反而因为单批生成时间变长而更慢。上下文从 16k 收到 8k 也没有速度收益，所以保持 16k 更安全。

7B 的反例：20k 上下文 + 4 并行时显存 7.8/8GB，解码只有 4~11 token/s，整页会被拖到几分钟。

质量上，7B 在长营销文案、复杂长句上更顺；1.8B 翻按钮、标签、短句足够，长句偶尔会生硬。日常浏览用 1.8B，正式内容再用 7B。换到 Ollama / llama.cpp 时，模型和量化版本不同，速度与质量会另算。

切换方法：设置页顶部选「质量优先」或「速度优先」，点「应用并保存」；再到 LM Studio 按对应参数加载模型（7B 用 8k / 4 并行，1.8B 用 16k / 8 并行）。LM Studio 可以同时加载多个模型，插件里的模型 id 要和当前要用的那个一致。

排查顺序：`nvidia-smi` 看显存是否接近 8192MiB → 把 Context Length 降下来 → 确认 GPU Offload 最大、Flash Attention 打开 → 插件并发与后端并行槽位保持一致。显存仍然吃紧时，优先降上下文，不要降 GPU Offload。

**想用到局域网另一台机器上的模型服务**

设置页把翻译源切回「本地模型」，接口地址改成 `http://192.168.x.x:<端口>/v1`，保存时允许该地址的访问授权；服务端要监听 `0.0.0.0`，并放行防火墙端口。不要把没有鉴权的本地服务直接暴露到公网。

**已知限制**

图片里烘焙进去的文字（例如横幅海报）无法翻译；部分只在鼠标悬停时才出现的浮层，会在出现后 1~2 秒内补翻；效果因站点动态程度和翻译源而异。目标语言判定是字符级启发式，全汉字的日文短句、极短俚语、纯符号可能被当作目标语言跳过；Disqus 等 iframe 评论区、Shadow DOM 内的评论目前也不会进入扫描范围。

## 隐私

- 扩展不包含统计、埋点、远程配置或广告，不会把网页内容发到扩展作者的服务器。
- **本地模型**：网页文本只发往设置页填写的接口地址。用局域网地址时文本会离开本机，请自行确认对方可信。
- **在线大模型**：网页文本和 `Authorization: Bearer` 里的 API Key 会发往你填写的在线服务商地址，并受该服务商的隐私政策和计费规则约束。
- **免费在线源 / DeepL**：待翻译文本会发往所选服务商（微软、Google、MyMemory 或 DeepL）的服务器，并受对应服务商的隐私政策约束。扩展不会额外上传截图、HTML 或请求日志。
- **API Key** 只保存在本机 `chrome.storage.local`，只发给对应的 API 地址；不会写进自定义预设，也不会进译文缓存。
- 译文缓存保存在本机 IndexedDB，不包含截图、HTML、请求日志或 API Key，可在设置页清空。
- 处理合同、内部文档等敏感页面时，建议使用本地模型，并确认模型服务没有把请求转发到云端。

## 文件结构

```
LingoDot/
├─ manifest.json     扩展清单（MV3）
├─ background.js     后台：本地/在线大模型、免费源与 DeepL、批次翻译、段数校验、持久缓存、右键菜单、角标
├─ content.js        内容脚本：提文本、分批、写回、还原、页面 UI
├─ content.css       页面内进度条、提示条、划词卡片样式
├─ popup.html/css/js 工具栏弹窗
├─ options.html/js   设置页（翻译源、快捷预设、参数、连接测试）
├─ icons/            图标
├─ docs/screenshots/ README 截图
├─ tools/e2e_test.py 可选的端到端回归脚本（Playwright）
├─ tools/capture_screenshots.py 可选的截图脚本
└─ requirements-dev.txt 回归测试依赖
```

## 可选：端到端回归与截图

需要 Python 3.10+ 和 Playwright（可选，仅开发/测试需要；扩展运行时不依赖 Python）。

```powershell
pip install -r requirements-dev.txt
python -m playwright install chromium

# 端到端回归：临时启动 Chromium、加载扩展、打开亚马逊商品页、翻译并还原
python tools/e2e_test.py

# 重新生成 README 截图（本地模型）
python tools/capture_screenshots.py
```

截图脚本支持用环境变量换页面、目标语言和翻译源，例如：

```powershell
# 只截一张在线源设置页，输出 options-online.png
$env:PROVIDER="bing-free"
$env:OPTIONS_ONLY="1"
python tools/capture_screenshots.py

# 换页面和目标语言
$env:PROVIDER="local"
$env:TARGET_LANG="ja"
$env:TARGET_URL="https://developer.mozilla.org/zh-CN/docs/Web/API/Fetch_API/Using_Fetch"
$env:SHOT_PREFIX="lang-ja"
python tools/capture_screenshots.py
```

`TARGET_LANG` 可选 `zh-CN`、`zh-TW`、`en`、`ja`、`ko`、`de`、`fr`、`es`、`ru`、`pt`、`it`、`nl`、`pl`、`tr`、`vi`、`th`、`id`、`ar`、`hi`；`PROVIDER` 可选 `local`、`online`、`bing-free`、`google-free`、`mymemory`、`deepl`；`WITH_OPTIONS=1` 时会额外生成设置页截图，`OPTIONS_ONLY=1` 时只生成设置页截图（本地源是 `options.png`，在线源是 `options-online.png`）。本地模式截图脚本默认使用 `hy-mt3-1.8b` 和 8 并发，运行前请先启动对应的本地模型服务；在线大模型截图需要先在扩展里保存可用的 API 配置。

## 仓库

GitHub：<https://github.com/heshiyang1638/LingoDot>

欢迎提 Issue 或 PR；如果你接入了其他本地推理后端，也欢迎把配置方式补充到 README。
