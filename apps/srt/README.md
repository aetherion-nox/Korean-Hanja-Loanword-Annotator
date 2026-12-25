# 韩语 SRT 字幕标注器

当前版本为 **v2.0.4**。把韩语或双语 SRT 中的汉字词和外来语词源标进字幕，例如 `경제는 → 經濟(경제)는`、`컴퓨터 → 컴퓨터(computer)`。字幕工作台可独立安装，不需要网页版或 EPUB 版。

## 实际效果

![实际字幕工作台的处理前后对比；字幕为原创样本。](../../docs/screenshots/srt-preview.png)

实际字幕工作台的处理前后对比；字幕为原创样本。

## 功能

- 保留字幕编号、时间轴、换行、样式标签和其他语言行。
- 可用辅助字幕提供人名等上下文，输出仍是主字幕，不会把辅助轨写进去。
- 支持 UTF-8、带 BOM 的 UTF-16 和 CP949/EUC-KR；可手动选编码。输出使用 UTF-8。
- 支持进度、原文和结果预览；可停止任务并保存已经确认的部分结果。

## 安装

下载并解压 [SRT v2.0.4 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.4/Korean-SRT-Annotator-v2.0.4.zip)，按[通用安装和升级说明](../../README.md#安装和升级)在 Chrome 或 Edge 加载含有 `manifest.json` 的文件夹。升级时先备份，再在原安装路径替换文件并重新加载。

## 词典

在扩展弹窗打开「词典 / API 设置」。下载 [预制词典 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.0.10-stable/hanja_dict.zip)，解压后导入 DB；也可以直接导入[韩国国立国语院官方 JSON 词典 ZIP](https://krdict.korean.go.kr/download/downloadPopup)。常规本地标注不需要 API。

## 使用

1. 点击扩展图标，选择「打开字幕工作台」，导入要标注的 `.srt`。
2. 按需选择编码和汉字词／外来语模式。若需要辅助字幕，可另选参考文件。
3. 开始标注，检查原文与结果预览，再下载标注后的字幕。

## 模型审核

只用本地词典也能标注。若要让模型帮助区分同形词或辨认外来语，可在「词典 / API 设置」启用 API 审核，或在工作台复制手动审核提示词，将模型返回的 JSON 粘贴或导入。使用 API 时，待审核字幕及必要上下文可能发送给所选服务；手动聊天时，发送内容由你决定。

## 常见问题

- **字幕乱码？** 在文件区手动切换编码并重新读取。旧韩语字幕可试 CP949/EUC-KR。
- **其他语言行会被一起标注吗？** 工作台保留其他语言行；导出前建议对双语内容和人名抽查。
- **可以关闭工作台后再续审吗？** 刷新或关闭工作台会结束当前任务。如需中途离开，先下载已确认的部分结果。

## 更新日志

**v2.0.4：** 实验性审核要求覆盖整个复合词，并按已启用的词源类型提供组合示例。[完整发布说明](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/srt-v2.0.4)。

感谢 Kiwi、Pyodide 和韩国国立国语院《韩国语基础词典》。详见[第三方声明](../../packages/shared/THIRD_PARTY_NOTICES.md)。
