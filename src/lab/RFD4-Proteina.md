# RFD4-Proteina

> 论文在四类计算设计任务上进行了系统评估，分别是蛋白质 binder、小分子 binder、酶活性位点支架和 DNA binder

## 0. 基本路径

**0.硬件/系统自检**
检验：`x86_64` Linux、Python 3.12、`nvidia-smi` 正常、驱动支持 CUDA 12 或 13
**1.`git clone` + `make setup`**
检验：生成 `.venv`、`.env.local`、`DATA_PATH`，权重进 HF 缓存
**2.冒烟：`inference_experiment=quickstart`**
检验：`runs/<name>/inference_samples/<id>/<id>_generated.cif` 出现
**3.写 `binder.yaml`（load → contig → conditions 三段式）**
检验：`scripts/write_condition_spec_cifs.py` 能生成 CIF 且无报错
**4.正式生成（`num_replicates` / `batch_size` / `recycle_strategy`）**
检验：每个输入产生 N 个设计
**5.打开 `metrics_tags`（需 AF2/OF3 oracle）**
`inference_metrics/per_example_metrics.csv` 生成
**6.归档：seed、`hf_ckpt_revision`、`hydra_outputs/` 配置快照、CSV**
检验：可重新依据相同参数跑

---

## 1. 前置条件与硬件

---

## 2. 安装与权重落地

---

## 3. 关键文件与组件清单

### 3.1 仓库目录骨架

```text
RFD4-Proteina/
├── .env.local                 # 机器相关配置（git 忽略，setup 生成）
├── .env.local.example         # 模板
├── Makefile / setup.sh        # 安装入口
├── Dockerfile
├── pyproject.toml             # 依赖、extras、Torch 约束
├── configs/
│   ├── inference.yaml         # ★ 运行时"哪个模型是 SOTA"的唯一真源
│   ├── inference_experiment/  # quickstart / TEMPLATE / beam 等实验预设
│   ├── metrics/               # 指标、oracle、pass criteria、pre-oracle filter
│   ├── experiment/            # 训练实验配方
│   └── releases/              # 发布 checkpoint 的训练配方（仅存档）
├── data/benchmarks/           # monomer / mcsa / small_molecule_binder / ...
├── docs/examples/inputs/      # 含 5o45_cropped.cif.zst（PD-L1 示例）
├── examples/antibody_design/  # VHH 示例配置与结构
├── scripts/                   # 下载、启动、写 CIF、装打分环境
├── src/rfproteina/            # 源码：generate / evaluate / conditions / metrics / af2 / af3
├── hydra_outputs/             # Hydra 配置快照（不在 out_dir 内）
└── runs/<run_name>/           # 生成结果与指标
```

### 3.2 必读文件表

| 路径                                                          | 作用                                                                                            | 什么时候动它                                      |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `.env.local`                                                | `DATA_PATH`、`AF3_IMAGE`、`AF3_MODEL_DIR`、`AF3_JAX_CACHE_DIR`、`FOLDSEEK_EXEC`、镜像/缓存设置           | 换盘、换 oracle、换 foldseek 时                    |
| `configs/inference.yaml`                                    | 默认 `hf_ckpt_path=nvidia/RFD4-Proteina`、`hf_ckpt_revision`、`ckpt_name`、`autoencoder_ckpt_path` | 换权重/复现实验时（优先用命令行覆盖，不改文件）                    |
| `configs/inference_experiment/TEMPLATE.yaml`                | 三种跑法的模板：实验配置 / CLI 覆盖 / 外部配置文件                                                                | 想固定一套参数时复制它                                 |
| `configs/inference_experiment/quickstart.yaml`              | 首次冒烟预设：关指标、关 compile 预热、只出 1 个设计                                                              | 不改                                          |
| `configs/metrics/all_metrics.yaml`                          | 默认注册 53 个指标/oracle/判据/过滤器                                                                     | 加自定义指标时叠加                                   |
| `configs/metrics/refolding_oracles/{af3,of3,af2}.yaml`      | 选择 refold oracle                                                                              | 换 oracle 时用 `metrics/refolding_oracles=of3` |
| `data/benchmarks/*`                                         | 现成的 annotated CIF 输入（monomer/MCSA/SM binder…）                                                 | 只读                                          |
| `docs/examples/inputs/5o45_cropped.cif.zst`                 | PD-L1 binder 示例输入                                                                             | 只读                                          |
| `scripts/download_assets.sh`                                | 手动下载权重/benchmark/OF3                                                                          | 离线或 pip 安装后                                 |
| `scripts/setup_search_envs.sh`                              | 补装 AF2/AF3 打分环境                                                                               | setup 时跳过了就用它                               |
| `scripts/write_condition_spec_cifs.py`                      | 把 YAML/JSON spec 物化成 annotated CIF                                                            | 上 GPU 前检查输入                                 |
| `scripts/launch_generate.sh`                                | SLURM 数组作业入口                                                                                  | 多卡/排队时                                      |
| `src/rfproteina/generate.py`                                | `rfd4-generate` 入口                                                                            | 读源码定位行为                                     |
| `src/rfproteina/inference_utils/condition_spec.py`          | YAML spec → CIF 的核心解析                                                                         | 排查 contig/conditions 报错                     |
| `examples/antibody_design/`                                 | VHH 战役配置（含 hotspot 采样、high/front_loaded）                                                      | 做抗体/纳米抗体时                                   |
| `$HF_HOME`（默认 `~/.cache/huggingface`）                       | 权重缓存                                                                                          | 空间不足时迁移                                     |
| `$DATA_PATH/flow_checkpoints`、`ae_checkpoints`、`openfold3/` | 原生 checkpoint / oracle 资产                                                                     | 用本地 ckpt 时                                  |
| `hydra_outputs/`                                            | 完整解析后的配置快照                                                                                    | 复现时归档                                       |

