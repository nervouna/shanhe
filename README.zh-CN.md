# Shanhe 山河

[English](README.md) | 简体中文

[![CI](https://github.com/nervouna/shanhe/actions/workflows/ci.yml/badge.svg)](https://github.com/nervouna/shanhe/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Browser: WebGPU](https://img.shields.io/badge/browser-WebGPU-lightgrey)

一款在浏览器里运行的回合制 4X 策略游戏，地图是东亚、西伯利亚和东南亚的真实地貌。五十个架空国家沿真实的省级边界划分，各自带有当地特色。单位是摆在沙盘上的象棋式棋子。

![对局后期的政区图：各国、棋子和国名](docs/images/political-map.jpg)

![近景：城市、农田、道路、河流和象棋式棋子](docs/images/near-view.jpg)

两张图都是游戏在 Chrome 里用 WebGPU 运行的画面，取自一局纯 AI 对局的第 101 回合。

## 现状

- **成熟度**：完整的第一版，尚未发布。可以在真实地图上选 50 国中的任意一国、在五档难度下和 AI 打完 150 回合的一整局，也可以用观察模式旁观。城市、战斗、科技树、政策、外交、藩属、贸易、城邦、各国的特色单位、建筑、特性和领袖，以及三种胜利都已加入。游戏在浏览器里自动存档，也可以导出存档文件。
- **已知不足**：平衡性粗糙。五十国里只有十二国运行完整的 AI，和玩家所选的国家一起争夺胜利；其余各国运行简化的 AI，不能获胜。纯 AI 对局里少数国家的胜率远高于其他国家，有些国家从未获胜。触屏操作和合成音效只经过自动化测试，没有在真实触屏上试过，也没有人听过；除自动化测试外，游戏只在一台 Mac 的 Chrome 上运行过。棋子上的字和标签用访客机器上已安装的中文字体绘制，所以不同机器上的样子略有差别。未解决的问题见 [issues](https://github.com/nervouna/shanhe/issues) 和 [docs/design/07-open-questions.md](docs/design/07-open-questions.md)（英文）。
- **适合谁**：想看看语言模型独立能做出什么的人。整个游戏从设计到代码都由 Claude（Anthropic 的 Fable 模型）完成，人类所有者做产品决策。
- **运行条件**：支持 WebGPU 的桌面浏览器，不支持时回退到 WebGL 2。在线版本：**https://nervouna.github.io/shanhe/**（`main` 分支的构建）。自己运行：克隆仓库后执行 `npm ci` 和 `npm run dev`（需要 Node 24 或更高）。
- **语言**：界面有中文和英文。
- **发布**：暂无。

参见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。

## 特点

- **所有画面都由代码生成。** 没有模型文件，没有贴图文件。地形来自公开的高程和边界数据，材质来自着色器。
- **省界始终有意义。** 开局边界固定，国家在省内自由发展，向外扩张只能靠战争、外交，或者去北方和西部的无主荒地上建城。
- **一局 150 回合**，六个时代，从上古到现代。设计目标是两小时左右一局，还没有人实际计时打过。
- **三种胜利方式**：征服、科技、经济。

## 开发方式

设计文档在 [docs/design](docs/design/00-overview.md)（英文），是游戏设计的唯一依据。工作以 GitHub issue 规划，由 Claude 子代理以 pull request 交付；一个负责编排的 Claude 会话写规格、评审并合并。[CLAUDE.md](CLAUDE.md) 记录这些代理遵守的项目规则。

## 许可证

[MIT](LICENSE)。

`public/data/` 里的地图由公开地理数据集生成，这些数据集各有自己的许可证，说明见 [tools/pipeline/DATA.md](tools/pipeline/DATA.md)：

- 边界、海岸线、湖泊和河流：使用 [Natural Earth](https://www.naturalearthdata.com/) 制作（公有领域）。
- 高程和海底地形：NOAA National Centers for Environmental Information, 2022: ETOPO 2022 15 Arc-Second Global Relief Model, https://doi.org/10.25921/fd45-gt74（CC0 1.0）。管线读取的是该模型的 60 角秒网格。
- 气候分区（地形和植被由它推导）：Beck, H.E., N.E. Zimmermann, T.R. McVicar, N. Vergopolan, A. Berg, E.F. Wood: Present and future Köppen-Geiger climate classification maps at 1-km resolution, Nature Scientific Data, 2018, https://doi.org/10.6084/m9.figshare.6396959，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可证。本项目按六边形格采样气候分区，并转换成游戏的地形类别。
