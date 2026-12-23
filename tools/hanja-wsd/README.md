# Hanja-WSD 电脑端服务

这是 Web 2.0.7 和 2.0.9 的可选加速服务。扩展自带离线 INT8 模型，选择浏览器内置模式时无需安装此服务。

1. 解压到可写目录。Windows 安装 64 位 Python 3.12 或 3.11，安装时勾选 Python Launcher。使用 NVIDIA 显卡时请安装支持 CUDA 12.6 的驱动。
2. 双击 start.cmd。首次在当前目录创建 .venv，联网下载 PyTorch、Transformers 和作者的 Base run6 模型，合计需数 GB 空间。默认模型缓存保存在用户目录的 .cache/huggingface 中。
3. 等待窗口显示 Ready。出现 cuda 表示已使用显卡，cpu 表示正在使用处理器。运行期间保持窗口打开。停止时按 Ctrl+C。
4. 打开电脑同一台设备上的扩展弹窗，选择「汉字词消歧 → 电脑本机服务」，点击「测试」。在导入词典并开启汉字词后标注网页。无须 API 密钥。

仅接受本机回环请求。每个词最多传入左右各 120 个字符和已有的汉字候选，服务不记录原文。不要将端口代理到公网。依赖和模型下载完成后可设置 HF_HUB_OFFLINE=1 进行断网启动。

其他系统可在独立 Python 环境安装适用于本机的 torch 2.7.1 和 transformers 4.53.3，运行 python server.py。使用条款和作者信息见 NOTICE.md。