### 3.3 模型权重-成对使用

| 文件                                           | 角色                                  | 说明                                                          |
| -------------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `rfd4-proteina-flow-release-2026-10-19.ckpt` | 去噪器（flow-matching）                  | 生成/搜索/评估的主力；支持无条件、motif、酶、各类 binder、folding、inverse folding |
| `rfd4-proteina-ae-release-2026-10-19.ckpt`   | 自编码器（32 维 latent/残基）                | 固定 latent 空间，必须与去噪器配对                                       |
| HF bundle `nvidia/RFD4-Proteina`             | `config.json` + `model.safetensors` | `hf_ckpt_path` 默认指向它；`hf_ckpt_revision` 固定 commit           |
| `adapter_path`（可选）                           | PEFT/LoRA 适配器                       | 只能叠加在微调时的同一对基座权重上                                           |
| OpenFold3 运行时/权重（可选）                         | refold oracle                       | 不是生成权重，只服务打分与 search                                        |

> **search checkpoint** 指采样轨迹上的分支点（步数），与模型权重 checkpoint 无关。

---

## 4. 输入体系：三种路线与 YAML 三段式

>annotated CIF 概念、YAML 三段式、`contig` 语法、selection 语法、条件注解表、4 个模板、14 条输入要点

### 4.1 唯一真正被模型读取的格式：annotated CIF

annotated CIF = 普通 mmCIF + 额外列（条件注解）。三条制作路线最终都落到它：

| 路线                                         | 适用                         | 产物                    |
| ------------------------------------------ | -------------------------- | --------------------- |
| YAML/JSON condition spec                   | 问题本身是"数据"，要模板化/进版本库        | 内存中直接生成 annotated CIF |
| Python API                                 | 批量变体、两体条件（如碱基配对）、纯 de novo | 写盘 annotated CIF      |
| Agent skill（`rfd4-proteina-annotated-cif`） | 从自然语言/已有结构起草与改 CIF         | annotated CIF         |


要点：
- PyMOL 能打开 annotated CIF（拓扑正常），但**看不到**条件列；要看条件得用 `ANNOTATED_CIF` 预设解析。
- 配体 / PTM / 非天然残基必须核对 **键级、芳香性、形式电荷、共价/金属配位键**——模型把它们当特征读。
- `.pdb` 会被拒绝（键与电荷不可靠），先 `parse` + `to_cif_file` 转 CIF。

### 4.2 YAML 三段式（顺序：load → contig → conditions）

```yaml
pdl1_binder:                                   # ① 你起的名字（非保留字）
  input: docs/examples/inputs/5o45_cropped.cif.zst
  input_as_annotated_cif: false                # ② 是否复用已有标注
  contig: "50-120, /0, A17-131"                # ③ 裁剪 + 插入可变段
  conditions:                                   # ④ 在 contig 结果上设条件
    C_CRDGRP: {1: [{select: "sel('A/*/*/[N,CA,C,O]')"}]}
    C_SEQ:    {true: [{select: "sel('A')"}]}
```

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `input` | 路径 / 路径列表 | **必填** | `.cif` / `.cif.gz` / `.bcif`；列表会合并，链 ID 不得冲突；**相对路径以 spec 文件所在目录为基准** |
| `input_as_annotated_cif` | bool | `false` | `false`：当原始结构清洗（补重原子、MSE→MET、忽略旧条件）；`true`：保留旧条件继续编辑 |
| `contig` | string | 保留全部 | 一次完成"裁剪 + 插入"；**必须至少保留一个 preserved segment** |
| `conditions` | mapping | 无 | 作用于 contig 之后的结构 |
| `global_args` | 保留顶层键 | — | 其中的顶层字段成为文件内所有设计的默认值 |


### 4.3 `contig` 令牌表

| 令牌 | 含义 |
|---|---|
| `/0` | 链断裂：结束当前输出链，自动分配新链 ID |
| `A42-48`、`AA52` | **保留段**：按原始 `chain_id` + `res_id` 保留；范围只能从小到大；输出链 ID 不变 |
| `E1:2-20` | **命名可扩展段**：长度可变的占位符，名字成为 `res_name`（唯一、不能叫 `MASKED`），供 `conditions:` 选择；尾缀 `P`/`R`/`D` 指定链类型 |
| `20-30`、`10R` | 未命名可扩展段（同样支持长度范围与类型后缀） |

规则：

