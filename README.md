# AegisAI

一个面向已有 SARIF 告警的本地研判工作台。模型给出处理建议，审核人决定是否接受变更。系统在内置配置副本上跑回归检查，导出带证据和参考来源的报告。

## 快速运行

**直接演示**　用近期版本的 Edge、Chrome 或 Firefox 打开 `dist/AegisAI.html`。所有脚本、样例、分类器权重和知识库均已打包。无需联网、安装依赖或设置 API Key。嵌入式文件预览可能禁用脚本，遇到这种情况请下载到本机后双击打开。

**使用 Python 复核**　解压整个目录，在 Windows 双击 `start.cmd`。也可以在项目根目录运行下列命令。要求 Python 3.10 或更高版本，无第三方包。终端打印实际地址，只绑定本机回环接口，按 Ctrl+C 停止。

```powershell
python run.py
```

如需指定端口且不自动打开浏览器，可用 `python run.py --port 8790 --no-browser`。端口被占用时程序会尝试使用空闲端口。若本机限制回环通信，请使用独立版。

## 三分钟演示

| 时间 | 操作 | 观察重点 |
|---|---|---|
| 0:00–0:35 | 在工作台选择 AG-001，点「执行轨迹」 | 原始规则、位置、BM25 命中、三类分数与决策特征 |
| 0:35–1:20 | 查看修复方案，选「审核补丁」和「批准并验证」 | secure 从 false 变为 true，输出新增 Secure，其他字段保持不变 |
| 1:20–1:45 | 选择 AG-004，点「人工复核」，保留待复核并填写需要补充的证据 | 同一条告警保留初始建议与人工说明 |
| 1:45–2:20 | 进入模型评估，点「只看错例」，将阈值从 60% 调到 90% | 转人工数量从 12 增至 21，描述审核成本 |
| 2:20–3:00 | 恢复 60%，进入审计报告，分别导出 Markdown 与 JSON | 查看来源、处置和检查结果。JSON 还包含获批的 JSON Patch |

演示结束后，运行设置中的「重置示例项目」可以清空示例处置和日志。单条记录可用「撤销处置」恢复。操作记录保存在浏览器本地，隐私模式或文件协议下的存储能力取决于浏览器。

## 项目范围

- 内置一个虚构项目 aurora-api，含 12 条合成告警、6 份可审核配置补丁、8 条 OWASP 参考摘要。
- 读取 SARIF 2.1.0 常用字段，支持多 run、ruleIndex、artifact 索引、规则默认等级、消息、首个物理位置和选定的 CWE 标签。按 error / warning / note 或 none 映射为高、中、低。该显示等级不代表 CVSS。
- 文件最大 2 MB，最多 50 个 run、500 条结果。跳过 pass 和 notApplicable。当前仅支持这一部分 SARIF 字段。
- 外部报告只在当前页面内存中处理，切换项目或刷新前请导出。路径按文本展示，不会读取本地文件。片段只作限长预览，不纳入模型输入与报告。基于正则的有限遮盖无法覆盖所有敏感内容，导入前需清理密钥与隐私数据。
- 补丁从六份固定策略模板中选取。只有应用内置数据可以使用模板，重新导入 `data/aurora.sarif` 也只可人工复核。回归测试覆盖配置示例，不能推断真实程序已经修复。
- 独立版每项有 3 个 JS 检查。服务版增加 3 个 Python 检查，分别检查旧样例不合规、目标策略生效和无关配置保持不变。任何一侧失败都不会标记为通过。补丁仅在内存副本上应用。
- 不对外部目标执行探测，不执行导入的源码或命令。程序没有账户系统、多用户隔离或生产部署配置。

## 研判方法

在 `aegis/model.py` 中以中文二元、三元字符和英文单词为特征，构造 L2 归一化的 TF-IDF 向量，通过 22 轮确定性随机梯度下降训练三分类 Softmax 模型。浏览器加载同一组权重。模型输入为报告证据文本。最高类别分数小于阈值或命中词表的不同特征少于两个时转人工。分数没有经过概率校准。模型主要学习文本线索，不理解代码语义。

检索器将规则名、标题、CWE 和消息组成查询，对本地规范摘要建立倒排索引并以 BM25 排序，返回最多两条参考。分类器不使用检索分数，检索结果用于解释及可选的模型复核。执行轨迹中的特征按正向权重贡献排列。

### 可选的本地大模型复核

已安装 Ollama 且有支持结构化输出的本地模型时，在 PowerShell 运行下列命令。将占位值换为本机已有的模型名。默认不调用模型。

```powershell
$env:AEGIS_MODEL = "本地模型名"
python run.py
```

启动后对示例告警点「模型复核」。程序只连接 `127.0.0.1:11434/api/chat`。先让模型在检索候选中选取规范并决定是否读取样例，再由 Python 校验并提供白名单内的材料，第二次请求输出判定、摘要与引用。每次处理最多两次请求，每个连接的超时设置为 22 秒。额外字段、无效枚举、越界引用和无法提供的样例均会被拒绝。模型结果只能作为第二意见，不能改变人工决策或执行补丁。读取外部报告时不开放模型复核。

这里使用自编排的受限工具选择和状态转换。未引入 LangGraph、向量数据库、容器或通用代码执行器。模型适配器测试使用模拟响应，不包含模型权重下载或真实大模型推理成绩。

## 复现实验与测试

```powershell
python build.py
python -m aegis.model
python -m unittest discover -s tests -v
node --test tests/engine.test.js tests/views.test.js
```

构建脚本重新训练模型，并写出独立 HTML、样例、模型参数及验证指标。Node.js 仅供开发测试使用，推荐 20 或更高版本。Python 测试覆盖模型、样例、模拟模型应答和内存中的 HTTP 请求处理。Node 测试覆盖分类一致性、检索、导入边界、模板隔离、视图函数及处置流程。它们不替代浏览器兼容性测试、真实 HTTP 联调或真实模型测评。

| 阈值 | 预测正确 | Macro F1 | 进入人工复核 |
|---|---:|---:|---:|
| 45% | 29/30 | 0.967 | 11 |
| 60%（默认） | 28/30 | 0.935 | 12 |
| 75% | 25/30 | 0.837 | 15 |
| 90% | 19/30 | 0.628 | 21 |

训练集 72 条、验证集 30 条，均为人工构造的中英文合成短句。两组没有完全相同的文本，但措辞和主题接近。阈值比较使用同一验证集，无独立外部测试集。请勿将这些结果写成真实项目漏洞检出率、误报消除率、线上提效或大模型性能。更多细节见 `docs/INTERVIEW.md`。

## 代码入口

| 路径 | 功能 |
|---|---|
| web/engine.js | SARIF 解析、TF-IDF 推理、BM25、配置检查、评估 |
| web/workbench.js | 告警与证据视图、工作台状态 |
| web/views.js | 报告、评估中心、知识库和模态框 |
| web/app.js | 导入导出、审核、状态切换与可选服务请求 |
| aegis/model.py | 训练、预测和指标复算 |
| aegis/fixtures.py | 可审查的内置规则、配置与规范来源 |
| aegis/advisor.py | 本地模型复核、只读工具、输出校验 |
| aegis/checks.py | 独立的 Python 样例行为检查 |
| build.py / run.py | 打包和可选本机 HTTP 服务 |

## 资料

内置中文知识卡为项目自编摘要，原文来源可在知识库中逐条打开。

- [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
- [OWASP Error Handling](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
- [OWASP HTTP Headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)
- [GitHub 对 SARIF 的字段说明](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support)
- [Ollama 结构化输出文档](https://docs.ollama.com/capabilities/structured-outputs)
