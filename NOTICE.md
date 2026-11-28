# NOTICE / 声明

## 与目标应用的关系

本项目是一个**独立的第三方界面翻译工具**，与 DeepAI、DeepAI Code 及其关联公司**没有任何隶属、授权或背书关系**。

- 本项目不包含、不修改、不重新分发目标应用的任何可执行文件或安装包。
- 运行时不修改磁盘上的应用文件，仅在应用运行时向其渲染层注入翻译文本。
- 使用本项目不会绕过目标应用的授权、订阅或计费机制。

## 关于 `dict/` 中的词条

`dict/ui.json` 与 `dict/patterns.json` 收录的是**界面短语的中文译法**，用于在运行时替换界面上出现的英文标签。

- 这些英文短语是从用户本机安装的应用前端产物中提取的界面文本，属于短句性质的标签，不包含源代码、逻辑或文档。
- 词条的作用是「翻译」，不提供对原应用的任何替代实现。
- 如果你是该应用的权利人，并对本项目收录的短语有异议，请通过仓库 Issue 联系，我们会在确认后移除相关词条。

## 使用前提

使用本项目需自行从官方渠道获得目标应用的合法副本，并遵守其最终用户许可协议（EULA）。若 EULA 明确禁止修改运行界面或注入第三方代码，请勿使用本项目。

## 不做任何担保

本项目按「现状」提供。界面翻译可能因应用版本更新而失效，也可能造成显示异常。使用风险由使用者自行承担。

---

## English summary

This is an independent, third-party UI translation tool. It is **not affiliated with, endorsed by, or authorized by** DeepAI or DeepAI Code.

- No application binaries are bundled, modified, or redistributed.
- The app's files on disk are never altered; translation is injected into the renderer at runtime only.
- `dict/` contains short UI phrase translations extracted from a locally installed copy. No source code or logic is included.
- Rights holders may request removal of any entry via a repository issue.
- You must own a legitimate copy of the target application and comply with its EULA.
- Provided "as is", without warranty of any kind.