1. **链归属按"run"整体决定**：两个 `/0` 之间是一个输出链；若该 run 含保留段，整段（包括它前面的可扩展段）都归该保留段所在的链。  
   例：`A1-10, /0, E1:1-20, B1-10` → `E1` 落在链 B。
2. 无保留段的 run 获得新链 ID，类型默认 `P`。
3. **`res_id` 用原始 mmCIF `label_seq_id`**（不是 `auth_seq_id`）。PyMOL 里请先 `set cif_use_auth, off`，否则编号对不上。
4. 输出 `res_id` 会从 1 重新连续编号；**条件里的 `res_id` 仍按原始编号解析**。

### 4.4 `select:` 选择语法（AtomWorks 查询串）

```yaml
# 路径写法：chain/res_name/res_id/atom_name，尾部字段缺省为 *
select: "sel('A/*/[45, 46, 82]')"
select: "sel('A/*/56/[CG,OH]')"

# 查询写法：对任意注解的 Python 布尔表达式
select: "is_ligand and not is_protein_backbone"
select: "chain_id == 'A' and res_name != 'LINK'"
```

| 写法      | 示例                                       | 注意            |
| ------- | ---------------------------------------- | ------------- |
| 残基列表/区间 | `[10-20]`、`[10,20,130]`、`[1-30,120-150]` | 括号内可混合        |
| 骨架      | `sel('B') and is_protein_backbone`       | 只固定骨架，避免序列泄漏  |
| 原子名     | `sel('B/*/*/N')`                         | **必须写满前三个字段** |


### 4.5 条件注解表（常用）

| 注解                   | 全名                   | 取值                                              | 覆盖粒度             | 备注                                            |
| -------------------- | -------------------- | ----------------------------------------------- | ---------------- | --------------------------------------------- |
| `C_CRD`              | coordinate           | `true` / `false`                                | 原子               | 布尔；存真实坐标。**全原子固定会泄漏序列**                       |
| `C_SEQ`              | sequence             | `true` / `false`                                | 残基               | 布尔；存真实 `res_name`                             |
| `C_HOT`              | hotspot              | `true` / `false`                                | 原子               | 结合热点                                          |
| `C_CRDGRP`           | CoordinateGroup      | 正整数 ID 或 `null`                                 | 原子               | **PPI 推荐**：保留目标内部相对几何；`0`/`-1` 保留不可用          |
| `C_IDX`              | index                | `false`                                         | 原子 + `group:` 标签 | 关闭"索引"→ 未索引 motif；同 label 共享偏移                |
| `C_RAS`              | rasa-binned          | `BURIED`/`INTERMEDIATE`/`EXPOSED`/`UNSPECIFIED` | 原子               | 埋藏度                                           |
| `C_HB`               | hbond                | `DONOR`/`ACCEPTOR`/`BOTH`                       | 原子               | `BOTH` 需要不同键上同时供/受                            |
| `C_PISTACK`          | pistack              | `true`/`false`                                  | 原子               | 选完整芳环                                         |
| `C_PICATION`         | pication             | `AROMATIC`/`CATION`/`BOTH`                      | 原子               | 阳离子-π                                         |
| `C_CATH`             | cath-label           | `"2.60.40"`，`x` 表示未知层                           | 整残基              | 折叠类型                                          |
| `C_CENTROID`         | ChainCentroid        | 字面量 `"x,y,z"`                                   | 整链               | **每链全有或全无**，部分覆盖报错                            |
| `C_SEQ_PROB_<TOKEN>` | sequence-probability | `[0,1]` 浮点                                      | 残基               | 28 个 token（20 AA + 4 RNA + 4 DNA）；同一残基概率和 ≤ 1 |

补充规则：

- 重叠条目 **last write wins**（按声明顺序）。
- `C_CRD` / `C_SEQ` 直接吃布尔；其余都是枚举/字符串/浮点。
- `C_IDX: false` 每条必须另带 `group:`；`C_CRDGRP` 只用 `select:`，映射键就是组 ID。
- 有绝对坐标条件的原子要先 `C_CRD: false` 清除，才能进 `C_CRDGRP`。
- 两体条件（碱基配对等）spec 表达不了 → 用 Python API。

### 4.6 可直接跑的四个模板

**① 无条件 monomer（单链从头设计）**

```yaml
monomer:
  input: data/benchmarks/monomer/monomer-short.cif.zst
  input_as_annotated_cif: true
```

```bash
rfd4-generate inputs=monomer.yaml num_replicates=16 batch_size=8 out_dir=./runs/monomer \
  metrics_tags='[unconditional_refolding]'
```

**② 蛋白 binder（PD-L1，目标骨架内部坐标 + 目标序列 + 热点）**

```yaml
pdl1_binder:
  input: docs/examples/inputs/5o45_cropped.cif.zst
  contig: "50-120, /0, A17-131"
  conditions:
    C_CRDGRP: {1: [{select: "sel('A/*/*/[N,CA,C,O]')"}]}
    C_SEQ:    {true: [{select: "sel('A')"}]}
    C_HOT:    {true: [{select: "sel('A/*/56/[CG,OH]')"},
                      {select: "sel('A/*/115/[CG,SD]')"},
                      {select: "sel('A/*/123/[CD2,OH]')"}]}
```

