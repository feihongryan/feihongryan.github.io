# Alpha Fold 3实操

## 一个 Entity 就相当于一条链（或多条完全相同的链），点 **“+ Add entity”** 就行

对于由 A、B、C 三条**不同序列**组成的复合物，就是建 3 个 entity：

**操作步骤**

1. 第 1 行：`Entity type = Protein`，`Copies = 1`，在右边框里贴 **chain A** 的序列。
2. 点左下 **`+ Add entity`** → 出现第 2 行，同样选 Protein、Copies 1，贴 **chain B** 序列。
3. 再点一次 **`+ Add entity`** → 第 3 行贴 **chain C** 序列。
4. 顺序决定链字母：**第 1 个 entity = 链 A，第 2 个 = 链 B，第 3 个 = 链 C**。如果顺序填错，拖每行左侧的 ⠿⠿ 六点手柄上下移动即可调整，输出 mmCIF 会跟随这个顺序。
5. 点 **`Continue and preview job`** → 预览页会列出 3 条 entity 及其链分配，**在这里核对一遍链和序列的对应关系**，再点 `Confirm and submit job`。

**更快的做法（推荐）**：把 3 条 FASTA 按顺序拼在一起，一次性粘到第一个输入框里；Server 会自动识别 FASTA 格式、拆成多个 entity，还会自动判断该条序列是 protein、DNA 还是 RNA（[EBI 官方教程](https://www.ebi.ac.uk/training/online/courses/alphafold/alphafold-3-and-alphafold-server/alphafold-server-your-gateway-to-alphafold-3/a-step-by-step-guide-to-generating-predictions-with-alphafold-server/)）。粘贴后，你要检查行数和顺序是否正确。

```
>A
MSTN...（A 序列）
>B
MGSS...（B 序列）
>C
MKTA...（C 序列）
```

**两个最容易搞错、也最重要的一点**

| 情况 | 正确填法 |
|---|---|
| 三条链序列**各不相同**（异源三聚体 A/B/C） | 3 个 entity，每个 `Copies = 1` |
| 三条链序列**完全相同**（同源三聚体 A/A/A） | 1 个 entity，`Copies = 3` |
| 混合，如 A₂B₂ | 2 个 entity：A 的 `Copies=2`、B 的 `Copies=2` |

## 常见问题提醒

- **别把三条序列直接首尾相连，塞进同一个框**。界面会把它当成一条连续的链，A 链和 B 链之间会被硬接上，跑出来的结构没有意义。
- **只能使用 20 种标准单字母氨基酸**。序列里出现 `B/J/O/U/X/Z` 会被拒绝。DNA 用 ACGT，RNA 用 ACGU；DNA 和 RNA 的 entity 是**单链**概念，如果要建双链，先用 DNA entity，再在右侧 ⋮ 菜单里选 `+ Reverse complement` 自动加互补链。
- **总量 ≤ 5,000 tokens**（截图里那条说明），每条链的拷贝数量也会计入总长，超了无法提交。
- **网页版不能把链名自定义成 H/L**。链 ID 由输入顺序自动分配为 A、B、C…… 如果一定要自定义链 ID（例如抗体 H/L 链）或批量提交，可以用右上角的 **`Upload JSON`**（JSON 里每条序列带 `id` 字段指定链名），格式见 Server 的 FAQ。
- 每条 entity 的 ⋮ 菜单还能加 **PTM（磷酸化、糖基化等）**、改化学修饰。注意：一旦保存了 PTM，这条链的序列就不能再编辑了。

## 提交后怎么判断“组合对不对”

预测结果里 **chain A/B/C 与输入顺序一一对应**。重点看两个指标：

- **ipTM**（复合物才有）：低于 ~0.6 基本说明三条链之间没有可信的相互作用界面；
- **PAE 图**：看 A-B、A-C、B-C 三个跨链区块是否发绿（置信度高）。

AF3 对任何输入都会“强行”输出一个复合物，所以链间是不是真的结合，只能靠 ipTM 和 PAE 判断。如果你本来就知道这三条链没有互作，只是想把三段序列各自建模，那更合理的做法是分 3 个 job 分别提交。