# Global Holiday Calendar: H1.5 自主数据集（隔离实现）

**状态：本地实现和固定样本验证完成；真实数据生成、全覆盖核验、正式仓库集成和生产上线尚未完成。** 这不是生产数据包。本 PR 仅在 `tools/holiday-dataset-h15/` 增加隔离工具；不修改现有运行路径、H1 分支或 Cloudflare 配置，不部署。

## 1. 基线与数据源决定

- 仓库：`mingzhangyang/global-holiday-calendar`，最新已核查 main `e24197a6bc28c98197c0d205c919303b91c690a7`（H1 squash merge）。
- H1 PR #9 已于 2026-12-11 14:51 UTC squash 合并，原 HEAD `37a981bcb4d84c415eee506da98995883d929537`。已核对合并后 main 的 9 个 overlay 输入文件 Git blob SHA 与原 H1 完全一致。本 PR 基于合并后 main，仅提供独立工具，不激活生产数据迁移。
- 现有应用年份 2015–2035；H1 常用列表实际 56 个代码，运行时还从 v3 AvailableCountries 扩展列表。README 宣称 190+，并不等同实际逐年证实的覆盖。
- 主引擎锁定 `date-holidays@3.26.0`（Node >=12；现有 CI Node 22）。`4.0.1` 的 package.json 要求 Node >=26，故不引入新版运行环境变更。
- [固定版本源码](https://github.com/commenthol/date-holidays/tree/v3.26.0)，[规则目录](https://github.com/commenthol/date-holidays/tree/v3.26.0/data/countries)，[README](https://github.com/commenthol/date-holidays/blob/v3.26.0/README.md)，[LICENSE](https://github.com/commenthol/date-holidays/blob/v3.26.0/LICENSE)，[package.json](https://github.com/commenthol/date-holidays/blob/v3.26.0/package.json)。固定 tag 的树对象 `0ca148e7630e95025988fe2fedaff072944aa2b5` 中存在 199 个两字母代码 YAML 文件，覆盖 H1 56/56 常用代码。199 是规则文件数，不是独立主权国家数或数据正确性证明；包含 IC、XK 等特殊代码。
- 锁定版本 LICENSE 与 README 将数据标为 CC BY-SA 3.0、代码为 ISC。package.json 的 SPDX 字段与数据 LICENSE 文字有出入（CC-BY-3.0）；保守遵循明确的数据 CC BY-SA 3.0 条款，并将独立授权及署名审查设为发布门槛。不得将派生数据标作 MIT，也不得把受限制的外部数据混进可再分发数据集。政府公开资料逐项检查其适用许可；公开可访问不等于允许再分发。
- [Nager 迁移说明](https://github.com/nager/Nager.Date/blob/main/doc/examples/rest-api.md)、[v4 文档](https://nagerholidays.com/api)、[托管条款](https://nagerholidays.com/legal/termsofservice)：不再选择公共 Nager API 作为核心依赖，也不选择 Calendarific 作为未经授权的自动回退。AI 只做已有文化解释，不负责确定日期。

### 静态源码证据与未验证项

| 项目 | 结果 |
|---|---|
| 固定版规则文件 | 199 |
| H1 常用代码有规则文件 | 56/56 |
| 199 个代码乘以 21 年 | 4,179 个候选组合 |
| 真实引擎已生成、审查并获准发布 | 0 个组合（无实际运行） |
| 日本规则 | [JP.yaml](https://github.com/commenthol/date-holidays/blob/v3.26.0/data/countries/JP.yaml) 包含内阁府/天文台来源、2019 特别规则及春秋分替代规则 |
| 英国规则 | [GB.yaml](https://github.com/commenthol/date-holidays/blob/v3.26.0/data/countries/GB.yaml) 包含苏格兰、北爱尔兰分支及替代日规则 |
| 美国规则 | [US.yaml](https://github.com/commenthol/date-holidays/blob/v3.26.0/data/countries/US.yaml) 引用 5 USC 6103、Juneteenth 和观测日规则 |
| 中国规则 | [CN.yaml](https://github.com/commenthol/date-holidays/blob/v3.26.0/data/countries/CN.yaml) 存在规则，年度放假、调休和临时调整需独立验证，不能把规则结果当官方发布 |

上述仅是静态源码及官方核对日期证据，不代表实际引擎结果。未来日期分为 `official`、`rule-calculated`、`mixed`；不得将 2035 计算日期伪称官方已公布。这里不提前实现 H2 的地区准确性、调休或去重算法重构。

## 2. 实际交付代码

- `lib/contract.mjs`：规范日期、国家年份、类型、地区路径、稳定 UID、规范 JSON、SHA-256。
- `lib/generator.mjs`：通过 date-holidays API 分别读取英语/本地语言，读取国家/州/更细地区；依据当地 `date` 而非 UTC `start`；检查前后年份，以正确捕捉跨年替代日。分地区记录规则和名称，保留 `global`、`subdivisionCodes`、`jurisdictions`、`substitute`。仅有已枚举州的规则不能证明全域覆盖；ISO 代码映射、语言回退、类型差异和细粒度行政区仍须人工核验。缺失规则、空结果、冲突都不能自动变为 complete。
- `appendH1Observances` 从指定的真实 H1 checkout 导入现有观测/文化日期计算函数，不重写规则；合并、冲突与真实旧 UID 一并核验。对计算观测事件的 `global` 表示原 H1 国家查询层级，不是法律意义的全国假日。
- `scripts/generate.mjs`：批量生成候选数据并输出 `audit.json`，枚举固定规则目录、实际引擎目录、H1 56 个常用代码和经提供的历史国家列表的并集，不悄悄丢失任何代码。必须使用真实锁定依赖、H1 checkout 和干净的 tracked 文件。可接受经过独立授权审核的逐年官方校正，绑定原候选哈希。生成阶段永远不输出生产发布清单。
- `lib/release.mjs`、`scripts/release.mjs`：独立审查每个旧国家/年份、全部日期与字段、旧 UID、获准增加 UID、许可证及署名。发布仅在所有年份 2015–2035 都通过后完成。任何缺口输出 BLOCKED.json，不产生可激活 manifest。按版本输出只读分片、原许可证、依赖锁、完整署名和哈希，最后输出 PIN.json。此处的 reviewed 字段代表真实独立审批，而不是程序自动填写；测试审批仅存在于测试 fixture。
- `lib/worker-dataset.mjs`：Cloudflare R2 读取层。运行时完全不调用在线节日提供者；固定版本及 manifest SHA-256，按分片 SHA-256 校验；同版本已验证缓存可用，缺失/坏数据/超时返回 unavailable。缓存命名空间含版本与 manifest 哈希；永不缓存不完整响应。预览候选只可显示 partial。未知但不在已核验发布清单中的国家为 unsupported。
- `integration/stage-h1.mjs`：实际 H1 文件的已核对 Git blob SHA 锚定转换程序，生成独立 overlay，不修改原仓库。为 `worker/holidays.js` 和 `/api/countries` 接入 R2，保留 H1 API/ICS 路径及 UID 公式，新增版本化浏览器缓存和归属署名 GET 路由。尚未在完整 H1 checkout 上执行；只对转换逻辑固定样本测试。旧 `countries.js` 的 Nager helper 为 H1 原直接测试暂保留，转换后的正式路由无调用；正式集成时删除该死代码并改写旧供应商 mock 测试。不得把 overlay 直接发布。
- `scripts/smoke.mjs`：指定实际已获准预览/生产地址才执行，仅发 GET，验证版本、国家列表、署名、2015/2019/2027/2035、官方样本和 ICS UID。未执行远程 smoke。

### 数据组织

```
datasets/<immutable-version>/manifest.json
datasets/<immutable-version>/holidays/JP/2027.json
datasets/<immutable-version>/holidays/GB/2027.json
datasets/<immutable-version>/holidays/US/2035.json
datasets/<immutable-version>/LICENSE.txt
datasets/<immutable-version>/attribution.txt
datasets/<immutable-version>/dependency-lock.json
```

每个分片为规范化的内部契约；manifest 绑定逐项完整性、发布库存、日期依据和分片哈希。独立审查须保留每项来源引用及授权证据；归属信息通过 `/api/holiday-dataset/attribution` 展示，正式接入时还需在 About/数据下载页面增加可见署名。派生数据与代码许可证分离。R2 不覆盖旧版本路径；版本切换为配置 pin 变化而不是覆盖对象。所有写操作仅发生于本地生成输出目录。

## 3. 本地运行（需要网络和真实 H1 checkout）

当前环境的 GitHub clone 与 npm registry 均 DNS 失败：无法安装 date-holidays 或完整仓库依赖。没有锁文件，不伪造其内容。下列命令未执行真实引擎生成；在联网环境先生成并审核 lockfile，后续使用 npm ci 重现。

```sh
# 从仓库根目录进入 tools/holiday-dataset-h15；生成 lock，审核，再安装
npm install --package-lock-only --ignore-scripts
npm ci --ignore-scripts
npm run check
npm test
# 先跑真实候选，不需要虚构旧库存；历史库存可用授权来源补充
npm run generate -- ./candidate-output /path/to/h1-isolated-checkout ./config/inventory.candidate-only.json
# 若有经过授权审核的历史库存与官方修正：
npm run generate -- ./candidate-output-reviewed /path/to/h1-isolated-checkout ./old-inventory.json ./corrections
```

`generate` 强制合并后 H1 main `e24197a6bc28c98197c0d205c919303b91c690a7` 或其后代；该提交为 squash merge，原 PR HEAD 不再作为祖先门禁。候选 `audit.json` 必须检查全部组合、引擎目录缺失、日期、地区和官方样本，不是只看进程退出码。任何候选缺失需补充合法来源或如实记录并保持发布阻断。

发布前，取得**合法保存、完整、授权可用**的既有国家列表和旧订阅快照，填入 `old-inventory.json`（`reviewed: true, reference, reviewer, countries:[{code,name,popular}]`）。若无此证据不能凭估算发布。逐项审查填写 `reviews/<country>/<year>.json`；示例 `config/review.example.json` 所有审查默认 false。若官方数据需要校正，`corrections/<country>/<year>.json` 结构：`country, year, baseSha256, reference, reviewer, license, redistributionApproved, holidays`；完整替换记录必须逐项核对，不能仅修改日期而丢失观测、地区或名称字段。所有新增 UID 必须具体确认。若名称/日期变化导致旧 UID 消失，发布器直接阻断，输出差异供制定明确迁移映射。不能把旧 UID 快照缺失自动视为无旧订阅。发布被阻断时，`release` 返回 2，并把缺口明细写到 `<输出目录>.BLOCKED.json`，不留下 `.staging` 目录，可修复后直接重跑。

```sh
# 独立许可证审查文件须由真实审查者填写，勿使用测试值
npm run release -- ghc-2027.01 ./candidate-output-reviewed ./old-inventory.json ./reviews ./license-review.json ./release-output
# 仅在 H1 合并、重新确认基线后，生成独立 overlay（不写原仓库）
node integration/stage-h1.mjs /path/to/verified-h1-checkout ./integration-overlay
```

## 4. 测试和真实覆盖

`npm run check`：通过，Node 22.16.0。`npm test`：UTC+14 75/75、UTC-11 75/75。合计 150 次成功。PR 提交前重新运行上述命令，75/75 + 75/75 通过；Node 原生测试文件使用 `.node-test.mjs`，避免被仓库 Vitest 自动发现。原始隔离交付包包含测试日志。合成引擎明确为 fixture，不等于 date-holidays 实际输出。模拟三国各 21 年（63 个组合）用于验证整套发布和 R2 读取流程，未输出为真实数据。固定官方日期来自日本内阁府、GOV.UK 和 OPM，详见 `config/official-checks.json`；这些日期的适配器测试通过，不宣称供应商实测。测试包括跨年、错误日期、未知类型、语言错配、地区字段、旧 UID、缺失授权/覆盖、不可变分片及 manifest、缓存串版、R2 超时和坏数据、署名，以及 H1 overlay 转换。

未跑：真实 date-holidays 199 国逐年生成、真实旧订阅 UID、原仓库 npm ci/lint/typecheck/Vitest/build/Playwright、Cloudflare Worker bundling、实际 R2/预览/生产。真实官方全量对照和行政区规则准确性属于后续数据审查与 H2，不应凭样本自动声明完成。

## 5. Cloudflare 接入、上线与回滚（计划；均未执行）

1. H1 #9 已合并；正式接入前再次核对 main。依据新基线审查 overlay，移除已失效的 provider helper，改写所有旧 Nager/Calendarific mock 测试，完成前端版本同步和 About 署名。确认网站未改变原日历范围、旧链接、搜索、SEO、AI 已存在节日校验和 ICS URL。正式代码需同时包含 H1 的 partial/unavailable/unsupported/stale UI 逻辑。
2. 依赖锁及真实生成审查通过，得到不可变 release、PIN.json 和旧 UID 对照。核对 manifest 每个分片、大小、R2 请求量、容量，验证数据许可及署名公开展示。先不上传生产。
3. 经明确批准后建立独立预览 Worker/R2 bucket 与绑定 `HOLIDAY_DATASET`（原 `wrangler.toml` 中 workers_dev 和 preview_urls 均关闭，因此不能假设现有公开 preview）。设置预览 `HOLIDAY_DATASET_VERSION`、`HOLIDAY_DATASET_MANIFEST_SHA256` 和构建时 `VITE_HOLIDAY_DATASET_VERSION` 一致。只上传已审核的不可变路径；先分片/署名/锁文件，最后 manifest；读取校验通过后才改 pin。不得覆盖同名版本。完整本地验证 `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`。
4. 只读冒烟示例（需要明确提供已授权的 URL；不会修改远程配置）：

```sh
node scripts/smoke.mjs https://PREVIEW-ORIGIN ghc-2027.01 ./old-inventory.json ./reviews
# 人工核对失败响应：在隔离的本地模拟/专用预览环境人为配置无效 pin，不能破坏生产。
# 正常数据源：GET /api/countries、/api/holidays?country=JP&year=2027&scope=all
# GET /api/holidays.ics?country=JP&year=2027&years=1&scope=all
# GET /api/holiday-dataset/attribution
```

预览额外验证：`scope=public` 和 `scope=all`，多国多年份订阅，部分/不可用均不能返回 ICS 200；不存在版本或分片返回 503/no-store，不覆盖完整缓存；浏览器旧版 localStorage 不作新版本完整数据；与 2027 JP、GB、US 官方样本与历史和远期结果一致。

5. 仅经批准后生产上传新不可变版本、同步切换 Worker 与静态资源；对 `holiday.orangely.xyz` 和 `holidays.orangely.xyz` 分别做相同只读冒烟。不得改变旧 ICS URL；验证实际订阅 UID 无非预期消失。保留合法的前一代非 v3 版本与对应前端构建产物，回滚只需把版本 pin、manifest hash、前端版本同步改回已验收版本。首次迁移若没有可靠的非 v3 旧版本，不能假装具备长期回滚能力；错误时返回明确 503，修复发布，绝不能以 2027-01-31 后已退役的 v3 为长期回滚目标。

## 6. 生产阻断清单

- H1 已合并；本独立准备 PR 不应用 overlay。正式激活仍需真实数据验证及完整集成验收。
- 容器 DNS 阻断真实 GitHub clone 与 npm 安装，实际依赖 lock、生成数据及原仓库测试缺失。
- 缺少已授权的旧库存/订阅快照；全覆盖、真实 UID 迁移尚未验证。
- date-holidays 规则覆盖、未来推算、地区层级及名称回退还未逐项核准；校正源许可和实际署名需要审查。
- overlay 是源代码锚定接入草案，不是已在真实完整仓库应用和测试的补丁。正式集成需要更新原有 provider mock 测试，并补充失败/状态/搜索/SEO/ICS E2E 验收。
- 未上传 R2，未部署，未修改生产配置，未购买服务或联系供应商。

结论：自主数据集的生成、审查发布、不可变存储读取、缓存与订阅保护已具备可执行隔离实现。不能在尚未实际生成和验证真实数据时把 H1.5 标为完成或上线。

## Phase 2: real-engine candidate audit

See [REAL-DATA-AUDIT.md](REAL-DATA-AUDIT.md) for upstream fixture evidence, full official 2027 date-set comparisons, the independent shard read-back and timezone audit, test results, and the untriggered candidate-only CI workflow. Real-engine generation has since been run locally: 4,179/4,179 country-years produce candidates, with 321 shards carrying review issues; see the audit file for details. No release or production switch is implied.

### PR #10 release-gate contract (supersedes older examples)
- Each country/year review must contain **two independently authorized and complete** snapshots under `uidScopes.public` and `uidScopes.all`, each with exact reviewed additions. A public-to-extended reclassification can retain the all-feed UID but must block publication if the public subscription loses it. Empty snapshots require separate documented reasons. Smoke checks exercise both API and ICS scopes.
- Regenerate candidate artifacts using this revision (older audit.json lacks the license hash). Independently inspect the candidate directory with the approved source commit. Copy the audited `repoHead`, `lockSha256`, `licenseSha256`, and `auditSha256` into `candidateRun` in the license and every shard review; the release script repeats inspection and checks each exact candidate digest. Record the actual lock's package license in `packageLicense`. The current npm lock declares ISC AND CC-BY-3.0, whereas the dataset contract says CC-BY-SA-3.0; the reviewer must explicitly verify the actual upstream data terms, attribution and redistribution before approving. This gate does not establish legal permission.
- Configure all four pins from PIN.json, including `VITE_HOLIDAY_DATASET_MANIFEST_SHA256`, in preview and rollback. Search edge cache keys and successful response identity are bound to version and manifest digest, and the browser rejects a mismatched release. No overlay is applied or published by these changes.