```bash
rfd4-generate inputs=binder.yaml recycle_strategy=medium/front_loaded \
  num_replicates=8 batch_size=8 out_dir=./runs/binder \
  metrics_tags='[ppi_refolding,hotspot_conditioning]' \
  save_chain_of_interest=true
```

**③ 酶 / motif scaffolding（复用已有标注）**

```yaml
rubisco_site:
  input: data/benchmarks/mcsa/mcsa_37/M0907_1rbl.cif.zst
  input_as_annotated_cif: true
```

```bash
rfd4-generate inputs=enzyme.yaml recycle_strategy=medium/midpeak \
  num_replicates=8 batch_size=8 out_dir=./runs/enzyme \
  metrics_tags='[ame_refolding,motif_scaffold_refolding]'
```

**④ motif + 可变 linker + 新 binder 链**

```yaml
motif_scaffold:
  input: motif.cif
  contig: "A1-50, LINK:10-30, /0, BINDER:60-90"
  conditions:
    C_CRD: {true: [{select: "sel('A/*/[1, 50]')"}]}
    C_SEQ: {true: [{select: "chain_id == 'A' and res_name != 'LINK'"}]}
```

### 4.7 输入注意

1. **所有参数是 `key=value`**，不是 `--key value`；唯一例外是 Hydra 自带的 `--config-path` / `--config-name` / `--cfg job` / `--help`。
2. zsh 下 `~metrics` 会被当作家目录，必须写 `'~metrics'`。
3. `inputs` 的相对路径以 **spec 文件目录** 为基准，不是当前工作目录。
4. `contig` 必须至少有一个保留段；纯 de novo 用 `data/benchmarks/monomer/*.cif.zst` 或 Python API，spec 表达不了"从零开始"。
5. `res_id` 一律指 `label_seq_id`；PyMOL 建议 `set cif_use_auth, off`。
6. 可扩展段没有原始 `res_id`；要选它用 `res_name`（如 `res_name == 'E1'`）。
7. 只写 `chain_id` 或 `res_name` 的选择会**连占位符一起选中**；给 `C_SEQ` / `C_CRD` 用时加 `and res_name != 'E1'`。
8. `C_CRD` 用全原子会顺带固定序列（atom37 泄漏身份）；要"固定骨架、重设计序列"就用 `is_protein_backbone`。
9. PPI 默认组合：目标 backbone-only `C_CRDGRP`（同一正整数组）+ 目标 `C_SEQ` + 界面 `C_HOT`；**不要**给目标加 `C_CRD`。
10. 条件重叠是 last write wins；顺序错了结果就错。
11. `C_IDX: false` 必须带 `group:`；`C_CRDGRP` 的组 ID 是映射键，不写 `group:`。
12. 配体/PTM/非天然残基先审 bonds / charges / component 身份，再跑。
13. `.pdb` 不接受；`.cif` / `.cif.gz` / `.bcif` / `.bcif.zst` 直接读，无需解压。
14. 批量前先 `prevalidate_inputs=true`，或用 `scripts/write_condition_spec_cifs.py` 物化检查（**上 GPU 前最便宜的排错手段**）。

```bash
# 物化检查（不花 GPU 时间）
python scripts/write_condition_spec_cifs.py my_designs.yaml --out-dir ./cifs
```

---

## 5. 运行命令与任务配方

>运行：命令骨架、初步验证、7 类任务矩阵、思考预算、TSR 温度、部分扩散、逆折叠、搜索与 SLURM

### 5.1 命令骨架

```bash
rfd4-generate inputs=<file|dir|spec> num_replicates=<N> out_dir=<dir> [overrides...]
```

| 常用覆盖 | 含义 | 默认 |
|---|---|---|
| `num_replicates=N` | 每个输入生成几个设计 | 1 |
| `batch_size=N` | 并行批大小 | 1（建议 8，长输入先回 1 验证） |
| `out_dir=...` | 输出目录 | `./runs/<run_name_>` |
| `seed=N` | 随机种子 | 随机 |
| `skip_existing=true` | 跳过已有输出（断点续跑） | true |
| `prevalidate_inputs=true` | 一次性构建并校验全部输入 | false |
| `generation.args.nsteps=N` | 采样步数 | 60 |
| `recycle_strategy=<预算>/<形态>` | 主干复用预算 | `thinking_medium` |
| `metrics_tags='[...]'` | 内联指标 | `[]` |
| `'~metrics'` | 关闭全部打分 | — |
| `compile_lengths=null` | 跳过 `torch.compile` 预热（冒烟用） | 15 个桶（128–1024） |
| `precision=bf16-mixed` | 数值精度 | bf16-mixed |
| `num_workers=N` | dataloader 进程 | 4 |
| `save_chain_of_interest=true` | 导出目标链（FoldSeek 聚类需要） | false |
| `compress_outputs=true` | 输出用 zstd 压缩 | false |

### 5.2 冒烟

