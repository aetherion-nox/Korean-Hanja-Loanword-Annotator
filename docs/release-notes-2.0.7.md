## 网页标注器 2.0.7 预发布版

基于 [2.0.6 正式版](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.0.6-stable)，保留整页标注启动优化。此版本用于试用汉字词消歧。

### 浏览器直接使用

1. 下载 Korean-Web-Annotator-v2.0.7.zip 并解压。备份原目录，覆盖安装或加载包含 manifest.json 的文件夹，刷新网页。若曾安装 Hy-MT2 预发布版，建议先备份再清空旧扩展目录内容，保持目录路径不变后放入新版。
2. 沿用已导入的韩语词典。首次使用可下载 hanja_dict.zip，解压后在引擎设置中导入 DB。
3. 在扩展弹窗勾选「汉字词」，将「汉字词消歧」切换到「浏览器内置 · 离线 · INT8」，点击「一键标注整页」。权重已包含，无需配置密钥或另开服务。首次加载需要时间，手机可能较慢或受内存限制。
4. 选择「沿用引擎设置」即可恢复之前的 API、手动或纯词典模式。默认不会切换现有用户的审核方式。

### 可选的电脑加速

需要本机 NVIDIA CUDA 时，另下载 Hanja-WSD-Desktop-v2.0.7.zip，解压到独立目录。Windows 安装含 py 启动器的 64 位 Python 3.12 或 3.11 和支持 CUDA 12.6 的显卡驱动。双击 start.cmd，首次会联网安装 PyTorch 和下载原模型，需数 GB 磁盘空间。出现 Ready 后保留窗口，选择「电脑本机服务」，点击「测试」查看实际设备。CUDA 不可用时使用 CPU。服务只监听 127.0.0.1:18791，关闭窗口即停止。

### 范围及限制

- 只在已有 2 至 64 个不同纯汉字候选的 2 至 8 音节歧义词中选择。保留本地已确定的标注和外来语词典结果。人名风险、固有词竞争、混种词、低分和词典缺项保留原文。不会让模型自由生成词源或修复分词。
- 模型使用目标附近的上下文。最高候选相对概率低于 0.80 时保留谚文。该分数不等于真实正确率。诊断面板显示候选数、设备与批次用时。
- 浏览器模式使用 ONNX Runtime Web 的 WASM CPU 推理，未调用手机 NPU。电脑模式把候选和附近上下文发给本机服务。两种模式均不向云端审核接口发送正文。
- 模型和原始方法来自 [Qifeng Xu](https://shan.ink) 的 [Hanja-WSD Base run6](https://huggingface.co/LinkinShan/hanja-wsd-base) 和 [hanja-wsd](https://github.com/Evsio0n/hanja-wsd)。模型及 INT8 转换版本采用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)，仅限非商业用途。详见 wsd/NOTICE.md。