```bash
source .venv/bin/activate

# 最快路径：quickstart 预设 = 关指标 + 关 compile 预热 + 只出 1 个
rfd4-generate inference_experiment=quickstart inputs=binder.yaml out_dir=./runs/first

# 等价的手工写法
rfd4-generate inputs=data/benchmarks/monomer subset_to_examples=monomer-short \
  num_replicates=1 out_dir=./runs/smoke '~metrics' compile_lengths=null
```

验收：`runs/smoke/inference_samples/monomer-short/monomer-short_generated.cif` 存在且能被 PyMOL 打开。

### 5.3 任务矩阵（Cookbook 摘要）

| 任务 | 输入 | 关键覆盖 |
|---|---|---|
| Monomer | `data/benchmarks/monomer` | `num_replicates`、`tsr_k` 调多样性 |
| 蛋白 binder | 自写 `binder.yaml` | `recycle_strategy=medium/front_loaded`、`metrics_tags='[ppi_refolding,hotspot_conditioning]'` |
| 酶 / motif | MCSA benchmark CIF 或自制 motif | `recycle_strategy=medium/midpeak`、`metrics_tags='[ame_refolding,motif_scaffold_refolding]'` |
| 抗体 / 纳米抗体 | `examples/antibody_design/structures/vhh/*.cif.zst` | 必须走示例配置（见下） |
| 小分子 binder | `data/benchmarks/small_molecule_binder/sm_binder/SAM.cif.zst` | `medium/midpeak`、`sm_binder_refolding` |
| 部分扩散 | 自己生成的 `*_generated.cif` | `generation.args.partial_trajectory_fraction_steps=0.3` |
| 逆折叠 | 自己的骨架 CIF | `generation=inverse_folding recycle_strategy=medium/flat` |
| 奖励引导搜索 | 任意输入 + search 预设 | `inference_experiment=inference_beam_example`（AF3）或 `sm_binder_hbond_search`（纯结构打分） |

抗体是个例外——VHH 输入自带 framework/target/CDR 条件，且会做 hotspot 采样，用 spec 会被残基编号保护拦住：

```bash
rfd4-generate --config-path "$PWD/examples/antibody_design" --config-name vhh \
  num_replicates=8 batch_size=8 seed=42 out_dir=./runs/vhh '~metrics'
```

### 5.4 思考预算（recycle_strategy）

| 任务 | Low | Medium | High |
|---|---|---|---|
| PPI | `low/front_loaded`（120 次主干） | `medium/front_loaded`（180） | `high/front_loaded`（300） |
| 固定/非固定 DNA | `low/front_loaded`（120） | `medium/front_loaded`（180） | `high/flat`（300） |
| MCSA / 小分子 binder（含 DISCO） | `low/midpeak`（120） | `medium/midpeak`（150） | `high/midpeak`（180） |
| 逆折叠 | `low/flat`（120） | `medium/flat`（180） | `high/flat`（300） |

> `thinking_low/medium/high` 只是 front-loaded 的别名，不随任务自适应；默认 `thinking_medium`，60 步采样。

### 5.5 采样温度（TSR）

| 参数 | 配置键 | 默认 |
|---|---|---|
| 骨架温度 | `generation.model.bb_ca.simulation_step_params.tsr_k` | 16 |
| Latent 温度 | `generation.model.local_latents.simulation_step_params.tsr_k` | 4 |
| 骨架锐化节奏 | `...bb_ca...tsr_sigma` | 3 |
| Latent 锐化节奏 | `...local_latents...tsr_sigma` | 12 |

- `tsr_k` 越大 → 分布越尖（温度越低）；`k=1` 关闭锐化。
- 默认 `vf_tsr` 采样是**随机**的（`sc_scale_noise` 等噪声注入参数默认非零）。
- 要确定性 ODE：`generation.model.bb_ca.gt.mode=ode generation.model.local_latents.gt.mode=ode`。

```bash
# 提高多样性（更热）
rfd4-generate inputs=data/benchmarks/monomer out_dir=./runs/hot \
  generation.model.bb_ca.simulation_step_params.tsr_k=8 \
  generation.model.local_latents.simulation_step_params.tsr_k=2
```

### 5.6 部分扩散 / 逆折叠

```bash
# 部分扩散：跑最后 30% 轨迹（越接近输入）；0.8 漂移更大
rfd4-generate inputs=refine.yaml \
  generation.args.partial_trajectory_fraction_steps=0.3 \
  num_replicates=8 out_dir=./runs/refine

# 高级：骨架与序列分开控制（0<t<1，近 1 更接近输入）
rfd4-generate inputs=my_structure.cif \
  generation.args.partial_t_backbone=0.8 generation.args.partial_t_latent=0.8 \
  num_replicates=8 out_dir=./runs/partial

# 逆折叠：骨架不动，只重采样序列+侧链
rfd4-generate inputs=my_backbone.cif generation=inverse_folding \
  recycle_strategy=medium/flat \
  generation.model.local_latents.simulation_step_params.tsr_k=2 \
  num_replicates=8 out_dir=./runs/inverse_folding
```

注意：部分扩散的输入要用**生成的** `*_generated.cif`，不要用 oracle refold 的结构。

### 5.7 奖励引导搜索（简述）

```bash
rfd4-generate inference_experiment=sm_binder_hbond_search \
  seed=7 num_workers=0 batch_size=1 num_replicates=1 out_dir=runs/search
```

- `search.beam_width`（默认 4）、`search.n_branch`（默认 4）、`search.checkpoints` 用"步数 → {metrics, rewards, n_branch, use_clean_prediction, continuation_criteria}"描述。
- checkpoint 键是正整数积分步，按升序执行；不能超过调度长度。
- 只有配了 refold reward/criterion 才需要 oracle；纯结构搜索不需要 refolding 运行时。
- 可 `search.save_states=true` 保存中间 beam，用 `search.resume_from=` 续跑（同输入、同 batch、同 seed）。

### 5.8 SLURM

```bash
cp scripts/user_info.example scripts/.user_info_local   # 设 PARTITION/ACCOUNT/GRES/RUNTIME/MEM...
${EDITOR:-vi} scripts/.user_info_local

./scripts/launch_generate.sh --njobs 4 --gpus-per-job 1 --no-foldseek \
  inputs=data/benchmarks/monomer subset_to_examples=monomer-short \
  num_replicates=32 batch_size=1 metrics_tags='[design]' \
  run_name_=first_campaign out_dir="$PWD/runs/first_campaign"
squeue -u "$USER"
```

- `num_replicates` 是**每个输入的总设计数**，不乘以 `--njobs`。
- 失败先看 `slurm_run_outputs/`；多作业指标用 `aggregate_metrics` 合并。
- 未配分区/账号时会交给 SLURM 默认值；需要 QoS/预约时用 `SLURM_EXTRA_OPTIONS`。

---

## 6. 评分、refolding 与筛选

>评分（metrics_tags、AF2/OF3 oracle）与输出的目录、命名、标准注解

### 6.1 两套入口

| 入口 | 场景 |
|---|---|
| `rfd4-generate ... metrics_tags='[...]'` | 生成即打分（内联） |
| `rfd4-evaluate inputs=<目录> metrics_tags='[...]' out_dir=<目录>` | 对已有结构离线打分 |

### 6.2 常用 metrics_tags

| Tag | 激活内容 |
|---|---|
| `unconditional_refolding` | AF3 refold + pLDDT + scRMSD（无条件生成） |
| `ppi_refolding` | AF3 refold + 目标模板化 + 界面指标（蛋白 binder） |
| `motif_scaffold_refolding` | AF3 refold + motif RMSD（motif / 酶） |
| `ame_refolding` | 酶活性位点 benchmark 的 AF3 refold |
| `sm_binder_refolding` | 小分子 binder 的结合指标 |
| `antibody` | 抗体接触、模板化 refold、抗体判据（CDR torsion 需另开配置） |
| `hotspot_conditioning` | 热点遵从度（需 hotspot 输入） |
| `3d_coordinate_conditioning` | motif 坐标 RMSD |
| `rasa_conditioning` | RASA 遵从度 |
| `interchain_interactions` | 链间相互作用计数/遵从（氢键、π、盐桥、疏水、金属配位） |

> 指标缺 tag 会**静默跳过**；refolding 类还需要 oracle。

### 6.3 Oracle 选择与前置

```bash
# 默认 AF3；可换 OpenFold3 / AlphaFold 2
rfd4-generate ... metrics/refolding_oracles=of3
rfd4-generate ... metrics/refolding_oracles=af2
```

- AF2：只折蛋白；需下载 DeepMind 参数（约 5.3 GB，CC BY 4.0）。
- AF3/OpenFold3：可带配体/核酸/修饰残基；运行时约 4 GB + OF3 权重约 1.4 GB；AF3 官方权重需自备。
- 相关变量：`AF3_IMAGE`、`AF3_MODEL_DIR`、`AF3_JAX_CACHE_DIR`（写在 `.env.local`）。
- 默认指标配置注册 **53** 项：22 内联设计/成药性、1 抗体接触、1 结构预测、8 refold、4 AF3 oracle、11 判据、6 pre-oracle filter。

### 6.4 多作业合并与结构聚类

```bash
python -m rfproteina.inference_utils.aggregate_metrics ./runs/my_run/inference_metrics/
# 生成 aggregated_metrics.csv 与 per_task_metrics.csv；原文件移到 individual_job_results/

# 需要 save_chain_of_interest=true
python -m rfproteina.inference_utils.aggregate_metrics ./runs/my_run/inference_metrics/ \
  --cluster_with_foldseek
```

---

## 7. 输出结构与判读

### 7.1 目录布局

| 子目录 | 由谁写 | 内容 |
|---|---|---|
| `inference_samples/` | `rfd4-generate` | 每个输入一个子目录，内含设计 CIF |
| `inference_metrics/` | `rfd4-generate`（有 tag 时） | `per_example_metrics.csv` 等 |
| `evaluation_samples/` | `rfd4-evaluate` | 同上布局，输入结构以软链引入 |
| `evaluation_metrics/` | `rfd4-evaluate` | `per_example_metrics.csv` |
| `hydra_outputs/` | Hydra | 完整配置快照（**不在 out_dir 内**） |

每个样例目录可能还有：输入副本 `_input.cif`、目标链 `_chain.cif`、`trajectories/`（当 `save_trajectory_every≠0`）、每个 oracle 的 refold CIF 与 confidence JSON。

### 7.2 文件命名

| 文件 | 模式 |
|---|---|
| 设计结构 | `{example_id}_generated.cif` |
| 输入副本 | `{example_id}_input.cif` |
| 目标链 | `{example_id}_chain.cif` |
| 轨迹（全原子） | `{example_id}_{traj_key}.cif` |
| 轨迹（默认仅 CA） | `{example_id}_{traj_key}_bb_ca.xtc` |
| Refold | `{example_id}[_{save_id}]_{oracle_name}_refolded.cif` |
| Refold 置信度 | `{example_id}[_{save_id}]_{oracle_name}_confidences.json` |
| 分作业指标 | `per_example_metrics_job{N}.csv` |

> 同目录重跑会**复用**同名 refold（按 `save_id` 缓存）。换了 pre-oracle transform 一定要换输出目录，否则旧 refold 会被当成新结果。

### 7.3 标准注解（输出 CIF 自带，替代旧版 output JSON）

| 注解 | CIF 列 | 含义 |
|---|---|---|
| `SA_SRC` | `annotation_src-component_1_atom` | 每个原子来自哪个输入区域（如 `A3-10`） |
| `SA_CRDSRC` | `annotation_src-coordinate-conditioned-region_1_atom` | 坐标条件区域来源（`.` 表示未条件化） |
| `SA_IDXGRPSRC` | `annotation_src-index-group_1_atom` | 原未索引 `IndexGroup`（`-1` 表示非未索引插入） |
| `SA_CWI` | 独立 loop `_annotation_coords-with-insertion_1_atom` | 坐标条件原子的真值坐标（供 motif RMSD） |
| `SA_UII` | `is_unindexed_insertion` | 是否未索引插入目标 |

**设计链会从头重新编号**，所以不要用输入编号去找 motif，用 `SA_CRDSRC` 掩码：

```python
from atomworks.io import parse
from rfproteina.utils.parse_presets import ANNOTATED_CIF

aa = parse("design.cif", config=ANNOTATED_CIF)["assemblies"]["1"][0]
motif  = aa[aa.mask("sa_mask('SA_CRDSRC') & ~hetero")]
ligand = aa[aa.mask("hetero")]
ca     = aa[aa.mask("(chain_id == 'A') & (atom_name == 'CA')")]
```

批量遍历（别用 `*.cif` 通配，兼容压缩）：

```python
from rfproteina.utils.structure_files import iter_structure_files, structure_file_stem
for path in iter_structure_files("runs/my_run/inference_samples", stem_suffix="_generated"):
    design_id = structure_file_stem(path)
```

---

## 8. 复现与实验记录

| 项目 | 做法 |
|---|---|
| 随机性 | 显式 `seed=N`；需要严格可复现再加 `torch_deterministic=true`（明显降吞吐） |
| 权重版本 | 记录 `hf_ckpt_revision=<commit>`；本地权重记录 `ckpt_name` + `autoencoder_ckpt_path` |
| 配置快照 | 归档 `hydra_outputs/`；或先 `--cfg job` 打印解析后配置 |
| 每设计元数据 | `per_example_metrics.csv` 每行内嵌 `generation.*` 全部列 + `ckpt_path`/`ckpt_name`/`seed` |
| 断点续跑 | 同 `out_dir` + `skip_existing=true` |
| 编码一致性 | 一个输出目录只用一种编码（plain 或 zstd），混用会让发现逻辑报重复 |
| 输入可追溯 | spec 与 CIF 一起进 git；`input` 用相对 spec 的路径，便于迁移 |
| 命名 | `out_dir=./runs/<日期>_<任务>_<目标>_<预算>`，例：`runs/20261205_pdl1_ppi_med` |

```bash
# 只打印最终解析配置，不跑模型
rfd4-generate inputs=binder.yaml num_replicates=8 generation.args.nsteps=80 --cfg job
```

---

## 9. 排错速查

| 现象                           | 原因 / 处理                                                              |
| ---------------------------- | -------------------------------------------------------------------- |
| `DATA_PATH` 或 checkpoint 找不到 | `export DATA_PATH=...` 后 `./scripts/download_assets.sh "$DATA_PATH"` |
| `atomworks not found`        | 激活环境后 `python -m pip install -e .`                                   |
| `hydra not found` / import 错 | 没激活 venv：`source .venv/bin/activate`                                 |
| Hydra 配置报错                   | 用了 `--key value`；改成 `key=value`                                      |
| 显存不足（OOM）                    | 降 `batch_size`；最长输入先在 `batch_size=1` 验证                              |
| rdkit/posebusters 段错误        | uv 的 Python 需要 `LD_PRELOAD` 指向自带 `libstdc++.so.6`（`make test` 已处理）   |
| AF3 / refold 报错              | 检查 oracle 运行时与权重、`AF3_IMAGE`/`AF3_MODEL_DIR`                         |
| 所有设计静默被 pre-oracle filter 删掉 | filter 的 tag gate 比它读的指标更宽松 → 读到缺键当失败；让 gate 至少同样严格                  |
| 条件匹配 0 个原子                   | `res_id` 用了删除后的编号，或把 `res_name` 当 `res_id`；看打印 summary               |
| 选择命中了可扩展占位符                  | 用 `res_id` 排除；或加 `and res_name != '<段名>'`                            |
| `.pdb` 被拒                    | 转 CIF 并核对键/电荷                                                        |
| `.env` 不生效                   | 只读 `.env.local`；两者不要同时存在                                             |
| `~metrics` 被展开               | zsh 加单引号 `'~metrics'`                                                |
| 装了 `all-cuda12` 又想用 BioIR    | BioIR 仅 CUDA 13 的 `all-cuda13`                                       |
| GPU 是 macOS/Windows          | 不支持，换 Linux 主机                                                       |


---

## 11. 验收清单（照着打勾）

- [ ] `uname -m` = x86_64；`nvidia-smi` 正常；驱动支持 CUDA 12 或 13
- [ ] Python 3.12 独立环境；只装了一个 CUDA extra
- [ ] `make setup` 完成，`.env.local` 有 `DATA_PATH`，`pip check` 通过
- [ ] 权重缓存命中（`HF_HOME` 或 `$DATA_PATH`），记录 revision
- [ ] 冒烟跑通：`inference_samples/*/*_generated.cif` 可打开
- [ ] `binder.yaml` 经 `write_condition_spec_cifs.py` 物化无报错
- [ ] `prevalidate_inputs=true` 通过（批量前）
- [ ] 正式跑：`num_replicates` / `batch_size` / `recycle_strategy` 均已显式设定
- [ ] `metrics_tags` 与 oracle 环境匹配（否则用 `'~metrics'`）
- [ ] `per_example_metrics.csv` 生成；关键列（pLDDT、RMSD、pass）可读
- [ ] `hydra_outputs/` + seed + revision 已归档
- [ ] 输出目录单一编码；refold 缓存与 transform 变更不冲突

---

## 附录 A：参考链接

| 内容 | 链接 |
|---|---|
| 代码仓库 | <https://github.com/RosettaCommons/RFD4-Proteina> |
| 权重 / 模型卡 | <https://huggingface.co/nvidia/RFD4-Proteina> |
| 项目页 | <https://rfd4-proteina.org/> |
| Quickstart | <https://rfd4-proteina.org/latest/quickstart.html> |
| 安装（硬件/容器/SLURM） | <https://rfd4-proteina.org/latest/installation.html> |
| 输入总览 | <https://rfd4-proteina.org/latest/how-to/input_prep/index.html> |
| YAML/JSON spec 指南 | <https://rfd4-proteina.org/latest/how-to/input_prep/yaml-json.html> |
| spec 字段参考 | <https://rfd4-proteina.org/latest/reference/yaml-json.html> |
| 运行模型 / 采样参数 / 排错 | <https://rfd4-proteina.org/latest/how-to/run-the-model.html> |
| Cookbook（任务配方） | <https://rfd4-proteina.org/latest/how-to/cookbook.html> |
| 部分扩散 / 逆折叠 | <https://rfd4-proteina.org/latest/how-to/partial-diffusion.html> |
| 奖励引导搜索 | <https://rfd4-proteina.org/latest/how-to/search.html> |
| 打分与 refolding | <https://rfd4-proteina.org/latest/how-to/evaluate-with-metrics.html> |
| 输出格式 | <https://rfd4-proteina.org/latest/reference/output-format.html> |
| checkpoint 参考 | <https://rfd4-proteina.org/latest/reference/checkpoints.html> |
| CLI 参数全集 | <https://rfd4-proteina.org/latest/reference/cli-options.html> |

## 附录 B：命令

```bash
# 安装
git clone --depth 1 https://github.com/RosettaCommons/RFD4-Proteina.git && cd RFD4-Proteina
make setup && source .venv/bin/activate

# 自检
python -m pip check && rfd4-generate --help >/dev/null && echo READY

# 冒烟
rfd4-generate inference_experiment=quickstart inputs=binder.yaml out_dir=./runs/first

# 输入物化检查
python scripts/write_condition_spec_cifs.py binder.yaml --out-dir ./cifs

# 正式（binder）
rfd4-generate inputs=binder.yaml recycle_strategy=medium/front_loaded \
  num_replicates=100 batch_size=8 seed=42 out_dir=./runs/pdl1_med \
  metrics_tags='[ppi_refolding,hotspot_conditioning]' save_chain_of_interest=true

# 离线打分
rfd4-evaluate inputs=./runs/pdl1_med/inference_samples \
  metrics_tags='[ppi_refolding]' out_dir=./runs/pdl1_med_eval

# 合并多作业
python -m rfproteina.inference_utils.aggregate_metrics ./runs/pdl1_med/inference_metrics/

# 配置快照
rfd4-generate inputs=binder.yaml --cfg job > resolved_config.yaml
```
